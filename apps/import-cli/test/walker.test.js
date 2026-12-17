import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SAMPLE_REPO_DIR } from '@patchwork/fixtures';
import { assertLoopbackApiUrl, uploadSnapshot } from '../src/upload.js';
import { walkRepository } from '../src/walker.js';

const tempDirs = [];

async function makeTempRepo() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'patchwork-cli-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('walkRepository', () => {
  it('walks sample-repo safely and returns normalized POSIX relative paths', async () => {
    const result = await walkRepository(SAMPLE_REPO_DIR);
    expect(result.fileCount).toBe(8);
    expect(result.files.map((f) => f.path)).toEqual([
      'src/checkout.ts',
      'src/cycleA.js',
      'src/cycleB.js',
      'src/dynamic.js',
      'src/math.js',
      'src/pricing.js',
      'tests/checkout.test.js',
      'tests/pricing.test.js'
    ]);
    for (const f of result.files) {
      expect(f.path.startsWith('/')).toBe(false);
      expect(f.path).not.toContain('\\');
    }
  });

  it('skips ignored directories and non-JS/TS files, and rejects credential files', async () => {
    const dir = await makeTempRepo();
    await fs.mkdir(path.join(dir, 'node_modules', 'pkg'), { recursive: true });
    await fs.writeFile(path.join(dir, 'node_modules', 'pkg', 'index.js'), 'export const x = 1;');
    await fs.writeFile(path.join(dir, 'notes.txt'), 'ignored');
    await fs.writeFile(path.join(dir, 'index.js'), 'export const ok = true;');

    const clean = await walkRepository(dir);
    expect(clean.files.map((f) => f.path)).toEqual(['index.js']);

    await fs.writeFile(path.join(dir, '.env'), 'SECRET=123');
    await expect(walkRepository(dir)).rejects.toThrow(/Credential file/i);
  });

  it('enforces maxFiles, maxFileBytes, and maxTotalBytes limits', async () => {
    const dir = await makeTempRepo();
    await fs.writeFile(path.join(dir, 'a.js'), '1234567890');
    await fs.writeFile(path.join(dir, 'b.js'), '1234567890');

    await expect(walkRepository(dir, { maxFiles: 1 })).rejects.toThrow(/max file count/i);
    await expect(walkRepository(dir, { maxFileBytes: 5 })).rejects.toThrow(/exceeds 5 bytes/i);
    await expect(walkRepository(dir, { maxTotalBytes: 15 })).rejects.toThrow(/max total size/i);
  });

  it('rejects symbolic links when encountered', async () => {
    const dir = await makeTempRepo();
    const outsideFile = path.join(os.tmpdir(), `outside-${Date.now()}.js`);
    await fs.writeFile(outsideFile, 'export const leak = 1;');
    try {
      await fs.symlink(outsideFile, path.join(dir, 'link.js'));
    } catch (err) {
      if (err.code === 'EPERM') {
        await fs.rm(outsideFile, { force: true });
        return;
      }
      throw err;
    }

    try {
      await expect(walkRepository(dir)).rejects.toThrow(/Symbolic link/i);
    } finally {
      await fs.rm(outsideFile, { force: true });
    }
  });
});

describe('uploadSnapshot', () => {
  it('enforces loopback-only API URLs', () => {
    expect(assertLoopbackApiUrl('http://127.0.0.1:3001')).toBe('http://127.0.0.1:3001');
    expect(assertLoopbackApiUrl('http://localhost:3001')).toBe('http://localhost:3001');
    expect(() => assertLoopbackApiUrl('https://evil.example.com')).toThrow(/non-loopback/i);
  });

  it('uploads walked files without sending absolute root path', async () => {
    const calls = [];
    const mockFetch = async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      if (url.endsWith('/repositories')) {
        return new Response(JSON.stringify({ id: 'repo-1', name: 'sample' }), { status: 201 });
      }
      return new Response(
        JSON.stringify({ duplicate: false, snapshot: { id: 'snap-1' }, indexJob: { id: 'job-1' } }),
        { status: 202 }
      );
    };

    const res = await uploadSnapshot({
      apiUrl: 'http://127.0.0.1:3001',
      repositoryName: 'sample',
      rootDir: SAMPLE_REPO_DIR,
      fetchFn: mockFetch
    });

    expect(res.snapshot.id).toBe('snap-1');
    expect(calls).toHaveLength(2);
    expect(JSON.stringify(calls)).not.toContain(SAMPLE_REPO_DIR);
  });
});
