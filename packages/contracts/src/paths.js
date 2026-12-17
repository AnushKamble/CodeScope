import path from 'node:path';
import { ALLOWED_EXTENSIONS, IGNORED_DIRECTORIES } from './constants.js';
import { unsafePath } from './errors.js';

const CREDENTIAL_BASENAMES = new Set([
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

const CREDENTIAL_DIRS = new Set(['.ssh', '.aws', '.gnupg']);

export function detectLanguage(posixPath) {
  const ext = path.posix.extname(posixPath).toLowerCase();
  if (ext === '.ts' || ext === '.tsx' || ext === '.mts' || ext === '.cts') {
    return 'ts';
  }
  if (ext === '.js' || ext === '.jsx' || ext === '.mjs' || ext === '.cjs') {
    return 'js';
  }
  return null;
}

export function normalizeAndValidatePath(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.length === 0) {
    throw unsafePath('File path must be a non-empty string');
  }
  if (rawPath.includes('\0')) {
    throw unsafePath('File path contains NUL byte');
  }
  if (rawPath.includes('\\')) {
    throw unsafePath('File path must use POSIX forward slashes');
  }
  if (/%2e|%2f|%5c/i.test(rawPath)) {
    throw unsafePath('File path contains encoded path separators or traversal');
  }
  if (rawPath.startsWith('/') || /^[a-zA-Z]:/.test(rawPath)) {
    throw unsafePath('Absolute file paths are not allowed');
  }

  const normalized = path.posix.normalize(rawPath.normalize('NFC'));
  if (
    normalized === '.' ||
    normalized === '..' ||
    normalized.startsWith('../') ||
    normalized.startsWith('/')
  ) {
    throw unsafePath('Path traversal is not allowed');
  }

  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw unsafePath('Invalid path segment');
    }
    if (IGNORED_DIRECTORIES.includes(seg)) {
      throw unsafePath(`Ignored directory "${seg}" cannot be imported`);
    }
    if (CREDENTIAL_DIRS.has(seg.toLowerCase())) {
      throw unsafePath(`Credential directory "${seg}" is not allowed`);
    }
  }

  const base = segments[segments.length - 1].toLowerCase();
  if (CREDENTIAL_BASENAMES.has(base) || base.startsWith('.env.')) {
    throw unsafePath(`Credential file "${segments[segments.length - 1]}" is not allowed`);
  }

  const ext = path.posix.extname(base);
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    throw unsafePath(`Unsupported file extension "${ext || '(none)'}"`);
  }

  return {
    path: normalized,
    language: detectLanguage(normalized)
  };
}
