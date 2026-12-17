import { execSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { PARSER_VERSION, computeSnapshotHash } from '../packages/contracts/src/index.js';
import { SAMPLE_REPO_DIR } from '../packages/fixtures/src/index.js';
import { computeReverseImpact } from '../apps/api/src/impact.js';
import { analyzeSnapshot } from '../apps/indexer/src/analyzer.js';

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, idx)];
}

function generateSyntheticRepo(fileCount) {
  const files = [];
  for (let i = 0; i < fileCount; i += 1) {
    const isTest = i % 10 === 9;
    const modPath = isTest ? `tests/mod_${i}.test.ts` : `src/mod_${i}.ts`;
    const imports = [];
    if (i > 0) {
      const prev = i - 1;
      const prevIsTest = prev % 10 === 9;
      if (!prevIsTest) {
        imports.push(`import { v${prev} } from '../src/mod_${prev}.js';`);
      }
    }
    if (i > 10 && i % 10 === 0) {
      imports.push(`import { v${i - 2} } from './mod_${i - 2}.js';`);
    }
    const body = `${imports.join('\n')}\nexport const v${i}: number = ${i};\n`;
    files.push({ id: `f-${i}`, path: modPath, language: 'ts', content: body });
  }
  return files;
}

function generateLargeImpactGraph(fileCount = 10_000, edgesPerNode = 10) {
  const files = [];
  const edges = [];
  for (let i = 0; i < fileCount; i += 1) {
    const isTest = i >= fileCount - 500;
    files.push({
      id: `g-${i}`,
      path: isTest ? `tests/t_${i}.test.js` : `src/m_${i}.js`,
      language: 'js',
      isTest,
      parseState: 'parsed'
    });
  }
  for (let i = 1; i < fileCount; i += 1) {
    const isTest = i >= fileCount - 500;
    for (let k = 1; k <= edgesPerNode; k += 1) {
      const target = Math.max(0, i - k * 7);
      if (target !== i) {
        edges.push({
          sourceFileId: `g-${i}`,
          targetFileId: `g-${target}`,
          kind: isTest ? 'test_imports' : 'imports',
          confidence: 'direct_static'
        });
      }
    }
  }
  return {
    snapshot: { id: 'bench-snap', contentHash: '0'.repeat(64), parserVersion: PARSER_VERSION, state: 'completed' },
    files,
    edges,
    issues: []
  };
}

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
        results.push({
          id: `s-${results.length + 1}`,
          path: nextRel,
          language: nextRel.endsWith('.ts') ? 'ts' : 'js',
          content: await fs.readFile(abs, 'utf8')
        });
      }
    }
  }
  await walk(SAMPLE_REPO_DIR, '');
  results.sort((a, b) => (a.path < b.path ? -1 : 1));
  return results;
}

const commitSha = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
const cpus = os.cpus();

// 1. Indexing throughput (1,000 synthetic TS files, 3 runs)
const synthetic1k = generateSyntheticRepo(1000);
const synthetic1kLoc = synthetic1k.reduce((sum, f) => sum + f.content.split('\n').length, 0);
const indexRunsMs = [];
for (let r = 0; r < 3; r += 1) {
  const t0 = performance.now();
  analyzeSnapshot(synthetic1k);
  indexRunsMs.push(Number((performance.now() - t0).toFixed(2)));
}

// 2. Impact query latency (100 queries against 10k-file / ~100k-edge graph, 3 runs)
const largeGraph = generateLargeImpactGraph(10_000, 10);
const impactRunP95Ms = [];
for (let r = 0; r < 3; r += 1) {
  const latencies = [];
  for (let q = 0; q < 100; q += 1) {
    const targetIdx = (q * 97) % 9000;
    const t0 = performance.now();
    computeReverseImpact({
      ...largeGraph,
      changedFiles: [`src/m_${targetIdx}.js`]
    });
    latencies.push(performance.now() - t0);
  }
  impactRunP95Ms.push(Number(percentile(latencies, 95).toFixed(2)));
}

