import { useMemo, useState } from 'react';
import { buildPath } from '../app/router.jsx';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  StatusBadge
} from '../components/common/CommonUi.jsx';

const CATEGORY_LABELS = {
  SYNTAX_ERROR: 'Syntax / Parser Error',
  UNRESOLVED_IMPORT: 'Unresolved Local Import',
  DYNAMIC_IMPORT: 'Dynamic import()',
  DYNAMIC_REQUIRE: 'Dynamic require()',
  JOB_TIMEOUT: 'Worker Timeout',
  WORKER_ERROR: 'Worker Failure'
};

export function DiagnosticsPage({
  repo,
  snapshot,
  issues,
  loading,
  error,
  nextCursor,
  severityFilter = '',
  onSeverityChange,
  onLoadMore,
  onRetry,
  onNavigate
}) {
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [search, setSearch] = useState('');

  const categories = useMemo(
    () => Array.from(new Set(issues.map((i) => i.code))).sort(),
    [issues]
  );

  const filtered = useMemo(
    () =>
      issues.filter((i) => {
        if (severityFilter && i.severity !== severityFilter) return false;
        if (categoryFilter !== 'all' && i.code !== categoryFilter) return false;
        if (search) {
          const q = search.toLowerCase();
          const matchFile = (i.filePath || '').toLowerCase().includes(q);
          const matchMsg = (i.message || '').toLowerCase().includes(q);
          if (!matchFile && !matchMsg) return false;
        }
        return true;
      }),
    [issues, severityFilter, categoryFilter, search]
  );

  if (!snapshot) {
    return (
      <div className="page-container">
        <EmptyState
          title="No snapshot selected"
          description="Select a snapshot to inspect parser errors, unresolved imports, and dynamic constructs."
          action={
            <button type="button" onClick={() => onNavigate(buildPath('repositories'))}>
              Browse Repositories
            </button>
          }
        />
      </div>
    );
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;

  return (
    <div className="page-container">
      <PageHeader
        title="Analysis Diagnostics"
        subtitle={`Static-analysis limitations and parse issues for snapshot #${snapshot.contentHash.slice(0, 8)}`}
        actions={
          <button
            type="button"
            className="secondary"
            onClick={() =>
              onNavigate(buildPath('graph', { repositoryId: repo?.id, snapshotId: snapshot.id }))
            }
          >
            Open Graph Explorer
          </button>
        }
      />

      <div className="metrics-row">
        <div className="metric-box">
          <div className="metric-label">Total Diagnostics</div>
          <div className="metric-value">{issues.length}</div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Errors</div>
          <div className="metric-value" style={{ color: 'var(--error-color)' }}>
            {errorCount}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Warnings</div>
          <div className="metric-value" style={{ color: 'var(--warn-color)' }}>
            {warningCount}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Categories</div>
          <div className="metric-value">{categories.length}</div>
        </div>
      </div>

      <div className="row">
        <input
          type="search"
          aria-label="Search diagnostics"
          placeholder="Search by file path or message..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ minWidth: 240, flex: 1 }}
        />
        <select
          aria-label="Filter by severity"
          value={severityFilter}
          onChange={(e) => onSeverityChange?.(e.target.value)}
        >
          <option value="">All severities</option>
          <option value="error">Error</option>
          <option value="warning">Warning</option>
          <option value="info">Info</option>
        </select>
        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
        >
          <option value="all">All categories</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c] || c}
            </option>
          ))}
        </select>
      </div>

      {error && <ErrorState message={error} onRetry={onRetry} />}

      {loading && issues.length === 0 ? (
        <LoadingState label="Loading diagnostics..." />
      ) : filtered.length === 0 ? (
        <EmptyState
          title={issues.length === 0 ? 'No diagnostics recorded' : 'No matching diagnostics'}
          description={
            issues.length === 0
              ? 'All eligible files parsed without recorded syntax errors, dynamic imports, or unresolved local specifiers.'
              : 'Clear or adjust your diagnostic filters.'
          }
        />
      ) : (
        <section className="panel" aria-label="Diagnostics list">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Category</th>
                  <th>File</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((issue) => (
                  <tr key={issue.id}>
                    <td>
                      <StatusBadge status={issue.severity} />
                    </td>
                    <td>
                      <div>{CATEGORY_LABELS[issue.code] || issue.code}</div>
                      <div className="mono" style={{ color: 'var(--text-muted)' }}>
                        {issue.code}
                      </div>
                    </td>
                    <td className="mono">{issue.filePath || '-'}</td>
                    <td>{issue.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {nextCursor && (
            <div style={{ marginTop: '0.75rem' }}>
              <button type="button" className="secondary" disabled={loading} onClick={onLoadMore}>
                {loading ? 'Loading...' : 'Load more diagnostics'}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
