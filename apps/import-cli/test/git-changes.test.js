import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  assertSafeGitRef,
  readLocalGitChanges,
  reconcileGitChangesWithSnapshot
} from '../src/git-changes.js';

const tempDirs = [];

async function makeGitRepo() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'codescope-git-test-'));
  tempDirs.push(dir);
  execFileSync('git', ['init', '-b', 'main'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: dir });

  await fs.mkdir(path.join(dir, 'src'), { recursive: true });
  await fs.writeFile(path.join(dir, 'src', 'a.js'), 'export const a = 1;\n');
  await fs.writeFile(path.join(dir, 'src', 'old name.js'), 'export const old = 1;\n');
  await fs.writeFile(path.join(dir, 'src', 'toDelete.js'), 'export const d = 1;\n');
  execFileSync('git', ['add', '-A'], { cwd: dir });
  execFileSync('git', ['commit', '-m', 'init'], { cwd: dir });
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe('readLocalGitChanges', () => {
  it('detects modified, added, deleted, and renamed files including spaces in paths', async () => {
    const dir = await makeGitRepo();

    await fs.writeFile(path.join(dir, 'src', 'a.js'), 'export const a = 2;\n');
    await fs.writeFile(path.join(dir, 'src', 'new file.ts'), 'export const n = 3;\n');
    await fs.rm(path.join(dir, 'src', 'toDelete.js'));
    await fs.rename(path.join(dir, 'src', 'old name.js'), path.join(dir, 'src', 'renamed file.js'));
    execFileSync('git', ['add', '-A'], { cwd: dir });

    const changes = await readLocalGitChanges({ rootDir: dir, baseRef: 'HEAD' });
    expect(changes.comparisonMode).toBe('git_working_tree_vs_base');
    expect(changes.baseCommitSha).toMatch(/^[a-f0-9]{40}$/);
    expect(changes.modified).toEqual(['src/a.js']);
    expect(changes.added).toEqual(['src/new file.ts']);
    expect(changes.deleted).toEqual(['src/toDelete.js']);
    expect(changes.renamed).toEqual([{ from: 'src/old name.js', to: 'src/renamed file.js' }]);

    const reconciled = reconcileGitChangesWithSnapshot(changes, [
      'src/a.js',
      'src/toDelete.js'
    ]);
    expect(reconciled.analyzablePaths).toEqual(['src/a.js']);
    expect(reconciled.missingFromSnapshot).toEqual(['src/new file.ts', 'src/renamed file.js']);
    expect(reconciled.deletedInSnapshot).toEqual(['src/toDelete.js']);
    expect(reconciled.needsFreshSnapshot).toBe(true);
  });

  it('rejects invalid references and flag-injection attempts', async () => {
    expect(() => assertSafeGitRef('--upload-pack=evil')).toThrow(/Invalid Git base/i);
    expect(() => assertSafeGitRef('HEAD; rm -rf /')).toThrow(/disallowed/i);

    const dir = await makeGitRepo();
    await expect(readLocalGitChanges({ rootDir: dir, baseRef: 'nonexistent_ref' })).rejects.toThrow(
      /Invalid or unknown Git reference/i
    );
  });
});
