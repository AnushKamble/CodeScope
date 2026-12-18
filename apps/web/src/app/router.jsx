import { useCallback, useEffect, useState } from 'react';

function safeDecode(segment) {
  try {
    const decoded = decodeURIComponent(segment);
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

export function matchRoute(pathname) {
  const clean = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');

  if (clean === '/') return { page: 'workspace', params: {} };
  if (clean === '/repositories') return { page: 'repositories', params: {} };
  if (clean === '/import') return { page: 'import', params: {} };
  if (clean === '/impact') return { page: 'impact', params: {} };
  if (clean === '/graph') return { page: 'graph', params: {} };
  if (clean === '/diagnostics') return { page: 'diagnostics', params: {} };
  if (clean === '/history') return { page: 'history', params: {} };

  let m = clean.match(/^\/repositories\/([^/]+)$/);
  if (m) {
    const repositoryId = safeDecode(m[1]);
    return repositoryId ? { page: 'overview', params: { repositoryId } } : { page: 'not-found', params: {} };
  }

  m = clean.match(/^\/repositories\/([^/]+)\/import$/);
  if (m) {
    const repositoryId = safeDecode(m[1]);
    return repositoryId ? { page: 'import', params: { repositoryId } } : { page: 'not-found', params: {} };
  }

  m = clean.match(/^\/repositories\/([^/]+)\/history$/);
  if (m) {
    const repositoryId = safeDecode(m[1]);
    return repositoryId ? { page: 'history', params: { repositoryId } } : { page: 'not-found', params: {} };
  }

  m = clean.match(/^\/repositories\/([^/]+)\/snapshots\/([^/]+)$/);
  if (m) {
    const repositoryId = safeDecode(m[1]);
    const snapshotId = safeDecode(m[2]);
    return repositoryId && snapshotId
      ? { page: 'overview', params: { repositoryId, snapshotId } }
      : { page: 'not-found', params: {} };
  }

  m = clean.match(/^\/repositories\/([^/]+)\/snapshots\/([^/]+)\/impact$/);
  if (m) {
    const repositoryId = safeDecode(m[1]);
    const snapshotId = safeDecode(m[2]);
    return repositoryId && snapshotId
      ? { page: 'impact', params: { repositoryId, snapshotId } }
      : { page: 'not-found', params: {} };
  }

  m = clean.match(/^\/repositories\/([^/]+)\/snapshots\/([^/]+)\/graph$/);
  if (m) {
    const repositoryId = safeDecode(m[1]);
    const snapshotId = safeDecode(m[2]);
    return repositoryId && snapshotId
      ? { page: 'graph', params: { repositoryId, snapshotId } }
      : { page: 'not-found', params: {} };
  }

  m = clean.match(/^\/repositories\/([^/]+)\/snapshots\/([^/]+)\/diagnostics$/);
  if (m) {
    const repositoryId = safeDecode(m[1]);
    const snapshotId = safeDecode(m[2]);
    return repositoryId && snapshotId
      ? { page: 'diagnostics', params: { repositoryId, snapshotId } }
      : { page: 'not-found', params: {} };
  }

  return { page: 'not-found', params: {} };
}

export function buildPath(page, { repositoryId, snapshotId } = {}) {
  if (page === 'workspace') return '/';
  if (page === 'repositories') return '/repositories';
  if (page === 'import') {
    return repositoryId ? `/repositories/${encodeURIComponent(repositoryId)}/import` : '/import';
  }
  if (page === 'history') {
    return repositoryId ? `/repositories/${encodeURIComponent(repositoryId)}/history` : '/history';
  }
  if (repositoryId && snapshotId) {
    const base = `/repositories/${encodeURIComponent(repositoryId)}/snapshots/${encodeURIComponent(snapshotId)}`;
    if (page === 'overview') return base;
    if (page === 'impact') return `${base}/impact`;
    if (page === 'graph') return `${base}/graph`;
    if (page === 'diagnostics') return `${base}/diagnostics`;
  }
  if (page === 'overview' && repositoryId) {
    return `/repositories/${encodeURIComponent(repositoryId)}`;
  }
  if (['impact', 'graph', 'diagnostics'].includes(page)) {
    return `/${page}`;
  }
  return '/';
}

export function useRouter() {
  const [locationState, setLocationState] = useState(() => ({
    pathname: window.location.pathname,
    search: window.location.search
  }));

  useEffect(() => {
    const onPop = () => {
      setLocationState({ pathname: window.location.pathname, search: window.location.search });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to) => {
    const url = new URL(to, window.location.origin);
    if (url.pathname + url.search !== window.location.pathname + window.location.search) {
      window.history.pushState({}, '', url.pathname + url.search);
      setLocationState({ pathname: url.pathname, search: url.search });
    }
  }, []);

  const route = matchRoute(locationState.pathname);
  const query = new URLSearchParams(locationState.search);
  return { ...route, pathname: locationState.pathname, query, navigate };
}
