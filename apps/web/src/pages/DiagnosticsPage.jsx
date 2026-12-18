import { useMemo, useState } from 'react';
import { buildPath } from '../app/router.jsx';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  StatusBadge
} from '../components/common/CommonUi.jsx';

const CATEGORY_INFO = {
  SYNTAX_ERROR: {
    label: 'Syntax / Parser Error',
    explanation: 'TypeScript Compiler API reported a syntax diagnostic; partial or zero edges extracted.'
  },
  UNRESOLVED_IMPORT: {
    label: 'Unresolved Local Import',
    explanation: 'Relative or alias import target was not found in the imported snapshot.'
  },
  DYNAMIC_IMPORT: {
    label: 'Dynamic import()',
    explanation: 'Runtime import() expression cannot be statically resolved to a fixed file.'
  },
  DYNAMIC_REQUIRE: {
    label: 'Dynamic require()',
    explanation: 'Non-literal require() call cannot be statically resolved.'
  },
  JOB_TIMEOUT: {
    label: 'Worker Timeout',
    explanation: 'Indexing job exceeded the worker time limit before completion.'
  },
  WORKER_ERROR: {
    label: 'Worker Failure',
    explanation: 'Indexing worker terminated with an error without executing repository code.'
  }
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

  const parsedCount = snapshot.coverage?.parsedFiles ?? 0;
  const partialOrErrorCount =
    (snapshot.coverage?.partialFiles ?? 0) + (snapshot.coverage?.errorFiles ?? 0);

  function openFileInGraph(filePath) {
    const base = buildPath('graph', { repositoryId: repo?.id, snapshotId: snapshot.id });
    onNavigate(`${base}?focus=${encodeURIComponent(filePath)}`);
  }

  return (
    <div className="page-container">
      <PageHeader
        title="Analysis Diagnostics"
        subtitle={`Static parsing coverage and limitations for snapshot #${snapshot.contentHash.slice(0, 8)}`}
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
          <div className="metric-label">Eligible Files</div>
          <div className="metric-value">{snapshot.fileCount}</div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Parsed Cleanly</div>
          <div className="metric-value">{parsedCount}</div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Partial / Failed</div>
          <div className="metric-value" style={{ color: 'var(--warn-color)' }}>
            {partialOrErrorCount}
          </div>
        </div>
        <div className="metric-box">
          <div className="metric-label">Recorded Issues</div>
          <div className="metric-value">{issues.length}</div>
        </div>
      </div>

      <div className="banner">
        <strong>Coverage note:</strong> Parsing counts describe supported static syntax extraction,
        not certainty about runtime dependencies. External package imports (e.g. npm packages) are
        classified separately from unresolved local imports.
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
              {CATEGORY_INFO[c]?.label || c}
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
                  <th>Category &amp; Explanation</th>
                  <th>File</th>
                  <th>Details</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((issue) => {
                  const info = CATEGORY_INFO[issue.code];
                  return (
                    <tr key={issue.id}>
                      <td>
                        <StatusBadge status={issue.severity} />
                      </td>
                      <td>
                        <div>{info?.label || issue.code}</div>
                        <div className="mono" style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                          {issue.code}
                        </div>
                        {info?.explanation && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                            {info.explanation}
                          </div>
                        )}
                      </td>
                      <td className="mono">{issue.filePath || '-'}</td>
                      <td>{issue.message}</td>
                      <td>
                        {issue.filePath ? (
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => openFileInGraph(issue.filePath)}
                          >
                            Open in Graph
                          </button>
                        ) : (
                          '-'
                        )}
                      </td>
                    </tr>
                  );
                })}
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
