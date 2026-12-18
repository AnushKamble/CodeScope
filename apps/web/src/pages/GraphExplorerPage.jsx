import { useEffect, useState } from 'react';
import { buildPath } from '../app/router.jsx';
import { computeImpact, getSnapshotFiles, getSnapshotGraph } from '../api.js';
import { EmptyState, ErrorState, LoadingState, PageHeader } from '../components/common/CommonUi.jsx';
import { GraphExplorer } from '../components/GraphExplorer.jsx';

export function GraphExplorerPage({
  repo,
  snapshot,
  snapshotLoading,
  snapshotError,
  graphData,
  loading,
  error,
  onRetryGraph,
  query,
  onNavigate,
  onNotify
}) {
  const [impactResult, setImpactResult] = useState(null);
  const [impactError, setImpactError] = useState('');
  const [focusedGraph, setFocusedGraph] = useState(null);
  const [focusPath, setFocusPath] = useState('');
  const [focusLoading, setFocusLoading] = useState(false);

  const changedParam = query?.get('changed') || '';
  const testParam = query?.get('test') || null;
  const focusParam = query?.get('focus') || null;

  useEffect(() => {
    setFocusedGraph(null);
    setFocusPath('');
  }, [snapshot?.id]);

  useEffect(() => {
    if (!snapshot?.id || !changedParam) {
      setImpactResult(null);
      return;
    }
    const changedFiles = changedParam
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (changedFiles.length === 0) return;

    computeImpact(snapshot.id, changedFiles)
      .then((res) => {
        setImpactResult(res);
        setImpactError('');
      })
      .catch((err) => setImpactError(err.message));
  }, [snapshot?.id, changedParam]);

  async function handleAnalyzeFile(filePath) {
    if (!snapshot?.id) return;
    try {
      const res = await computeImpact(snapshot.id, [filePath]);
      setImpactResult(res);
      setImpactError('');
      onNotify?.(`Computed impact for ${filePath}: ${res.recommendations.length} test(s)`);
    } catch (err) {
      setImpactError(err.message);
    }
  }

  async function handleSearchSnapshot(q) {
    if (!snapshot?.id || !q.trim()) return [];
    const res = await getSnapshotFiles(snapshot.id, { q: q.trim(), limit: 20 });
    return res.items || [];
  }

  async function handleFocusNeighborhood(relPath) {
    if (!snapshot?.id || !relPath) return;
    setFocusLoading(true);
    try {
      const res = await getSnapshotGraph(snapshot.id, { path: relPath, depth: 2, maxNodes: 200 });
      setFocusedGraph(res);
      setFocusPath(relPath);
    } catch (err) {
      setImpactError(err.message);
    } finally {
      setFocusLoading(false);
    }
  }

  function handleClearFocus() {
    setFocusedGraph(null);
    setFocusPath('');
  }

  if (snapshotLoading && !snapshot) {
    return (
      <div className="page-container">
        <LoadingState label="Loading snapshot..." />
      </div>
    );
  }

  if (snapshotError && !snapshot) {
    return (
      <div className="page-container">
        <ErrorState message={snapshotError} />
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="page-container">
        <EmptyState
          title="No snapshot selected"
          description="Select a repository and snapshot to explore its static dependency graph."
          action={
            <button type="button" onClick={() => onNavigate(buildPath('repositories'))}>
              Browse Repositories
            </button>
          }
        />
      </div>
    );
  }

  return (
    <div className="page-container-graph">
      <PageHeader
        title="Graph Explorer"
        subtitle={`${repo?.name || 'Repository'} · Snapshot #${snapshot.contentHash.slice(0, 8)}`}
        actions={
          <button
            type="button"
            className="secondary"
            onClick={() =>
              onNavigate(buildPath('impact', { repositoryId: repo?.id, snapshotId: snapshot.id }))
            }
          >
            Impact Analysis Workflow
          </button>
        }
      />

      {error && <ErrorState message={`Graph load failed: ${error}`} onRetry={onRetryGraph} />}

      <GraphExplorer
        graphData={focusedGraph || graphData}
        impactResult={impactResult}
        loading={loading || focusLoading}
        errorMsg={impactError}
        snapshotState={snapshot.state}
        initialSelectedTest={testParam || focusParam}
        focusPath={focusPath}
        onClearFocus={handleClearFocus}
        onClearImpact={() => setImpactResult(null)}
        onFocusNeighborhood={handleFocusNeighborhood}
        onSearchSnapshot={handleSearchSnapshot}
        onAnalyzeFile={handleAnalyzeFile}
        onNotify={onNotify}
      />
    </div>
  );
}
