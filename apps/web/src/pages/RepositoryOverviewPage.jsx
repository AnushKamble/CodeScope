import { buildPath } from '../app/router.jsx';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  StatusBadge
} from '../components/common/CommonUi.jsx';

export function RepositoryOverviewPage({
  repo,
  snapshot,
  graphData,
  graphError,
  onRetryGraph,
  issues,
  loading,
  error,
  onRetry,
  onNavigate
}) {
  if (loading && !snapshot) return <div className="page-container"><LoadingState label="Loading snapshot overview..." /></div>;
  if (error && !snapshot) return <div className="page-container"><ErrorState message={error} onRetry={onRetry} /></div>;
  if (!snapshot) {
    return (
      <div className="page-container">
        <EmptyState
          title="No snapshot selected"
          description="Select a repository and snapshot from the top bar or import a local repository."
          action={
            <button type="button" onClick={() => onNavigate(buildPath('repositories'))}>
              Browse Repositories
            </button>
          }
        />
      </div>
    );
  }

  const edges = graphData?.edges || [];
  const importEdgesCount = edges.filter((e) => e.kind === 'imports').length;
  const testEdgesCount = edges.filter((e) => e.kind === 'test_imports').length;
  const warningCount = (snapshot.issueCounts?.error ?? 0) + (snapshot.issueCounts?.warning ?? 0);

  return (
    <div className="page-container">
      <PageHeader
        title={`${repo?.name || 'Repository'} — Snapshot Overview`}
        subtitle={`Immutable snapshot #${snapshot.contentHash.slice(0, 12)} · Parser ${snapshot.parserVersion}`}
        actions={
          <>
            <StatusBadge status={snapshot.state} />
            <button
              type="button"
              className="secondary"
              onClick={() =>
                onNavigate(buildPath('diagnostics', { repositoryId: repo?.id, snapshotId: snapshot.id }))
              }
            >
              View Diagnostics
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() =>
                onNavigate(buildPath('impact', { repositoryId: repo?.id, snapshotId: snapshot.id }))
              }
            >
              Open Impact Analysis
            </button>
            <button
              type="button"
              onClick={() =>
                onNavigate(buildPath('graph', { repositoryId: repo?.id, snapshotId: snapshot.id }))
              }
            >
              Open Graph Explorer
            </button>
          </>
        }
      />

      {snapshot.state === 'partial' && (
        <div role="alert" className="banner banner-warn">
          Partial analysis: some files had syntax errors, dynamic imports/requires, or unresolved
          local imports. Static relationships may be incomplete.
        </div>
      )}

      {graphError && (
        <ErrorState
          message={`Graph summary unavailable: ${graphError}`}
          onRetry={onRetryGraph}
        />
      )}

      <div className="metrics-row">
        <div className="metric-box">
          <div className="metric-label">Files Discovered</div>
          <div className="metric-value">{snapshot.fileCount}</div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Files Parsed Cleanly</div>
          <div className="metric-value">{snapshot.coverage?.parsedFiles ?? 0}</div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Test Files Identified</div>
          <div className="metric-value">{snapshot.coverage?.testFiles ?? 0}</div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Dependency Edges</div>
          <div className="metric-value">{importEdgesCount}</div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Test Relationships</div>
          <div className="metric-value">{testEdgesCount}</div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Diagnostics</div>
          <div className="metric-value">{warningCount}</div>
        </div>
      </div>

      <div className="grid-12">
        <section className="panel col-8 stack" aria-label="Snapshot metadata">
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Analysis Summary</h2>
          <div className="nested-card stack" style={{ fontSize: '0.86rem' }}>
            <div>
              <strong>Content Hash (SHA-256):</strong>{' '}
              <span className="mono">{snapshot.contentHash}</span>
            </div>
            <div>
              <strong>Imported At:</strong>{' '}
              <span>{new Date(snapshot.createdAt).toLocaleString()}</span>
            </div>
            <div>
              <strong>Completed At:</strong>{' '}
              <span>{snapshot.completedAt ? new Date(snapshot.completedAt).toLocaleString() : 'In progress'}</span>
            </div>
            <div>
              <strong>Total Size:</strong> <span>{snapshot.totalBytes.toLocaleString()} bytes</span>
            </div>
          </div>
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Note: Zero warnings does not prove complete runtime dependency coverage. Static AST
            analysis cannot observe dynamic runtime dispatch or reflection.
          </p>
        </section>

        <section className="panel col-4 stack" aria-label="Warnings summary">
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Recent Diagnostics ({issues.length})</h2>
          {issues.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
              No parser or unresolved-import diagnostics recorded for this snapshot.
            </p>
          ) : (
            <ul className="compact-list" style={{ fontSize: '0.83rem', color: 'var(--text-secondary)' }}>
              {issues.slice(0, 5).map((issue) => (
                <li key={issue.id}>
                  <span className="mono">{issue.code}</span>: {issue.filePath || 'snapshot'}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
