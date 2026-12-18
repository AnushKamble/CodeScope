import { useCallback, useEffect, useState } from 'react';

export function matchRoute(pathname) {
  const clean = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');

  if (clean === '/') return { page: 'workspace', params: {} };
  if (clean === '/repositories') return { page: 'repositories', params: {} };
  if (clean === '/impact') return { page: 'impact', params: {} };
  if (clean === '/graph') return { page: 'graph', params: {} };
  if (clean === '/diagnostics') return { page: 'diagnostics', params: {} };
  if (clean === '/history') return { page: 'history', params: {} };

  let m = clean.match(/^\/repositories\/([^/]+)$/);
  if (m) return { page: 'overview', params: { repositoryId: decodeURIComponent(m[1]) } };

  m = clean.match(/^\/repositories\/([^/]+)\/import$/);
  if (m) return { page: 'import', params: { repositoryId: decodeURIComponent(m[1]) } };

  m = clean.match(/^\/repositories\/([^/]+)\/history$/);
  if (m) return { page: 'history', params: { repositoryId: decodeURIComponent(m[1]) } };

  m = clean.match(/^\/repositories\/([^/]+)\/snapshots\/([^/]+)$/);
  if (m) {
    return {
      page: 'overview',
      params: { repositoryId: decodeURIComponent(m[1]), snapshotId: decodeURIComponent(m[2]) }
    };
  }

  m = clean.match(/^\/repositories\/([^/]+)\/snapshots\/([^/]+)\/impact$/);
  if (m) {
    return {
      page: 'impact',
      params: { repositoryId: decodeURIComponent(m[1]), snapshotId: decodeURIComponent(m[2]) }
    };
  }

  m = clean.match(/^\/repositories\/([^/]+)\/snapshots\/([^/]+)\/graph$/);
  if (m) {
    return {
      page: 'graph',
      params: { repositoryId: decodeURIComponent(m[1]), snapshotId: decodeURIComponent(m[2]) }
    };
  }

  m = clean.match(/^\/repositories\/([^/]+)\/snapshots\/([^/]+)\/diagnostics$/);
  if (m) {
    return {
      page: 'diagnostics',
      params: { repositoryId: decodeURIComponent(m[1]), snapshotId: decodeURIComponent(m[2]) }
    };
  }

  return { page: 'workspace', params: {} };
}

export function buildPath(page, { repositoryId, snapshotId } = {}) {
  if (page === 'workspace') return '/';
  if (page === 'repositories') return '/repositories';
  if (page === 'import') {
    return repositoryId ? `/repositories/${encodeURIComponent(repositoryId)}/import` : '/repositories';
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
