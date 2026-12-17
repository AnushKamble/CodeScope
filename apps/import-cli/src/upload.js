import { badRequest } from '@patchwork/contracts';
import { walkRepository } from './walker.js';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export function assertLoopbackApiUrl(apiUrl) {
  let parsed;
  try {
    parsed = new URL(apiUrl);
  } catch {
    throw badRequest(`Invalid API URL: ${apiUrl}`);
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw badRequest('API URL must use http or https');
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw badRequest(`Refusing non-loopback API host "${parsed.hostname}"`);
  }
  return parsed.origin;
}

export async function uploadSnapshot({
  apiUrl = 'http://127.0.0.1:3001',
  repositoryName,
  rootDir,
  commitSha = null,
  fetchFn = globalThis.fetch,
  walkerOptions = {}
}) {
  const origin = assertLoopbackApiUrl(apiUrl);
  if (typeof repositoryName !== 'string' || repositoryName.trim().length === 0) {
    throw badRequest('repositoryName is required');
  }

  const walked = await walkRepository(rootDir, walkerOptions);
  if (walked.fileCount === 0) {
    throw badRequest('No supported JS/TS files found in repository');
  }

  const repoRes = await fetchFn(`${origin}/api/v1/repositories`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: repositoryName.trim() })
  });
  if (!repoRes.ok) {
    const errBody = await repoRes.text();
    throw new Error(`Failed to create repository (${repoRes.status}): ${errBody}`);
  }
  const repository = await repoRes.json();

  const snapRes = await fetchFn(`${origin}/api/v1/repositories/${repository.id}/snapshots`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      commitSha,
      files: walked.files.map((f) => ({
        path: f.path,
        content: f.bytes.toString('utf8')
      }))
    })
  });
  if (!snapRes.ok) {
    const errBody = await snapRes.text();
    throw new Error(`Failed to upload snapshot (${snapRes.status}): ${errBody}`);
  }
  const snapData = await snapRes.json();

  return {
    repository,
    ...snapData
  };
}
