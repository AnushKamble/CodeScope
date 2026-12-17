import { useEffect, useState } from 'react';
import { ADVISORY_DISCLAIMER } from '@patchwork/contracts/constants';
import { GraphExplorer } from './components/GraphExplorer.jsx';
import {
  computeImpact,
  exportTestPlan,
  getSnapshot,
  getSnapshotFiles,
  getSnapshotGraph,
  getSnapshotIssues,
  listRepositories,
  listRepositorySnapshots
} from './api.js';

export function App() {
  const [repos, setRepos] = useState([]);
  const [selectedRepoId, setSelectedRepoId] = useState('');
  const [snapshots, setSnapshots] = useState([]);
  const [snapshotIdInput, setSnapshotIdInput] = useState('');
  const [activeSnapshot, setActiveSnapshot] = useState(null);
  const [files, setFiles] = useState([]);
  const [issues, setIssues] = useState([]);
  const [fileFilter, setFileFilter] = useState('');
  const [testsOnly, setTestsOnly] = useState(false);

  const [selectedChanged, setSelectedChanged] = useState([]);
  const [manualPath, setManualPath] = useState('');
  const [impactResult, setImpactResult] = useState(null);
  const [graphData, setGraphData] = useState(null);
  const [graphDepth, setGraphDepth] = useState(2);

  const [exportFormat, setExportFormat] = useState('text');
  const [exportPreview, setExportPreview] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  async function refreshRepositories() {
    setErrorMsg('');
    try {
      const data = await listRepositories();
      setRepos(data.items || []);
      if (data.items?.length > 0 && !selectedRepoId) {
        setSelectedRepoId(data.items[0].id);
      }
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  useEffect(() => {
    refreshRepositories();
  }, []);

  useEffect(() => {
    if (!selectedRepoId) {
      setSnapshots([]);
      return;
    }
    listRepositorySnapshots(selectedRepoId)
      .then((data) => {
        const items = data.items || [];
        setSnapshots(items);
        if (items.length > 0 && !activeSnapshot) {
          loadSnapshot(items[0].id);
        }
      })
      .catch((err) => setErrorMsg(err.message));
  }, [selectedRepoId]);

  async function loadSnapshot(id) {
    if (!id) return;
    setLoading(true);
    setErrorMsg('');
    setStatusMsg('Loading snapshot...');
    try {
      const [snap, filesRes, issuesRes, graphRes] = await Promise.all([
        getSnapshot(id),
        getSnapshotFiles(id, { limit: 200 }),
        getSnapshotIssues(id, { limit: 100 }),
        getSnapshotGraph(id, { depth: graphDepth })
      ]);
      setActiveSnapshot(snap);
      setSnapshotIdInput(snap.id);
      setFiles(filesRes.items || []);
      setIssues(issuesRes.items || []);
      setGraphData(graphRes);
      setSelectedChanged([]);
      setImpactResult(null);
      setExportPreview('');
      setStatusMsg(`Loaded snapshot ${snap.id.slice(0, 8)} (${snap.state}).`);
    } catch (err) {
      setErrorMsg(err.message);
      setStatusMsg('');
    } finally {
      setLoading(false);
    }
  }

  function toggleChangedFile(relPath) {
    setSelectedChanged((prev) =>
      prev.includes(relPath) ? prev.filter((p) => p !== relPath) : [...prev, relPath]
    );
  }

  function addManualChangedPath(e) {
    e.preventDefault();
    const trimmed = manualPath.trim();
    if (!trimmed) return;
    if (!selectedChanged.includes(trimmed)) {
      setSelectedChanged((prev) => [...prev, trimmed]);
    }
    setManualPath('');
  }

  async function handleAnalyzeImpact() {
    if (!activeSnapshot || selectedChanged.length === 0) return;
    setLoading(true);
    setErrorMsg('');
    setStatusMsg('Computing reverse import impact...');
    try {
      const result = await computeImpact(activeSnapshot.id, selectedChanged);
      setImpactResult(result);
      setExportPreview('');
      setStatusMsg(`Found ${result.recommendations.length} candidate test(s).`);
    } catch (err) {
      setErrorMsg(err.message);
      setStatusMsg('');
    } finally {
      setLoading(false);
    }
  }

  async function handleExport(download = false) {
    if (!activeSnapshot || selectedChanged.length === 0) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const body = await exportTestPlan(activeSnapshot.id, selectedChanged, exportFormat);
      setExportPreview(body);
      setStatusMsg(`Prepared ${exportFormat.toUpperCase()} test plan export.`);

      if (download) {
        const blob = new Blob([body], {
          type: exportFormat === 'json' ? 'application/json' : 'text/plain'
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `patchwork-test-plan.${exportFormat === 'json' ? 'json' : 'txt'}`;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err) {
      setErrorMsg(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleGraphReload(nextDepth) {
    if (!activeSnapshot) return;
    setGraphDepth(nextDepth);
    try {
      const graphRes = await getSnapshotGraph(activeSnapshot.id, {
        path: selectedChanged[0] || '',
        depth: nextDepth
      });
      setGraphData(graphRes);
    } catch (err) {
      setErrorMsg(err.message);
    }
  }

  const visibleFiles = files.filter((f) => {
    if (testsOnly && !f.isTest) return false;
    if (fileFilter && !f.path.toLowerCase().includes(fileFilter.toLowerCase())) return false;
    return true;
  });

  return (
    <div className="app-shell">
      <aside className="rail" aria-label="Repositories and snapshots">
        <div>
          <h1 style={{ margin: 0, fontSize: '1.25rem', letterSpacing: '-0.02em' }}>CodeScope</h1>
          <p style={{ margin: '0.2rem 0 0', fontSize: '0.82rem', color: 'var(--muted)' }}>
            Dependency &amp; test impact explorer
          </p>
        </div>

        <div>
          <label htmlFor="repo-select" style={{ fontSize: '0.78rem', fontWeight: 600 }}>
            Repository
          </label>
          <div className="row" style={{ marginTop: '0.25rem' }}>
            <select
              id="repo-select"
              value={selectedRepoId}
              onChange={(e) => setSelectedRepoId(e.target.value)}
              style={{ flex: 1 }}
            >
              <option value="">Select repository...</option>
              {repos.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
            <button type="button" className="secondary" onClick={refreshRepositories}>
              Refresh
            </button>
          </div>
        </div>

        {snapshots.length > 0 && (
          <div>
            <label htmlFor="snapshot-select" style={{ fontSize: '0.78rem', fontWeight: 600 }}>
              Snapshots
            </label>
            <select
              id="snapshot-select"
              value={activeSnapshot?.id || ''}
              onChange={(e) => loadSnapshot(e.target.value)}
              style={{ width: '100%', marginTop: '0.25rem' }}
            >
              {snapshots.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.contentHash.slice(0, 8)} ({s.state})
                </option>
              ))}
            </select>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadSnapshot(snapshotIdInput.trim());
          }}
        >
          <label htmlFor="snapshot-id-input" style={{ fontSize: '0.78rem', fontWeight: 600 }}>
            Load Snapshot ID
          </label>
          <div className="row" style={{ marginTop: '0.25rem' }}>
            <input
              id="snapshot-id-input"
              type="text"
              value={snapshotIdInput}
              onChange={(e) => setSnapshotIdInput(e.target.value)}
              placeholder="UUID..."
              style={{ flex: 1, minWidth: 0 }}
            />
            <button type="submit" disabled={loading || !snapshotIdInput.trim()}>
              Load
            </button>
          </div>
        </form>

        <div className="banner" style={{ fontSize: '0.78rem' }}>
          <strong>Local CLI Import</strong>
          <p style={{ margin: '0.35rem 0', color: 'var(--muted)' }}>
            Reads JS/TS files locally without executing repository code:
          </p>
          <code className="mono">pnpm --filter @patchwork/import-cli start -- --path ./repo</code>
        </div>

        <div role="note" className="banner" style={{ fontSize: '0.76rem', color: 'var(--muted)' }}>
          {ADVISORY_DISCLAIMER}
        </div>
      </aside>

      <main className="workspace">
        <header className="top-bar">
          <div className="row" style={{ justifyContent: 'space-between', width: '100%' }}>
            <div className="row">
              <strong style={{ fontSize: '0.95rem' }}>
                {repos.find((r) => r.id === selectedRepoId)?.name || 'Workspace'}
              </strong>
              {activeSnapshot && (
                <>
                  <span className="mono" style={{ color: 'var(--muted)' }}>
                    #{activeSnapshot.contentHash.slice(0, 10)}
                  </span>
                  <span className={`badge badge-${activeSnapshot.state}`}>{activeSnapshot.state}</span>
                </>
              )}
            </div>
            <div aria-live="polite" style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>
              {statusMsg}
            </div>
          </div>
        </header>

        {errorMsg && (
          <div role="alert" className="banner banner-err">
            {errorMsg}
          </div>
        )}

        {!activeSnapshot ? (
          <section className="panel" aria-label="Empty workspace">
            <h2 style={{ marginTop: 0 }}>No Snapshot Loaded</h2>
            <p>
              Import a local TypeScript/JavaScript repository using the CLI, or select an existing
              repository snapshot from the left panel.
            </p>
            <p style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
              CodeScope parses static imports and test conventions without executing code or accessing
              the network.
            </p>
          </section>
        ) : (
          <>
            {/* 1. VISUALIZATION GRAPH CENTERPIECE FIRST */}
            <GraphExplorer
              graphData={graphData}
              impactResult={impactResult}
              loading={loading}
              errorMsg={errorMsg}
              snapshotState={activeSnapshot.state}
            />

            {/* 2. IMPACT EXPLORER + SNAPSHOT OVERVIEW & EXPORT GRID */}
            <div className="workspace-grid">
              <section className="panel" aria-label="Impact explorer">
                <h2 style={{ marginTop: 0, fontSize: '1.05rem' }}>Impact Explorer</h2>

                <div className="row">
                  <input
                    type="text"
                    aria-label="Filter snapshot files"
                    placeholder="Filter files..."
                    value={fileFilter}
                    onChange={(e) => setFileFilter(e.target.value)}
                    style={{ flex: 1, minWidth: 140 }}
                  />
                  <label className="row" style={{ fontSize: '0.84rem' }}>
                    <input
                      type="checkbox"
                      checked={testsOnly}
                      onChange={(e) => setTestsOnly(e.target.checked)}
                    />
                    Tests only
                  </label>
                </div>

                <div className="file-list" role="group" aria-label="Select changed files">
                  {visibleFiles.map((f) => (
                    <label key={f.id} className="file-item">
                      <input
                        type="checkbox"
                        checked={selectedChanged.includes(f.path)}
                        onChange={() => toggleChangedFile(f.path)}
                      />
                      <span className="mono">{f.path}</span>
                      {f.isTest && <span className="badge">test</span>}
                    </label>
                  ))}
                </div>

                <form onSubmit={addManualChangedPath} className="row" style={{ marginTop: '0.75rem' }}>
                  <input
                    type="text"
                    aria-label="Changed file path"
                    placeholder="Or enter relative path (e.g. src/checkout.ts)"
                    value={manualPath}
                    onChange={(e) => setManualPath(e.target.value)}
                    style={{ flex: 1, minWidth: 180 }}
                  />
                  <button type="submit" className="secondary">
                    Add Path
                  </button>
                  <button
                    type="button"
                    disabled={loading || selectedChanged.length === 0}
                    onClick={handleAnalyzeImpact}
                  >
                    Analyze Impact ({selectedChanged.length})
                  </button>
                </form>

                {impactResult && (
                  <div style={{ marginTop: '1rem' }}>
                    <h3 style={{ margin: '0 0 0.5rem', fontSize: '0.95rem' }}>
                      Candidate Tests ({impactResult.recommendations.length})
                    </h3>

                    {impactResult.warnings.map((w, idx) => (
                      <div key={idx} className="banner banner-warn" style={{ marginBottom: '0.5rem' }}>
                        {w}
                      </div>
                    ))}

                    {impactResult.recommendations.length === 0 ? (
                      <p className="banner">
                        No impacted tests found via static imports. Static analysis may be incomplete;
                        do not assume other tests can be skipped.
                      </p>
                    ) : (
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Test Path</th>
                              <th>Uncertainty</th>
                              <th>Evidence Paths</th>
                            </tr>
                          </thead>
                          <tbody>
                            {impactResult.recommendations.map((rec) => (
                              <tr key={rec.testPath}>
                                <td className="mono">{rec.testPath}</td>
                                <td className="mono">{rec.uncertainty}</td>
                                <td>
                                  {rec.reasons.map((r, idx) => (
                                    <div key={idx} className="mono">
                                      {r.path.join(' <- ')} ({r.edgeKinds.join(', ')})
                                    </div>
                                  ))}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </section>

              <div className="stack-col">
                <section className="panel" aria-label="Snapshot overview">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Snapshot Overview</h2>
                    <span className={`badge badge-${activeSnapshot.state}`}>{activeSnapshot.state}</span>
                  </div>

                  {activeSnapshot.state === 'partial' && (
                    <div role="alert" className="banner banner-warn" style={{ marginTop: '0.75rem' }}>
                      Partial indexing: some files had syntax errors, unresolved local imports, or
                      dynamic constructs.
                    </div>
                  )}

                  <div className="stats-grid">
                    <div className="stat-card">
                      <div className="stat-label">Content Hash</div>
                      <div className="stat-value mono">{activeSnapshot.contentHash.slice(0, 12)}</div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-label">Parser Version</div>
                      <div className="stat-value mono">{activeSnapshot.parserVersion}</div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-label">Files / Tests</div>
                      <div className="stat-value">
                        {activeSnapshot.fileCount} / {activeSnapshot.coverage?.testFiles ?? 0}
                      </div>
                    </div>
                    <div className="stat-card">
                      <div className="stat-label">Issues</div>
                      <div className="stat-value">
                        {(activeSnapshot.issueCounts?.error ?? 0) +
                          (activeSnapshot.issueCounts?.warning ?? 0)}
                      </div>
                    </div>
                  </div>

                  {issues.length > 0 && (
                    <div style={{ marginTop: '0.85rem' }}>
                      <h3 style={{ margin: '0 0 0.45rem', fontSize: '0.92rem' }}>
                        Parser &amp; Coverage Issues
                      </h3>
                      <div className="table-wrap">
                        <table>
                          <thead>
                            <tr>
                              <th>Severity</th>
                              <th>Code</th>
                              <th>File</th>
                              <th>Message</th>
                            </tr>
                          </thead>
                          <tbody>
                            {issues.map((issue) => (
                              <tr key={issue.id}>
                                <td>{issue.severity}</td>
                                <td className="mono">{issue.code}</td>
                                <td className="mono">{issue.filePath || '-'}</td>
                                <td>{issue.message}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </section>

                <section className="panel" aria-label="Export review">
                  <h2 style={{ marginTop: 0, fontSize: '1.05rem' }}>Export Advisory Test Plan</h2>
                  <div className="row">
                    <select
                      aria-label="Export format"
                      value={exportFormat}
                      onChange={(e) => setExportFormat(e.target.value)}
                    >
                      <option value="text">Plain Text (.txt)</option>
                      <option value="json">JSON (.json)</option>
                    </select>
                    <button
                      type="button"
                      className="secondary"
                      disabled={loading || selectedChanged.length === 0}
                      onClick={() => handleExport(false)}
                    >
                      Preview Export
                    </button>
                    <button
                      type="button"
                      disabled={loading || selectedChanged.length === 0}
                      onClick={() => handleExport(true)}
                    >
                      Download Test Plan
                    </button>
                  </div>
                  {exportPreview && (
                    <pre className="export-preview" aria-label="Export preview">
                      {exportPreview}
                    </pre>
                  )}
                </section>
              </div>
            </div>

            {/* 3. ACCESSIBLE DEPENDENCY TABLE */}
            <section className="panel" aria-label="Bounded dependency graph">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <h2 style={{ margin: 0, fontSize: '1.05rem' }}>Dependency Edges (Accessible Table)</h2>
                <label className="row" style={{ fontSize: '0.84rem' }}>
                  Depth:
                  <select
                    aria-label="Graph depth"
                    value={graphDepth}
                    onChange={(e) => handleGraphReload(Number(e.target.value))}
                  >
                    {[1, 2, 3, 4, 5].map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {graphData && (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Source</th>
                        <th>Kind</th>
                        <th>Target / Specifier</th>
                        <th>Confidence</th>
                      </tr>
                    </thead>
                    <tbody>
                      {graphData.edges.map((edge, idx) => (
                        <tr key={idx}>
                          <td className="mono">{edge.sourcePath}</td>
                          <td className="mono">{edge.kind}</td>
                          <td className="mono">{edge.targetPath || edge.unresolvedSpecifier}</td>
                          <td className="mono">{edge.confidence}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