// 3. Fixture recommendation quality & parser coverage + determinism on sample-repo
const sampleFiles = await loadSampleRepo();
const sampleUpdateRuns = [];
for (let r = 0; r < 3; r += 1) {
  const analysis = analyzeSnapshot(sampleFiles);
  const hash = computeSnapshotHash(sampleFiles);
  const updateMap = new Map(analysis.fileUpdates.map((u) => [u.fileId, u]));
  const filesWithFlags = sampleFiles.map((f) => ({
    ...f,
    isTest: updateMap.get(f.id).isTest,
    parseState: updateMap.get(f.id).parseState
  }));
  const snap = { id: 'sample', contentHash: hash, parserVersion: PARSER_VERSION, state: analysis.state };

  const mathImpact = computeReverseImpact({
    snapshot: snap,
    files: filesWithFlags,
    edges: analysis.edges,
    issues: analysis.issues,
    changedFiles: ['src/math.js']
  });
  const checkoutImpact = computeReverseImpact({
    snapshot: snap,
    files: filesWithFlags,
    edges: analysis.edges,
    issues: analysis.issues,
    changedFiles: ['src/checkout.ts']
  });
  const cycleImpact = computeReverseImpact({
    snapshot: snap,
    files: filesWithFlags,
    edges: analysis.edges,
    issues: analysis.issues,
    changedFiles: ['src/cycleA.js']
  });

  sampleUpdateRuns.push(
    JSON.stringify({
      hash,
      edgesCount: analysis.edges.length,
      mathTests: mathImpact.recommendations.map((x) => x.testPath),
      checkoutTests: checkoutImpact.recommendations.map((x) => x.testPath),
      cycleTests: cycleImpact.recommendations.map((x) => x.testPath)
    })
  );
}

const deterministic = sampleUpdateRuns.every((x) => x === sampleUpdateRuns[0]);
const parsedSample = analyzeSnapshot(sampleFiles);

const report = {
  timestamp: new Date().toISOString(),
  commit: commitSha,
  parserVersion: PARSER_VERSION,
  environment: {
    os: `${os.platform()} ${os.release()} (${os.arch()})`,
    cpu: cpus[0]?.model || 'unknown',
    cpuCores: cpus.length,
    totalRamGiB: Number((os.totalmem() / 1024 ** 3).toFixed(2)),
    nodeVersion: process.version,
    postgresVersion: 'not_running_locally (in-memory AST & graph traversal only)'
  },
  indexing1k: {
    files: synthetic1k.length,
    loc: synthetic1kLoc,
    runsMs: indexRunsMs,
    medianMs: Number(median(indexRunsMs).toFixed(2)),
    medianFilesPerSec: Number(((synthetic1k.length / median(indexRunsMs)) * 1000).toFixed(1))
  },
  impact10k: {
    files: largeGraph.files.length,
    edges: largeGraph.edges.length,
    queriesPerRun: 100,
    runsP95Ms: impactRunP95Ms,
    medianP95Ms: Number(median(impactRunP95Ms).toFixed(2))
  },
  fixtureQuality: {
    sampleFiles: sampleFiles.length,
    parsedClean: parsedSample.fileUpdates.filter((u) => u.parseState === 'parsed').length,
    partialFiles: parsedSample.fileUpdates.filter((u) => u.parseState === 'partial').length,
    errorFiles: parsedSample.fileUpdates.filter((u) => u.parseState === 'error').length,
    expectedCaseMatch: deterministic && JSON.parse(sampleUpdateRuns[0]).mathTests.length === 2,
    deterministic
  }
};

const dateStr = report.timestamp.slice(0, 10);
const outDir = path.resolve('benchmarks/results');
await fs.mkdir(outDir, { recursive: true });
const outPath = path.join(outDir, `${dateStr}-${commitSha}.json`);
await fs.writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

console.log(JSON.stringify({ outPath, report }, null, 2));
