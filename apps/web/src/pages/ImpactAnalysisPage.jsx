import { useMemo, useState } from 'react';
import { ADVISORY_DISCLAIMER } from '@patchwork/contracts/constants';
import { buildPath } from '../app/router.jsx';
import { computeImpact, exportTestPlan } from '../api.js';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PageHeader,
  StatusBadge
} from '../components/common/CommonUi.jsx';

export function ImpactAnalysisPage({
  repo,
  snapshot,
  snapshotLoading,
  snapshotError,
  files,
  filesLoading,
  filesError,
  filesNextCursor,
  filesFilter,
  onFilesFilterChange,
  onLoadMoreFiles,
  onRetryFiles,
  onNavigate,
  onNotify
}) {
  const fileQuery = filesFilter?.q ?? '';
  const testsOnly = filesFilter?.testsOnly ?? false;
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [manualPath, setManualPath] = useState('');

  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');
  const [impactResult, setImpactResult] = useState(null);
  const [staleNotice, setStaleNotice] = useState(false);
  const [activeTestPath, setActiveTestPath] = useState(null);

  const [exportFormat, setExportFormat] = useState('text');
  const [exportPreview, setExportPreview] = useState('');

  function invalidateResult() {
    if (impactResult) {
      setImpactResult(null);
      setActiveTestPath(null);
      setExportPreview('');
      setStaleNotice(true);
    }
  }

  const visibleFiles = useMemo(
    () =>
      files.filter((f) => {
        if (testsOnly && !f.isTest) return false;
        if (fileQuery && !f.path.toLowerCase().includes(fileQuery.toLowerCase())) return false;
        return true;
      }),
    [files, testsOnly, fileQuery]
  );

  const affectedSourceFiles = useMemo(() => {
    if (!impactResult) return [];
    const changed = new Set(impactResult.changedFiles);
    const tests = new Set(impactResult.recommendations.map((r) => r.testPath));
    const affected = new Set();
    for (const rec of impactResult.recommendations) {
      for (const reason of rec.reasons) {
        for (const p of reason.path) {
          if (!changed.has(p) && !tests.has(p)) affected.add(p);
        }
      }
    }
    return Array.from(affected).sort();
  }, [impactResult]);

  const activeRec = useMemo(() => {
    if (!impactResult || !activeTestPath) return null;
    return impactResult.recommendations.find((r) => r.testPath === activeTestPath) || null;
  }, [impactResult, activeTestPath]);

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
          description="Select a repository snapshot before running impact analysis."
          action={
            <button type="button" onClick={() => onNavigate(buildPath('repositories'))}>
              Browse Repositories
            </button>
          }
        />
      </div>
    );
  }

  function togglePath(relPath) {
    invalidateResult();
    setSelectedFiles((prev) =>
      prev.includes(relPath) ? prev.filter((p) => p !== relPath) : [...prev, relPath]
    );
  }

  function handleAddManualPath(e) {
    e.preventDefault();
    const trimmed = manualPath.trim();
    if (!trimmed) return;
    invalidateResult();
    if (!selectedFiles.includes(trimmed)) {
      setSelectedFiles((prev) => [...prev, trimmed]);
    }
    setManualPath('');
  }

  function handleUseSampleChange() {
    const sample =
      files.find((f) => f.path === 'src/math.js')?.path ||
      files.find((f) => !f.isTest)?.path;
    if (!sample) return;
    invalidateResult();
    setSelectedFiles([sample]);
  }

  async function handleRunImpact() {
    if (selectedFiles.length === 0) return;
    setRunning(true);
    setError('');
    setStaleNotice(false);
    setExportPreview('');
    try {
      const res = await computeImpact(snapshot.id, selectedFiles);
      setImpactResult(res);
      setActiveTestPath(res.recommendations[0]?.testPath || null);
      onNotify?.(`Impact analysis finished: ${res.recommendations.length} candidate test(s)`);
    } catch (err) {
      setError(err.message);
    } finally {
      setRunning(false);
    }
  }

  async function handleExport(download = false) {
    if (selectedFiles.length === 0) return;
    setError('');
    try {
      const body = await exportTestPlan(snapshot.id, selectedFiles, exportFormat);
      setExportPreview(body);
      if (download) {
        const blob = new Blob([body], {
          type: exportFormat === 'json' ? 'application/json' : 'text/plain'
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `codescope-test-plan.${exportFormat === 'json' ? 'json' : 'txt'}`;
        a.click();
        URL.revokeObjectURL(url);
      }
      onNotify?.(`Prepared ${exportFormat.toUpperCase()} advisory test plan`);
    } catch (err) {
      setError(err.message);
    }
  }

  function openInGraph(testPath = '') {
    const base = buildPath('graph', { repositoryId: repo?.id, snapshotId: snapshot.id });
    const params = new URLSearchParams();
    if (impactResult?.changedFiles?.length) {
      params.set('changed', impactResult.changedFiles.join(','));
    }
    if (testPath) params.set('test', testPath);
    onNavigate(`${base}?${params.toString()}`);
  }

  return (
    <div className="page-container">
      <PageHeader
        title="Impact Analysis"
        subtitle={`Select modified files in snapshot #${snapshot.contentHash.slice(0, 8)} to find candidate tests and inspect evidence paths.`}
        actions={
          <button type="button" className="secondary" onClick={() => openInGraph('')}>
            Open Graph Explorer
          </button>
        }
      />

      {error && <ErrorState message={error} />}

      <div className="grid-12">
        {/* Step A & B: Choose changed files & run */}
        <section className="panel col-6 stack" aria-label="Choose changed files">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h2 style={{ margin: 0, fontSize: '1rem' }}>Step 1 — Select Files</h2>
            {files.length > 0 && (
              <button type="button" className="secondary" onClick={handleUseSampleChange}>
                Use sample change
              </button>
            )}
          </div>

          <div className="row">
            <input
              type="search"
              aria-label="Filter snapshot files"
              placeholder="Search snapshot files..."
              value={fileQuery}
              onChange={(e) => onFilesFilterChange?.({ q: e.target.value, testsOnly })}
              style={{ flex: 1 }}
            />
            <label className="row" style={{ fontSize: '0.84rem' }}>
              <input
                type="checkbox"
                checked={testsOnly}
                onChange={(e) => onFilesFilterChange?.({ q: fileQuery, testsOnly: e.target.checked })}
              />
              Tests only
            </label>
          </div>

          {filesError && <ErrorState message={filesError} onRetry={onRetryFiles} />}

          <div
            className="nested-card stack"
            style={{ maxHeight: 240, overflowY: 'auto', gap: '0.35rem' }}
            role="group"
            aria-label="Snapshot file list"
          >
            {filesLoading && visibleFiles.length === 0 ? (
              <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>Loading files...</span>
            ) : (
              visibleFiles.map((f) => (
                <label key={f.id} className="row" style={{ fontSize: '0.84rem' }}>
                  <input
                    type="checkbox"
                    checked={selectedFiles.includes(f.path)}
                    onChange={() => togglePath(f.path)}
                  />
                  <span className="mono">{f.path}</span>
                  <span className={`badge ${f.isTest ? 'badge-test' : 'badge-source'}`}>
                    {f.isTest ? 'test' : 'source'}
                  </span>
                </label>
              ))
            )}
          </div>

          {filesNextCursor && (
            <button type="button" className="secondary" disabled={filesLoading} onClick={onLoadMoreFiles}>
              {filesLoading ? 'Loading...' : 'Load more files'}
            </button>
          )}

          <form onSubmit={handleAddManualPath} className="row">
            <input
              type="text"
              aria-label="Manual changed file path"
              placeholder="Or enter relative path (e.g. src/math.js)"
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              style={{ flex: 1 }}
            />
            <button type="submit" className="secondary">
              Add Path
            </button>
          </form>

          {selectedFiles.length > 0 && (
            <div className="row" aria-label="Selected changed files">
              {selectedFiles.map((p) => (
                <button
                  key={p}
                  type="button"
                  className="secondary mono"
                  onClick={() => togglePath(p)}
                  title="Remove from changed set"
                >
                  {p} ×
                </button>
              ))}
            </div>
          )}

          <div className="row" style={{ justifyContent: 'space-between', marginTop: '0.25rem' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              Traverses static reverse imports; does not execute tests.
            </span>
            <button
              type="button"
              disabled={running || selectedFiles.length === 0}
              onClick={handleRunImpact}
            >
              {running ? 'Analyzing...' : `Analyze impact (${selectedFiles.length})`}
            </button>
          </div>
        </section>

        {/* Step C & D: Results & Recommendation Evidence */}
        <section className="panel col-6 stack" aria-label="Impact results">
          <h2 style={{ margin: 0, fontSize: '1rem' }}>Step 2 &amp; 3 — Analyze &amp; Review Evidence</h2>

          {staleNotice && !impactResult && (
            <div className="banner banner-warn" role="status">
              Selected files changed. Run <strong>Analyze impact</strong> again before exporting.
            </div>
          )}

          {!impactResult ? (
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
              Select one or more changed files and click <strong>Analyze impact</strong> to view
              potentially affected modules, candidate tests, and import evidence chains.
            </p>
          ) : (
            <div className="stack">
              {impactResult.warnings.map((w, idx) => (
                <div key={idx} className="banner banner-warn">
                  {w}
                </div>
              ))}

              <div className="metrics-row">
                <div className="metric-box">
                  <div className="metric-label">Changed Files</div>
                  <div className="metric-value">{impactResult.changedFiles.length}</div>
                </div>
                <div className="metric-box">
                  <div className="metric-label">Affected Source</div>
                  <div className="metric-value">{affectedSourceFiles.length}</div>
                </div>
                <div className="metric-box">
                  <div className="metric-label">Candidate Tests</div>
                  <div className="metric-value">{impactResult.recommendations.length}</div>
                </div>
              </div>

              {affectedSourceFiles.length > 0 && (
                <div className="nested-card">
                  <strong style={{ fontSize: '0.84rem' }}>Potentially Affected Source Files:</strong>
                  <div className="mono" style={{ marginTop: '0.25rem', color: 'var(--affected-color)' }}>
                    {affectedSourceFiles.join(', ')}
                  </div>
                </div>
              )}

              {impactResult.recommendations.length === 0 ? (
                <div className="banner">
                  No candidate tests reached via static imports. Static analysis may be incomplete;
                  do not assume unselected tests are safe to skip.
                </div>
              ) : (
                <div className="stack">
                  <div className="row">
                    {impactResult.recommendations.map((rec) => (
                      <button
                        key={rec.testPath}
                        type="button"
                        className={activeTestPath === rec.testPath ? 'pill-active' : 'secondary'}
                        onClick={() => setActiveTestPath(rec.testPath)}
                      >
                        <span className="mono">{rec.testPath}</span>
                        <StatusBadge status={rec.uncertainty} />
                      </button>
                    ))}
                  </div>

                  {activeRec && (
                    <section className="nested-card stack" aria-label="Recommendation evidence">
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <strong className="mono">{activeRec.testPath}</strong>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => openInGraph(activeRec.testPath)}
                        >
                          Open in Graph Explorer
                        </button>
                      </div>
                      {activeRec.reasons.map((r, idx) => (
                        <div key={idx} className="stack" style={{ fontSize: '0.82rem', gap: '0.25rem' }}>
                          <div className="mono">{r.path.join(' -> ')}</div>
                          {Array.isArray(r.steps) && r.steps.length > 0 ? (
                            <ul className="compact-list mono" style={{ color: 'var(--text-secondary)', fontSize: '0.77rem' }}>
                              {r.steps.map((s, sIdx) => (
                                <li key={sIdx}>
                                  {s.sourcePath} -&gt; {s.targetPath} ({s.kind})
                                  {s.evidenceLine ? ` @ line ${s.evidenceLine}:${s.evidenceColumn || 1}` : ''}
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div style={{ color: 'var(--text-muted)' }}>
                              Edges: {r.edgeKinds.join(' -> ')}
                            </div>
                          )}
                        </div>
                      ))}
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {ADVISORY_DISCLAIMER}
                      </div>
                    </section>
                  )}
                </div>
              )}

              <div className="row" style={{ marginTop: '0.25rem' }}>
                <select
                  aria-label="Export format"
                  value={exportFormat}
                  onChange={(e) => setExportFormat(e.target.value)}
                >
                  <option value="text">Plain Text (.txt)</option>
                  <option value="json">JSON (.json)</option>
                </select>
                <button type="button" className="secondary" onClick={() => handleExport(false)}>
                  Preview Export
                </button>
                <button type="button" onClick={() => handleExport(true)}>
                  Download Plan
                </button>
              </div>

              {exportPreview && (
                <pre className="code-block" aria-label="Export preview" style={{ maxHeight: 200 }}>
                  {exportPreview}
                </pre>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
