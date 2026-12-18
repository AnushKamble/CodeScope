const API_BASE = '/api/v1';

async function requestJson(path, options = {}) {
  const { signal, headers, body, ...rest } = options;
  const res = await fetch(`${API_BASE}${path}`, {
    signal,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(headers || {})
    },
    ...(body ? { body } : {}),
    ...rest
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const msg =
      data && typeof data === 'object' && data.error?.message
        ? data.error.message
        : `Request failed with status ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    err.code = data?.error?.code || 'REQUEST_ERROR';
    throw err;
  }

  return data;
}

export function fetchHealth({ signal } = {}) {
  return requestJson('/health', { signal });
}

export function listRepositories({ signal } = {}) {
  return requestJson('/repositories', { signal });
}

export function importGithubRepository({ url, branch = '', name = '', signal } = {}) {
  return requestJson('/repositories/import-github', {
    method: 'POST',
    body: JSON.stringify({
      url,
      branch: branch || null,
      name: name || null
    }),
    signal
  });
}

export function listRepositorySnapshots(repositoryId, { limit = 50, cursor = null, signal } = {}) {
  const params = new URLSearchParams();
  params.set('limit', String(limit));
  if (cursor) params.set('cursor', cursor);
  return requestJson(`/repositories/${encodeURIComponent(repositoryId)}/snapshots?${params.toString()}`, {
    signal
  });
}

export function compareRepositorySnapshots(repositoryId, baseId, targetId, { signal } = {}) {
  const params = new URLSearchParams({ base: baseId, target: targetId });
  return requestJson(
    `/repositories/${encodeURIComponent(repositoryId)}/snapshots/compare?${params.toString()}`,
    { signal }
  );
}

export function getSnapshot(snapshotId, { signal } = {}) {
  return requestJson(`/snapshots/${encodeURIComponent(snapshotId)}`, { signal });
}

export function getSnapshotFiles(
  snapshotId,
  { q = '', testsOnly = false, limit = 100, cursor = null, signal } = {}
) {
  const params = new URLSearchParams();
  params.set('limit', String(limit));
  if (q) params.set('q', q);
  if (testsOnly) params.set('testsOnly', 'true');
  if (cursor) params.set('cursor', cursor);
  return requestJson(`/snapshots/${encodeURIComponent(snapshotId)}/files?${params.toString()}`, {
    signal
  });
}

export function getSnapshotIssues(
  snapshotId,
  { severity = '', limit = 50, cursor = null, signal } = {}
) {
  const params = new URLSearchParams();
  params.set('limit', String(limit));
  if (severity) params.set('severity', severity);
  if (cursor) params.set('cursor', cursor);
  return requestJson(`/snapshots/${encodeURIComponent(snapshotId)}/issues?${params.toString()}`, {
    signal
  });
}

export function getSnapshotGraph(snapshotId, { path = '', depth = 2, maxNodes = 200, signal } = {}) {
  const params = new URLSearchParams();
  params.set('depth', String(depth));
  params.set('maxNodes', String(maxNodes));
  if (path) params.set('path', path);
  return requestJson(`/snapshots/${encodeURIComponent(snapshotId)}/graph?${params.toString()}`, {
    signal
  });
}

export function computeImpact(snapshotId, changedFiles, { signal } = {}) {
  return requestJson(`/snapshots/${encodeURIComponent(snapshotId)}/impact`, {
    method: 'POST',
    body: JSON.stringify({ changedFiles }),
    signal
  });
}

export async function exportTestPlan(snapshotId, changedFiles, format = 'text', { signal } = {}) {
  const res = await fetch(`${API_BASE}/snapshots/${encodeURIComponent(snapshotId)}/export-test-plan`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ changedFiles, format }),
    signal
  });

  const text = await res.text();
  if (!res.ok) {
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    throw new Error(parsed?.error?.message || `Export failed (${res.status})`);
  }
  return text;
}
