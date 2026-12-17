import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ALLOWED_EXTENSIONS,
  IGNORED_DIRECTORIES,
  IMPORT_LIMITS,
  badRequest,
  normalizeAndValidatePath,
  payloadTooLarge,
  unsafePath
} from '@patchwork/contracts';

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

export async function walkRepository(rootDir, options = {}) {
  const maxFiles = options.maxFiles ?? IMPORT_LIMITS.maxFiles;
  const maxFileBytes = options.maxFileBytes ?? IMPORT_LIMITS.maxFileBytes;
  const maxTotalBytes = options.maxTotalBytes ?? IMPORT_LIMITS.maxTotalBytes;
  const onSymlink = options.onSymlink ?? 'reject';

  if (typeof rootDir !== 'string' || rootDir.trim().length === 0) {
    throw badRequest('Repository root path is required');
  }

  let resolvedRoot;
  try {
    resolvedRoot = await fs.realpath(rootDir);
  } catch {
    throw badRequest('Repository root path does not exist or is unreadable');
  }

  const rootStat = await fs.lstat(resolvedRoot);
  if (!rootStat.isDirectory()) {
    throw badRequest('Repository root must be a directory');
  }

  const files = [];
  let totalBytes = 0;

  async function visit(currentAbsDir, currentRelPosix) {
    const entries = await fs.readdir(currentAbsDir, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      const name = entry.name;
      const entryAbs = path.join(currentAbsDir, name);
      const entryRelPosix = currentRelPosix ? `${currentRelPosix}/${name}` : name;

      if (entry.isSymbolicLink()) {
        if (onSymlink === 'reject') {
          throw unsafePath(`Symbolic link "${entryRelPosix}" is not allowed`);
        }
        continue;
      }

      if (entry.isDirectory()) {
        if (IGNORED_DIR_SET.has(name)) {
          continue;
        }
        if (CREDENTIAL_DIR_SET.has(name.toLowerCase())) {
          throw unsafePath(`Credential directory "${entryRelPosix}" is not allowed`);
        }
        await visit(entryAbs, entryRelPosix);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      const lowerName = name.toLowerCase();
      if (CREDENTIAL_FILE_SET.has(lowerName) || lowerName.startsWith('.env.')) {
        throw unsafePath(`Credential file "${entryRelPosix}" is not allowed`);
      }

      const ext = path.posix.extname(lowerName);
      if (!ALLOWED_EXT_SET.has(ext)) {
        continue;
      }

      const { path: safeRelPath, language } = normalizeAndValidatePath(entryRelPosix);

      if (files.length + 1 > maxFiles) {
        throw payloadTooLarge(`Repository exceeds max file count of ${maxFiles}`);
      }

      const stat = await fs.lstat(entryAbs);
      if (stat.size > maxFileBytes) {
        throw payloadTooLarge(`File "${safeRelPath}" exceeds ${maxFileBytes} bytes`);
      }

      totalBytes += stat.size;
      if (totalBytes > maxTotalBytes) {
        throw payloadTooLarge(`Repository exceeds max total size of ${maxTotalBytes} bytes`);
      }

      const bytes = await fs.readFile(entryAbs);
      files.push({
        path: safeRelPath,
        language,
        bytes,
        byteLength: bytes.byteLength
      });
    }
  }

  await visit(resolvedRoot, '');
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  return {
    files,
    fileCount: files.length,
    totalBytes
  };
}
