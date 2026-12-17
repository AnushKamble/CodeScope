import fs from 'node:fs/promises';
import path from 'node:path';
import { computeSnapshotHash } from '@patchwork/contracts';
import { SAMPLE_REPO_DIR } from '@patchwork/fixtures';
import { buildApp } from '../../api/src/app.js';
import { analyzeSnapshot } from '../../indexer/src/analyzer.js';

const REPO_ID = '22222222-2222-4222-8222-222222222222';
const SNAP_ID = '11111111-1111-4111-8111-111111111111';

async function loadSampleRepo() {
  const results = [];
  async function walk(curr, rel) {
    const entries = await fs.readdir(curr, { withFileTypes: true });
    for (const entry of entries) {
      const abs = path.join(curr, entry.name);
      const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(abs, nextRel);
      } else if (entry.isFile()) {
        const content = await fs.readFile(abs, 'utf8');
        results.push({
          id: `file-${results.length + 1}`,
          path: nextRel,
          language: nextRel.endsWith('.ts') ? 'ts' : 'js',
          content
        });
      }
    }
  }
  await walk(SAMPLE_REPO_DIR, '');
  results.sort((a, b) => (a.path < b.path ? -1 : 1));
  return results;
}

const rawFiles = await loadSampleRepo();
const analysis = analyzeSnapshot(rawFiles);
const contentHash = computeSnapshotHash(rawFiles);
const fileMap = new Map(rawFiles.map((f) => [f.id, f]));
const updateMap = new Map(analysis.fileUpdates.map((u) => [u.fileId, u]));

const files = rawFiles.map((f) => ({
  ...f,
  isTest: updateMap.get(f.id)?.isTest ?? false,
  parseState: updateMap.get(f.id)?.parseState ?? 'parsed'
}));

const snapshot = {
  id: SNAP_ID,
  repositoryId: REPO_ID,
  contentHash,
  commitSha: null,
  parserVersion: '1.0.0-ts-ast',
  state: analysis.state,
  fileCount: files.length,
  totalBytes: rawFiles.reduce((s, f) => s + Buffer.byteLength(f.content), 0),
  createdAt: new Date().toISOString(),
  completedAt: new Date().toISOString()
};

const store = {
  healthCheck: async () => true,
  listRepositories: async () => ({
    items: [{ id: REPO_ID, name: 'sample-repo', createdAt: snapshot.createdAt, updatedAt: snapshot.createdAt }]
  }),
  listRepositorySnapshots: async () => ({ items: [snapshot], nextCursor: null }),
  getSnapshotDetails: async (id) => {
    if (id !== SNAP_ID) {
      const err = new Error('Snapshot not found');
      err.statusCode = 404;
      throw err;
    }
    return {
      ...snapshot,
      coverage: {
        parsedFiles: files.filter((f) => f.parseState === 'parsed').length,
        partialFiles: files.filter((f) => f.parseState === 'partial').length,
        errorFiles: files.filter((f) => f.parseState === 'error').length,
        testFiles: files.filter((f) => f.isTest).length
      },
      issueCounts: {
        error: analysis.issues.filter((i) => i.severity === 'error').length,
        warning: analysis.issues.filter((i) => i.severity === 'warning').length,
        info: analysis.issues.filter((i) => i.severity === 'info').length
      }
    };
  },
  listSnapshotFiles: async (_id, { q = null, testsOnly = false } = {}) => ({
    items: files.filter((f) => (!testsOnly || f.isTest) && (!q || f.path.includes(q))),
    nextCursor: null
  }),
  listSnapshotIssues: async () => ({
    items: analysis.issues.map((i, idx) => ({
      id: `issue-${idx + 1}`,
      ...i,
      filePath: fileMap.get(i.fileId)?.path || null,
      createdAt: snapshot.createdAt
    })),
    nextCursor: null
  }),
  getSnapshotGraphData: async () => ({
    snapshot,
    files,
    edges: analysis.edges,
    issues: analysis.issues
  })
};

const app = buildApp({ store, logger: false });
const port = Number(process.env.PORT || 3001);
await app.listen({ host: '127.0.0.1', port });
