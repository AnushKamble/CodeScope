import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getSnapshot,
  getSnapshotFiles,
  getSnapshotGraph,
  getSnapshotIssues,
  listRepositories,
  listRepositorySnapshots
} from './api.js';
import { buildPath, useRouter } from './app/router.jsx';
import { ErrorState, ToastRegion } from './components/common/CommonUi.jsx';
import { AppShell } from './components/shell/AppShell.jsx';
import { DiagnosticsPage } from './pages/DiagnosticsPage.jsx';
import { GraphExplorerPage } from './pages/GraphExplorerPage.jsx';
import { ImpactAnalysisPage } from './pages/ImpactAnalysisPage.jsx';
import { ImportRepositoryPage } from './pages/ImportRepositoryPage.jsx';
import { NotFoundPage } from './pages/NotFoundPage.jsx';
import { RepositoriesPage } from './pages/RepositoriesPage.jsx';
import { RepositoryOverviewPage } from './pages/RepositoryOverviewPage.jsx';
import { SnapshotHistoryPage } from './pages/SnapshotHistoryPage.jsx';
import { WorkspacePage } from './pages/WorkspacePage.jsx';

const INITIAL_LIST_STATE = { items: [], nextCursor: null, loading: false, error: '' };

export function App() {
  const router = useRouter();

  const [repos, setRepos] = useState([]);
  const [reposError, setReposError] = useState('');
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [snapshots, setSnapshots] = useState([]);
  const [latestByRepo, setLatestByRepo] = useState(() => new Map());

  const [snapshotState, setSnapshotState] = useState({ data: null, loading: false, error: '' });
  const [filesState, setFilesState] = useState(INITIAL_LIST_STATE);
  const [issuesState, setIssuesState] = useState(INITIAL_LIST_STATE);
  const [graphState, setGraphState] = useState({ data: null, loading: false, error: '' });

  const [filesFilter, setFilesFilter] = useState({ q: '', testsOnly: false });
  const [issuesSeverity, setIssuesSeverity] = useState('');
  const [toasts, setToasts] = useState([]);

  const snapReqRef = useRef(0);
  const filesReqRef = useRef(0);
  const issuesReqRef = useRef(0);
  const graphReqRef = useRef(0);

  const notify = useCallback((message) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const loadRepositories = useCallback(async () => {
    setReposError('');
    try {
      const data = await listRepositories();
      const items = data.items || [];
      setRepos(items);

      const latestMap = new Map();
      await Promise.all(
        items.slice(0, 10).map(async (r) => {
          try {
            const sRes = await listRepositorySnapshots(r.id, { limit: 1 });
            if (sRes.items?.[0]) latestMap.set(r.id, sRes.items[0]);
          } catch {
            // ignore individual repo fetch error
          }
        })
      );
      setLatestByRepo(latestMap);

      if (items.length > 0 && !selectedRepoId) {
        setSelectedRepoId(router.params.repositoryId || items[0].id);
      }
    } catch (err) {
      setReposError(err.message);
    }
  }, [router.params.repositoryId, selectedRepoId]);

  useEffect(() => {
    loadRepositories();
  }, [loadRepositories]);

  const loadSnapshotsForRepo = useCallback(async (repoId, signal) => {
    if (!repoId) {
      setSnapshots([]);
      return;
    }
    try {
      const res = await listRepositorySnapshots(repoId, { limit: 50, signal });
      const items = res.items || [];
      setSnapshots(items);
      if (items[0]) {
        setLatestByRepo((prev) => {
          const next = new Map(prev);
          next.set(repoId, items[0]);
          return next;
        });
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        setReposError(err.message);
      }
    }
  }, []);

  useEffect(() => {
    if (router.params.repositoryId && router.params.repositoryId !== selectedRepoId) {
      setSelectedRepoId(router.params.repositoryId);
    }
  }, [router.params.repositoryId, selectedRepoId]);

  useEffect(() => {
    const controller = new AbortController();
    loadSnapshotsForRepo(selectedRepoId, controller.signal);
    return () => controller.abort();
  }, [selectedRepoId, loadSnapshotsForRepo]);

  const targetSnapshotId = router.params.snapshotId || snapshots[0]?.id || '';

  const fetchSnapshotSummary = useCallback(async (snapshotId, signal) => {
    const reqId = ++snapReqRef.current;
    if (!snapshotId) {
      setSnapshotState({ data: null, loading: false, error: '' });
      return;
    }
    setSnapshotState({ data: null, loading: true, error: '' });
    try {
      const snap = await getSnapshot(snapshotId, { signal });
      if (reqId !== snapReqRef.current) return;
      setSnapshotState({ data: snap, loading: false, error: '' });
    } catch (err) {
      if (err.name === 'AbortError' || reqId !== snapReqRef.current) return;
      setSnapshotState({ data: null, loading: false, error: err.message });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchSnapshotSummary(targetSnapshotId, controller.signal);
    return () => controller.abort();
  }, [targetSnapshotId, fetchSnapshotSummary]);

  const activeSnapshot = snapshotState.data;
  const repoSnapshotMismatch = Boolean(
    router.params.repositoryId &&
      activeSnapshot &&
      activeSnapshot.repositoryId !== router.params.repositoryId
  );

  // Page-scoped: Files (Impact page)
  const fetchFiles = useCallback(
    async (snapshotId, { q = '', testsOnly = false, cursor = null, append = false, signal } = {}) => {
      const reqId = ++filesReqRef.current;
      if (!snapshotId) {
        setFilesState(INITIAL_LIST_STATE);
        return;
      }
      setFilesState((prev) => ({
        items: append ? prev.items : [],
        nextCursor: append ? prev.nextCursor : null,
        loading: true,
        error: ''
      }));
      try {
        const res = await getSnapshotFiles(snapshotId, { q, testsOnly, limit: 100, cursor, signal });
        if (reqId !== filesReqRef.current) return;
        setFilesState((prev) => ({
          items: append ? [...prev.items, ...(res.items || [])] : res.items || [],
          nextCursor: res.nextCursor || null,
          loading: false,
          error: ''
        }));
      } catch (err) {
        if (err.name === 'AbortError' || reqId !== filesReqRef.current) return;
        setFilesState((prev) => ({ ...prev, loading: false, error: err.message }));
      }
    },
    []
  );

  useEffect(() => {
    if (router.page !== 'impact' || !targetSnapshotId || repoSnapshotMismatch) return undefined;
    const controller = new AbortController();
    fetchFiles(targetSnapshotId, {
      q: filesFilter.q,
      testsOnly: filesFilter.testsOnly,
      signal: controller.signal
    });
    return () => controller.abort();
  }, [router.page, targetSnapshotId, repoSnapshotMismatch, filesFilter.q, filesFilter.testsOnly, fetchFiles]);

  // Page-scoped: Issues (Overview & Diagnostics)
  const fetchIssues = useCallback(
    async (snapshotId, { severity = '', cursor = null, append = false, signal } = {}) => {
      const reqId = ++issuesReqRef.current;
      if (!snapshotId) {
        setIssuesState(INITIAL_LIST_STATE);
        return;
      }
      setIssuesState((prev) => ({
        items: append ? prev.items : [],
        nextCursor: append ? prev.nextCursor : null,
        loading: true,
        error: ''
      }));
      try {
        const res = await getSnapshotIssues(snapshotId, { severity, limit: 50, cursor, signal });
        if (reqId !== issuesReqRef.current) return;
        setIssuesState((prev) => ({
          items: append ? [...prev.items, ...(res.items || [])] : res.items || [],
          nextCursor: res.nextCursor || null,
          loading: false,
          error: ''
        }));
      } catch (err) {
        if (err.name === 'AbortError' || reqId !== issuesReqRef.current) return;
        setIssuesState((prev) => ({ ...prev, loading: false, error: err.message }));
      }
    },
    []
  );

  useEffect(() => {
    if (!['overview', 'diagnostics'].includes(router.page) || !targetSnapshotId || repoSnapshotMismatch) {
      return undefined;
    }
    const controller = new AbortController();
    fetchIssues(targetSnapshotId, {
      severity: router.page === 'diagnostics' ? issuesSeverity : '',
      signal: controller.signal
    });
    return () => controller.abort();
  }, [router.page, targetSnapshotId, repoSnapshotMismatch, issuesSeverity, fetchIssues]);

  // Page-scoped: Graph (Overview & Graph Explorer)
  const fetchGraph = useCallback(async (snapshotId, signal) => {
    const reqId = ++graphReqRef.current;
    if (!snapshotId) {
      setGraphState({ data: null, loading: false, error: '' });
      return;
    }
    setGraphState({ data: null, loading: true, error: '' });
    try {
      const res = await getSnapshotGraph(snapshotId, { depth: 2, maxNodes: 500, signal });
      if (reqId !== graphReqRef.current) return;
      setGraphState({ data: res, loading: false, error: '' });
    } catch (err) {
      if (err.name === 'AbortError' || reqId !== graphReqRef.current) return;
      setGraphState({ data: null, loading: false, error: err.message });
    }
  }, []);

  useEffect(() => {
    if (!['overview', 'graph'].includes(router.page) || !targetSnapshotId || repoSnapshotMismatch) {
      return undefined;
    }
    const controller = new AbortController();
    fetchGraph(targetSnapshotId, controller.signal);
    return () => controller.abort();
  }, [router.page, targetSnapshotId, repoSnapshotMismatch, fetchGraph]);

  const activeRepo = repos.find((r) => r.id === selectedRepoId) || null;
  const missingRepoParam = Boolean(
    router.params.repositoryId && repos.length > 0 && !repos.some((r) => r.id === router.params.repositoryId)
  );

  function handleSelectRepo(repoId) {
    setSelectedRepoId(repoId);
    setSnapshotState({ data: null, loading: false, error: '' });
    if (repoId) {
      router.navigate(buildPath('overview', { repositoryId: repoId }));
    }
  }

  function handleSelectSnapshot(snapId) {
    if (snapId && selectedRepoId) {
      const page = ['overview', 'impact', 'graph', 'diagnostics'].includes(router.page)
        ? router.page
        : 'overview';
      router.navigate(buildPath(page, { repositoryId: selectedRepoId, snapshotId: snapId }));
    }
  }

  function handleOpenRepo(repoId, snapId) {
    setSelectedRepoId(repoId);
    router.navigate(buildPath('overview', { repositoryId: repoId, snapshotId: snapId }));
  }

  let content = null;
  if (router.page === 'not-found') {
    content = <NotFoundPage pathname={router.pathname} onNavigate={router.navigate} />;
  } else if (missingRepoParam || repoSnapshotMismatch) {
    content = (
      <div className="page-container">
        <ErrorState
          message={
            missingRepoParam
              ? `Repository "${router.params.repositoryId}" was not found.`
              : `Snapshot "${targetSnapshotId}" does not belong to repository "${router.params.repositoryId}".`
          }
          onRetry={() => router.navigate(buildPath('repositories'))}
        />
      </div>
    );
  } else if (router.page === 'workspace') {
    content = (
      <WorkspacePage
        repos={repos}
        latestByRepo={latestByRepo}
        error={reposError}
        onRetry={loadRepositories}
        onOpenRepo={handleOpenRepo}
        onNavigate={router.navigate}
        onNotify={notify}
      />
    );
  } else if (router.page === 'repositories') {
    content = (
      <RepositoriesPage
        repos={repos}
        latestByRepo={latestByRepo}
        onOpenRepo={handleOpenRepo}
        onNavigate={router.navigate}
        onRefresh={loadRepositories}
      />
    );
  } else if (router.page === 'import') {
    content = (
      <ImportRepositoryPage
        repo={activeRepo}
        snapshots={snapshots}
        onRefreshSnapshots={(id) => loadSnapshotsForRepo(id)}
        onImported={(importedRepo, importedSnap) => {
          setRepos((prev) =>
            prev.some((r) => r.id === importedRepo.id) ? prev : [importedRepo, ...prev]
          );
          setSelectedRepoId(importedRepo.id);
          setLatestByRepo((prev) => {
            const next = new Map(prev);
            next.set(importedRepo.id, importedSnap);
            return next;
          });
          loadSnapshotsForRepo(importedRepo.id);
        }}
        onNavigate={router.navigate}
        onNotify={notify}
      />
    );
  } else if (router.page === 'impact') {
    content = (
      <ImpactAnalysisPage
        repo={activeRepo}
        snapshot={activeSnapshot}
        snapshotLoading={snapshotState.loading}
        snapshotError={snapshotState.error}
        files={filesState.items}
        filesLoading={filesState.loading}
        filesError={filesState.error}
        filesNextCursor={filesState.nextCursor}
        filesFilter={filesFilter}
        onFilesFilterChange={setFilesFilter}
        onLoadMoreFiles={() =>
          fetchFiles(targetSnapshotId, {
            q: filesFilter.q,
            testsOnly: filesFilter.testsOnly,
            cursor: filesState.nextCursor,
            append: true
          })
        }
        onRetryFiles={() =>
          fetchFiles(targetSnapshotId, { q: filesFilter.q, testsOnly: filesFilter.testsOnly })
        }
        onNavigate={router.navigate}
        onNotify={notify}
      />
    );
  } else if (router.page === 'graph') {
    content = (
      <GraphExplorerPage
        repo={activeRepo}
        snapshot={activeSnapshot}
        snapshotLoading={snapshotState.loading}
        snapshotError={snapshotState.error}
        graphData={graphState.data}
        loading={graphState.loading}
        error={graphState.error}
        onRetryGraph={() => fetchGraph(targetSnapshotId)}
        query={router.query}
        onNavigate={router.navigate}
        onNotify={notify}
      />
    );
  } else if (router.page === 'diagnostics') {
    content = (
      <DiagnosticsPage
        repo={activeRepo}
        snapshot={activeSnapshot}
        issues={issuesState.items}
        loading={issuesState.loading}
        error={issuesState.error}
        nextCursor={issuesState.nextCursor}
        severityFilter={issuesSeverity}
        onSeverityChange={setIssuesSeverity}
        onLoadMore={() =>
          fetchIssues(targetSnapshotId, {
            severity: issuesSeverity,
            cursor: issuesState.nextCursor,
            append: true
          })
        }
        onRetry={() => fetchIssues(targetSnapshotId, { severity: issuesSeverity })}
        onNavigate={router.navigate}
      />
    );
  } else if (router.page === 'history') {
    content = (
      <SnapshotHistoryPage
        repo={activeRepo}
        snapshots={snapshots}
        onSelectSnapshot={handleSelectSnapshot}
        onNavigate={router.navigate}
      />
    );
  } else {
    content = (
      <RepositoryOverviewPage
        repo={activeRepo}
        snapshot={activeSnapshot}
        graphData={graphState.data}
        graphError={graphState.error}
        onRetryGraph={() => fetchGraph(targetSnapshotId)}
        issues={issuesState.items}
        loading={snapshotState.loading}
        error={snapshotState.error}
        onRetry={() => fetchSnapshotSummary(targetSnapshotId)}
        onNavigate={router.navigate}
      />
    );
  }

  return (
    <>
      <AppShell
        activePage={router.page}
        repos={repos}
        selectedRepoId={selectedRepoId}
        onSelectRepo={handleSelectRepo}
        snapshots={snapshots}
        activeSnapshot={activeSnapshot}
        onSelectSnapshot={handleSelectSnapshot}
        onNavigate={router.navigate}
      >
        {content}
      </AppShell>
      <ToastRegion toasts={toasts} />
    </>
  );
}
