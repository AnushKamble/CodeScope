import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { promisify } from 'node:util';
import { badRequest, normalizeAndValidatePath, unsafePath } from '@patchwork/contracts';

const execFileAsync = promisify(execFile);

const SAFE_REF_RE = /^[A-Za-z0-9._/~^@{}]+$/;

export function assertSafeGitRef(baseRef) {
  if (typeof baseRef !== 'string' || baseRef.trim().length === 0) {
    throw badRequest('Git base reference is required');
  }
  const trimmed = baseRef.trim();
  if (trimmed.startsWith('-') || trimmed.includes('\0') || trimmed.includes('..') && trimmed.startsWith('..')) {
    throw unsafePath('Invalid Git base reference');
  }
  if (!SAFE_REF_RE.test(trimmed)) {
    throw unsafePath('Git base reference contains disallowed characters');
  }
  return trimmed;
}

async function runGit(rootDir, args, { timeoutMs = 5000, maxBuffer = 1024 * 1024 } = {}) {
  const { stdout } = await execFileAsync(
    'git',
    ['-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', ...args],
    {
      cwd: rootDir,
      timeout: timeoutMs,
      maxBuffer,
      windowsHide: true,
      encoding: 'utf8'
    }
  );
  return stdout;
}

export async function readLocalGitChanges({
  rootDir,
  baseRef = 'HEAD',
  timeoutMs = 5000,
  maxBuffer = 1024 * 1024
}) {
  if (typeof rootDir !== 'string' || rootDir.trim().length === 0) {
    throw badRequest('Repository root path is required');
  }

  let resolvedRoot;
  try {
    resolvedRoot = await fs.realpath(rootDir);
  } catch {
    throw badRequest('Repository root path does not exist');
  }

  const stat = await fs.lstat(resolvedRoot);
  if (!stat.isDirectory()) {
    throw badRequest('Repository root must be a directory');
  }

  const safeRef = assertSafeGitRef(baseRef);

  let baseCommitSha;
  try {
    baseCommitSha = (
      await runGit(
        resolvedRoot,
        ['rev-parse', '--verify', '--end-of-options', `${safeRef}^{commit}`],
        { timeoutMs, maxBuffer }
      )
    ).trim();
  } catch {
    throw badRequest(`Invalid or unknown Git reference "${safeRef}"`);
  }

  const rawDiff = await runGit(
    resolvedRoot,
    ['diff', '--name-status', '-z', '--no-ext-diff', '--no-textconv', '--find-renames', baseCommitSha],
    { timeoutMs, maxBuffer }
  );

  const tokens = rawDiff.split('\0');
  const modified = [];
  const added = [];
  const deleted = [];
  const renamed = [];
  const skipped = [];

  for (let i = 0; i < tokens.length; ) {
    const status = tokens[i++];
    if (!status) continue;

    if (status.startsWith('R') || status.startsWith('C')) {
      const fromPath = tokens[i++];
      const toPath = tokens[i++];
      try {
        const normFrom = normalizeAndValidatePath(fromPath).path;
        const normTo = normalizeAndValidatePath(toPath).path;
        renamed.push({ from: normFrom, to: normTo });
      } catch (err) {
        skipped.push({ path: toPath || fromPath, reason: err.message });
      }
      continue;
    }

    const filePath = tokens[i++];
    if (!filePath) continue;

    try {
      const norm = normalizeAndValidatePath(filePath).path;
      if (status === 'A') added.push(norm);
      else if (status === 'D') deleted.push(norm);
      else modified.push(norm);
    } catch (err) {
      skipped.push({ path: filePath, reason: err.message });
    }
  }

  modified.sort();
  added.sort();
  deleted.sort();
  renamed.sort((a, b) => (a.to < b.to ? -1 : a.to > b.to ? 1 : 0));

  return {
    comparisonMode: 'git_working_tree_vs_base',
    baseRef: safeRef,
    baseCommitSha,
    modified,
    added,
    deleted,
    renamed,
    skipped
  };
}

export function reconcileGitChangesWithSnapshot(gitChanges, snapshotFilePaths) {
  const snapshotSet = new Set(snapshotFilePaths);
  const candidatePaths = [
    ...gitChanges.modified,
    ...gitChanges.added,
    ...gitChanges.renamed.map((r) => r.to)
  ];

  const analyzablePaths = [];
  const missingFromSnapshot = [];

  for (const p of Array.from(new Set(candidatePaths)).sort()) {
    if (snapshotSet.has(p)) {
      analyzablePaths.push(p);
    } else {
      missingFromSnapshot.push(p);
    }
  }

  const deletedInSnapshot = gitChanges.deleted.filter((p) => snapshotSet.has(p));

  return {
    analyzablePaths,
    missingFromSnapshot,
    deletedInSnapshot,
    needsFreshSnapshot: missingFromSnapshot.length > 0
  };
}
