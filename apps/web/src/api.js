const API_BASE = '/api/v1';

async function requestJson(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: {
      ...(options.body ? { 'content-type': 'application/json' } : {}),
      ...(options.headers || {})
    },
    ...options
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

export function fetchHealth() {
  return requestJson('/health');
}

export function listRepositories() {
  return requestJson('/repositories');
}

export function listRepositorySnapshots(repositoryId) {
  return requestJson(`/repositories/${encodeURIComponent(repositoryId)}/snapshots`);
}

export function getSnapshot(snapshotId) {
  return requestJson(`/snapshots/${encodeURIComponent(snapshotId)}`);
}

export function getSnapshotFiles(snapshotId, { q = '', testsOnly = false, limit = 200 } = {}) {
  const params = new URLSearchParams();
  params.set('limit', String(limit));
  if (q) params.set('q', q);
  if (testsOnly) params.set('testsOnly', 'true');
  return requestJson(`/snapshots/${encodeURIComponent(snapshotId)}/files?${params.toString()}`);
}

export function getSnapshotIssues(snapshotId, { severity = '', limit = 100 } = {}) {
  const params = new URLSearchParams();
  params.set('limit', String(limit));
  if (severity) params.set('severity', severity);
  return requestJson(`/snapshots/${encodeURIComponent(snapshotId)}/issues?${params.toString()}`);
}

export function getSnapshotGraph(snapshotId, { path = '', depth = 2, maxNodes = 200 } = {}) {
  const params = new URLSearchParams();
  params.set('depth', String(depth));
  params.set('maxNodes', String(maxNodes));
  if (path) params.set('path', path);
  return requestJson(`/snapshots/${encodeURIComponent(snapshotId)}/graph?${params.toString()}`);
}

export function computeImpact(snapshotId, changedFiles) {
  return requestJson(`/snapshots/${encodeURIComponent(snapshotId)}/impact`, {
    method: 'POST',
    body: JSON.stringify({ changedFiles })
  });
}

export async function exportTestPlan(snapshotId, changedFiles, format = 'text') {
  const res = await fetch(`${API_BASE}/snapshots/${encodeURIComponent(snapshotId)}/export-test-plan`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ changedFiles, format })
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
