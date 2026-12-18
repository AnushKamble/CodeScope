import { useCallback, useEffect, useState } from 'react';
import {
  getSnapshot,
  getSnapshotFiles,
  getSnapshotGraph,
  getSnapshotIssues,
  listRepositories,
  listRepositorySnapshots
} from './api.js';
import { buildPath, useRouter } from './app/router.jsx';
import { ToastRegion } from './components/common/CommonUi.jsx';
import { AppShell } from './components/shell/AppShell.jsx';
import { DiagnosticsPage } from './pages/DiagnosticsPage.jsx';
import { GraphExplorerPage } from './pages/GraphExplorerPage.jsx';
import { ImpactAnalysisPage } from './pages/ImpactAnalysisPage.jsx';
import { ImportRepositoryPage } from './pages/ImportRepositoryPage.jsx';
import { RepositoriesPage } from './pages/RepositoriesPage.jsx';
import { RepositoryOverviewPage } from './pages/RepositoryOverviewPage.jsx';
import { SnapshotHistoryPage } from './pages/SnapshotHistoryPage.jsx';
import { WorkspacePage } from './pages/WorkspacePage.jsx';

export function App() {
  const router = useRouter();

  const [repos, setRepos] = useState([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [snapshots, setSnapshots] = useState([]);
  const [latestByRepo, setLatestByRepo] = useState(() => new Map());

  const [activeSnapshot, setActiveSnapshot] = useState(null);
  const [files, setFiles] = useState([]);
  const [issues, setIssues] = useState([]);
  const [graphData, setGraphData] = useState(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toasts, setToasts] = useState([]);

  const notify = useCallback((message) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const loadRepositories = useCallback(async () => {
    try {
      const data = await listRepositories();
      const items = data.items || [];
      setRepos(items);

      const latestMap = new Map();
      await Promise.all(
        items.slice(0, 10).map(async (r) => {
          try {
            const sRes = await listRepositorySnapshots(r.id);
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
      setError(err.message);
    }
  }, [router.params.repositoryId, selectedRepoId]);

  useEffect(() => {
    loadRepositories();
  }, [loadRepositories]);

  const loadSnapshotsForRepo = useCallback(async (repoId) => {
    if (!repoId) {
      setSnapshots([]);
      return;
    }
    try {
      const res = await listRepositorySnapshots(repoId);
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
      setError(err.message);
    }
  }, []);

  useEffect(() => {
    if (router.params.repositoryId && router.params.repositoryId !== selectedRepoId) {
      setSelectedRepoId(router.params.repositoryId);
    }
  }, [router.params.repositoryId, selectedRepoId]);

  useEffect(() => {
    loadSnapshotsForRepo(selectedRepoId);
  }, [selectedRepoId, loadSnapshotsForRepo]);

  const loadSnapshotDetails = useCallback(async (snapshotId) => {
    if (!snapshotId) {
      setActiveSnapshot(null);
      setFiles([]);
      setIssues([]);
      setGraphData(null);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [snap, filesRes, issuesRes, graphRes] = await Promise.all([
        getSnapshot(snapshotId),
        getSnapshotFiles(snapshotId, { limit: 200 }),
        getSnapshotIssues(snapshotId, { limit: 100 }),
        getSnapshotGraph(snapshotId, { depth: 2, maxNodes: 500 })
      ]);
      setActiveSnapshot(snap);
      setFiles(filesRes.items || []);
      setIssues(issuesRes.items || []);
      setGraphData(graphRes);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const targetSnapshotId = router.params.snapshotId || snapshots[0]?.id || '';
  useEffect(() => {
    if (targetSnapshotId && targetSnapshotId !== activeSnapshot?.id) {
      loadSnapshotDetails(targetSnapshotId);
    }
  }, [targetSnapshotId, activeSnapshot?.id, loadSnapshotDetails]);

  const activeRepo = repos.find((r) => r.id === selectedRepoId) || null;

  function handleSelectRepo(repoId) {
    setSelectedRepoId(repoId);
    setActiveSnapshot(null);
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
    router.navigate(
      buildPath('overview', { repositoryId: repoId, snapshotId: snapId })
    );
  }

  let content = null;
  if (router.page === 'workspace') {
    content = (
      <WorkspacePage
        repos={repos}
        latestByRepo={latestByRepo}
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
        onRefreshSnapshots={loadSnapshotsForRepo}
        onNavigate={router.navigate}
        onNotify={notify}
      />
    );
  } else if (router.page === 'impact') {
    content = (
      <ImpactAnalysisPage
        repo={activeRepo}
        snapshot={activeSnapshot}
        files={files}
        onNavigate={router.navigate}
        onNotify={notify}
      />
    );
  } else if (router.page === 'graph') {
    content = (
      <GraphExplorerPage
        repo={activeRepo}
        snapshot={activeSnapshot}
        graphData={graphData}
        loading={loading}
        error={error}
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
        issues={issues}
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
        graphData={graphData}
        issues={issues}
        loading={loading}
        error={error}
        onRetry={() => loadSnapshotDetails(targetSnapshotId)}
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
