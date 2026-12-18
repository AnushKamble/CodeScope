import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  ALLOWED_EXTENSIONS,
  IGNORED_DIRECTORIES,
  IMPORT_LIMITS,
  badRequest,
  normalizeAndValidatePath,
  payloadTooLarge,
  unsafePath
} from '@patchwork/contracts';

const execFileAsync = promisify(execFile);

const OWNER_REPO_RE = /^[A-Za-z0-9._-]+$/;
const SAFE_BRANCH_RE = /^[A-Za-z0-9._/-]+$/;
const IGNORED_DIR_SET = new Set(IGNORED_DIRECTORIES);
const ALLOWED_EXT_SET = new Set(ALLOWED_EXTENSIONS);
const CREDENTIAL_DIR_SET = new Set(['.ssh', '.aws', '.gnupg']);
const CREDENTIAL_FILE_SET = new Set([
  '.env',
  '.npmrc',
  '.yarnrc',
  '.pypirc',
  '.netrc',
  '.htpasswd',
  'id_rsa',
  'id_ed25519',
  'id_ecdsa'
]);

export function parseGithubRepoUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    throw badRequest('GitHub repository URL is required');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw badRequest('Invalid GitHub repository URL');
  }
  if (parsed.protocol !== 'https:') {
    throw unsafePath('Only HTTPS GitHub URLs are allowed');
  }
  if (parsed.hostname.toLowerCase() !== 'github.com') {
    throw unsafePath('Only github.com repositories are allowed');
  }
  if (parsed.username || parsed.password || parsed.port) {
    throw unsafePath('URL credentials and custom ports are not allowed');
  }
  if (parsed.search || parsed.hash) {
    throw badRequest('Query parameters and fragments are not allowed in repository URL');
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length !== 2) {
    throw badRequest('URL must point to https://github.com/<owner>/<repo>');
  }

  const owner = segments[0];
  const repoRaw = segments[1].replace(/\.git$/i, '');
  if (!OWNER_REPO_RE.test(owner) || !OWNER_REPO_RE.test(repoRaw) || owner === '.' || owner === '..' || repoRaw === '.' || repoRaw === '..') {
    throw unsafePath('Invalid GitHub owner or repository name');
  }

  return {
    owner,
    repo: repoRaw,
    name: `${owner}/${repoRaw}`,
    cloneUrl: `https://github.com/${owner}/${repoRaw}.git`
  };
}

export function validateGithubBranch(branch) {
  if (branch === undefined || branch === null || branch === '') {
    return null;
  }
  if (typeof branch !== 'string') {
    throw badRequest('Branch must be a string');
  }
  const trimmed = branch.trim();
  if (trimmed.startsWith('-') || trimmed.includes('..') || trimmed.includes('\0') || !SAFE_BRANCH_RE.test(trimmed)) {
    throw unsafePath('Invalid GitHub branch or tag name');
  }
  return trimmed;
}

export async function walkClonedDir(rootDir) {
  const files = [];
  let totalBytes = 0;

  async function visit(currentAbs, currentRel) {
    const entries = await fs.readdir(currentAbs, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      const name = entry.name;
      const abs = path.join(currentAbs, name);
      const rel = currentRel ? `${currentRel}/${name}` : name;

      if (entry.isSymbolicLink()) {
        // Skip symlinks in cloned public repos rather than following them
        continue;
      }
      if (entry.isDirectory()) {
        if (IGNORED_DIR_SET.has(name) || CREDENTIAL_DIR_SET.has(name.toLowerCase())) {
          continue;
        }
        await visit(abs, rel);
        continue;
      }
      if (!entry.isFile()) continue;

      const lower = name.toLowerCase();
      if (CREDENTIAL_FILE_SET.has(lower) || lower.startsWith('.env.')) {
        continue;
      }
      if (!ALLOWED_EXT_SET.has(path.posix.extname(lower))) {
        continue;
      }

      const { path: safeRel } = normalizeAndValidatePath(rel);
      if (files.length + 1 > IMPORT_LIMITS.maxFiles) {
        throw payloadTooLarge(`Repository exceeds max file count of ${IMPORT_LIMITS.maxFiles}`);
      }
      const stat = await fs.lstat(abs);
      if (stat.size > IMPORT_LIMITS.maxFileBytes) {
        throw payloadTooLarge(`File "${safeRel}" exceeds ${IMPORT_LIMITS.maxFileBytes} bytes`);
      }
      totalBytes += stat.size;
      if (totalBytes > IMPORT_LIMITS.maxTotalBytes) {
        throw payloadTooLarge(`Repository exceeds max total size of ${IMPORT_LIMITS.maxTotalBytes} bytes`);
      }

      const content = await fs.readFile(abs, 'utf8');
      files.push({ path: safeRel, content });
    }
  }

  await visit(rootDir, '');
  if (files.length === 0) {
    throw badRequest('No supported JS/TS files found in the GitHub repository');
  }
  return files;
}

export async function cloneAndWalkGithubRepo({
  url,
  branch = null,
  execFileFn = execFileAsync,
  timeoutMs = 30_000
}) {
  const parsed = parseGithubRepoUrl(url);
  const safeBranch = validateGithubBranch(branch);
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'codescope-gh-'));

  try {
    const cloneArgs = [
      '-c',
      'core.symlinks=false',
      '-c',
      'core.fsmonitor=false',
      'clone',
      '--depth',
      '1',
      '--single-branch'
    ];
    if (safeBranch) {
      cloneArgs.push('--branch', safeBranch);
    }
    cloneArgs.push('--', parsed.cloneUrl, tempRoot);

    await execFileFn('git', cloneArgs, {
      timeout: timeoutMs,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_CONFIG_NOSYSTEM: '1'
      }
    });

    let commitSha = null;
    try {
      const { stdout } = await execFileFn('git', ['rev-parse', 'HEAD'], {
        cwd: tempRoot,
        timeout: 5000,
        windowsHide: true,
        encoding: 'utf8'
      });
      const trimmed = stdout.trim();
      if (/^[a-f0-9]{7,40}$/.test(trimmed)) {
        commitSha = trimmed;
      }
    } catch {
      commitSha = null;
    }

    const files = await walkClonedDir(tempRoot);
    return {
      repositoryName: parsed.name,
      commitSha,
      files
    };
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}
