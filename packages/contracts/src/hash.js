import crypto from 'node:crypto';

export function computeFileHash(contentBytes) {
  const buf = Buffer.isBuffer(contentBytes) ? contentBytes : Buffer.from(contentBytes, 'utf8');
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function computeSnapshotHash(files) {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const hash = crypto.createHash('sha256');
  for (const file of sorted) {
    const buf = Buffer.isBuffer(file.bytes) ? file.bytes : Buffer.from(file.content ?? '', 'utf8');
    hash.update(file.path, 'utf8');
    hash.update('\0', 'utf8');
    hash.update(String(buf.byteLength), 'utf8');
    hash.update('\0', 'utf8');
    hash.update(buf);
    hash.update('\0', 'utf8');
  }
  return hash.digest('hex');
}
