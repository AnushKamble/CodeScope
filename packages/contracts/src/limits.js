import { IMPORT_LIMITS } from './constants.js';
import { badRequest, payloadTooLarge, unsafePath } from './errors.js';
import { computeFileHash } from './hash.js';
import { normalizeAndValidatePath } from './paths.js';

export function validateSnapshotFiles(rawFiles) {
  if (!Array.isArray(rawFiles) || rawFiles.length === 0) {
    throw badRequest('Snapshot must include at least one file');
  }
  if (rawFiles.length > IMPORT_LIMITS.maxFiles) {
    throw payloadTooLarge(`Snapshot exceeds max file count of ${IMPORT_LIMITS.maxFiles}`);
  }

  const seenPaths = new Set();
  const normalized = [];
  let totalBytes = 0;

  for (const entry of rawFiles) {
    if (!entry || typeof entry !== 'object') {
      throw badRequest('Each file entry must be an object');
    }
    const { path: relPath, language } = normalizeAndValidatePath(entry.path);
    if (seenPaths.has(relPath)) {
      throw unsafePath(`Duplicate normalized path "${relPath}"`);
    }
    seenPaths.add(relPath);

    const bytes = Buffer.isBuffer(entry.bytes)
      ? entry.bytes
      : Buffer.from(typeof entry.content === 'string' ? entry.content : '', 'utf8');

    if (bytes.byteLength > IMPORT_LIMITS.maxFileBytes) {
      throw payloadTooLarge(`File "${relPath}" exceeds ${IMPORT_LIMITS.maxFileBytes} bytes`);
    }

    totalBytes += bytes.byteLength;
    if (totalBytes > IMPORT_LIMITS.maxTotalBytes) {
      throw payloadTooLarge(`Snapshot exceeds max total size of ${IMPORT_LIMITS.maxTotalBytes} bytes`);
    }

    normalized.push({
      path: relPath,
      language,
      bytes,
      byteLength: bytes.byteLength,
      contentHash: computeFileHash(bytes)
    });
  }

  normalized.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files: normalized, totalBytes };
}
