import { useEffect, useMemo, useState } from 'react';
import { ADVISORY_DISCLAIMER } from '@patchwork/contracts/constants';
import { computeImpact, getSnapshotGraph } from '../api.js';
import { architecturePositions } from '../graph/layout.js';
import { buildPath } from '../app/router.jsx';
import {
  CopyButton,
  EmptyState,
  ErrorState,
  StatusBadge
} from '../components/common/CommonUi.jsx';

const NEW_REPO_CLI = 'pnpm --filter @patchwork/import-cli start -- --path ./your-repo --name your-repo';

function SnapshotMap({ nodes, edges, loading }) {
  const map = useMemo(() => {
    const byPath = new Map(nodes.map((n) => [n.path, n]));
    const links = edges.filter((e) => byPath.has(e.sourcePath) && byPath.has(e.targetPath));
    const incoming = new Set(links.map((e) => e.targetPath));
    const first = links.find((e) => !incoming.has(e.sourcePath))?.sourcePath || links[0]?.sourcePath || nodes[0]?.path;
    if (!first) return { points: [], links: [] };
    const paths = [first];
    for (let i = 0; i < paths.length && paths.length < 7; i += 1) {
      for (const e of links) {
        const other = e.sourcePath === paths[i] ? e.targetPath : e.targetPath === paths[i] ? e.sourcePath : null;
        if (other && !paths.includes(other) && paths.length < 7) paths.push(other);
      }
    }
    const selected = paths.map((path) => ({ ...byPath.get(path), id: path }));
    const selectedLinks = links.filter((e) => paths.includes(e.sourcePath) && paths.includes(e.targetPath));
    const positions = architecturePositions(selected, selectedLinks.map((e) => ({ source: e.sourcePath, target: e.targetPath })));
    const xs = [...positions.values()].map((p) => p.x);
    const ys = [...positions.values()].map((p) => p.y);
    const minX = Math.min(...xs), maxX = Math.max(...xs);
    const minY = Math.min(...ys), maxY = Math.max(...ys);
    const points = selected.map((n) => {
      const pos = positions.get(n.id);
      return { ...n, x: 55 + (maxX === minX ? 0.5 : (pos.x - minX) / (maxX - minX)) * 385,
        y: 38 + (maxY === minY ? 0.5 : (pos.y - minY) / (maxY - minY)) * 180 };
    });
    return { points, links: selectedLinks };
  }, [nodes, edges]);
  const lookup = new Map(map.points.map((p) => [p.path, p]));
  if (!map.points.length) return <div className="scope-map-empty">{loading ? 'Loading snapshot map…' : 'Import a snapshot to view its dependency map.'}</div>;
  return (
    <svg className="scope-map-svg" viewBox="0 0 500 270" role="img" aria-label="Dependency map of the selected snapshot">
      {map.links.map((e, i) => {
        const a = lookup.get(e.sourcePath), b = lookup.get(e.targetPath);
        const mid = (a.x + b.x) / 2;
        return <path key={i} d={`M ${a.x} ${a.y} C ${mid} ${a.y}, ${mid} ${b.y}, ${b.x} ${b.y}`}
          className={e.kind === 'test_imports' ? 'scope-map-test-edge' : 'scope-map-edge'} />;
      })}
      {map.points.map((p) => (
        <g key={p.path} transform={`translate(${p.x} ${p.y})`}>
          <rect x="-15" y="-15" width="30" height="30" className={p.isTest ? 'scope-map-test' : 'scope-map-node'} />
          <path d="M-5 -6 H2 L6 -2 V6 H-5 Z M2 -6 V-2 H6" className="scope-map-file" />
          <text y="30" textAnchor="middle">{p.fileName || p.path.split('/').pop()}</text>
        </g>
      ))}
    </svg>
  );
}

export function WorkspacePage({
  repos,
  latestByRepo,
  error,
  onRetry,
  onOpenRepo,
  onNavigate,
  onNotify
}) {
  const sampleRepo = useMemo(
    () => repos.find((r) => r.name === 'sample-repo') || repos[0] || null,
    [repos]
  );
  const sampleSnapshot = sampleRepo ? latestByRepo.get(sampleRepo.id) || null : null;

  const [sampleGraph, setSampleGraph] = useState({ data: null, loading: false, error: '' });
  const [selectedFile, setSelectedFile] = useState('');
  const [impactState, setImpactState] = useState({ data: null, loading: false, error: '' });
  const [showHowItWorks, setShowHowItWorks] = useState(false);

  useEffect(() => {
    if (!sampleSnapshot?.id) {
      setSampleGraph({ data: null, loading: false, error: '' });
      return undefined;
    }
    const controller = new AbortController();
    setSampleGraph({ data: null, loading: true, error: '' });
    getSnapshotGraph(sampleSnapshot.id, { depth: 2, maxNodes: 50, signal: controller.signal })
      .then((res) => {
        setSampleGraph({ data: res, loading: false, error: '' });
        const defaultFile =
          res.nodes?.find((n) => n.path === 'src/math.js')?.path ||
          res.nodes?.find((n) => !n.isTest)?.path ||
          res.nodes?.[0]?.path ||
          '';
        setSelectedFile(defaultFile);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') {
          setSampleGraph({ data: null, loading: false, error: err.message });
        }
      });
    return () => controller.abort();
  }, [sampleSnapshot?.id]);

  async function handleQuickImpact() {
    if (!sampleSnapshot?.id || !selectedFile) return;
    setImpactState({ data: null, loading: true, error: '' });
    try {
      const res = await computeImpact(sampleSnapshot.id, [selectedFile]);
      setImpactState({ data: res, loading: false, error: '' });
    } catch (err) {
      setImpactState({ data: null, loading: false, error: err.message });
    }
  }

  const sampleNodes = sampleGraph.data?.nodes || [];
  const sampleEdges = (sampleGraph.data?.edges || []).filter((e) => e.targetPath);

  return (
    <div className="page-container">
      <section className="scope-hero">
        <div className="scope-hero-bar">
          <span><i className="scope-pixel-mark" aria-hidden="true" /> CODESCOPE / WORKSPACE</span>
          <span>JS + TS ANALYSIS</span>
        </div>
        <div className="scope-hero-copy">
          <div className="scope-eyebrow"><span className="scope-pulse" /> DEPENDENCY INTELLIGENCE</div>
          <h1>Trace the change.<br /><span>Map the impact.</span></h1>
          <p>Explore your repository’s dependency map, trace affected modules, and choose candidate tests with evidence.</p>
          <div className="scope-hero-actions">
            {sampleRepo && sampleSnapshot && (
              <button type="button" className="scope-primary" onClick={() => onNavigate(buildPath('graph', {
                repositoryId: sampleRepo.id, snapshotId: sampleSnapshot.id
              }))}>Explore dependency map <span aria-hidden="true">↗</span></button>
            )}
            <button type="button" className="secondary" onClick={() => onNavigate(buildPath('import'))}>
              Import repository
            </button>
          </div>
        </div>
        <div className="scope-hero-map">
          <div className="scope-map-heading"><span>FIG. 01 / DEPENDENCY MAP</span><span>{sampleSnapshot ? 'Snapshot preview' : 'No snapshot'}</span></div>
          <SnapshotMap nodes={sampleNodes} edges={sampleEdges} loading={sampleGraph.loading} />
          {sampleSnapshot && <div className="scope-map-footer">
            <span>{sampleRepo.name}</span><span>{sampleSnapshot.fileCount} files · {sampleEdges.length} resolved edges in view</span>
          </div>}
        </div>
      </section>
      {error && <ErrorState message={error} onRetry={onRetry} />}
      {sampleRepo && sampleSnapshot ? (
        <section className="scope-check panel" aria-label="Quick impact check">
          <div><div className="scope-eyebrow">QUICK CHECK</div><h2>Trace a changed file</h2>
            <p>Select a file to find candidate tests through static imports.</p></div>
          <div className="scope-check-controls">
            <label htmlFor="workspace-sample-file">Changed file</label>
            <select id="workspace-sample-file" value={selectedFile} onChange={(e) => {
              setSelectedFile(e.target.value); setImpactState({ data: null, loading: false, error: '' });
            }}>{sampleNodes.map((n) => <option key={n.id} value={n.path}>{n.path}</option>)}</select>
            <button type="button" disabled={!selectedFile || impactState.loading} onClick={handleQuickImpact}>
              {impactState.loading ? 'Analyzing…' : 'Analyze impact'}
            </button>
          </div>
          {sampleSnapshot.state === 'partial' && <div className="banner banner-warn">Static coverage is partial. Review diagnostics before interpreting results.</div>}
          {sampleGraph.error && <ErrorState message={sampleGraph.error} />}
          {impactState.error && <ErrorState message={impactState.error} />}
          {impactState.data && <div className="scope-check-result">
            <strong>{impactState.data.recommendations.length} candidate tests</strong>
            <span className="mono">{impactState.data.recommendations.map((r) => r.testPath).join(', ') || 'No tests reached through static imports.'}</span>
            <button type="button" className="secondary" onClick={() => onNavigate(buildPath('impact', {
              repositoryId: sampleRepo.id, snapshotId: sampleSnapshot.id
            }))}>Open impact analysis</button>
          </div>}
          <small>{ADVISORY_DISCLAIMER}</small>
        </section>
      ) : !error && <EmptyState title="Import your first snapshot"
        description="Use the local CLI to index JS/TS files without executing repository code."
        action={<div className="stack"><pre className="code-block">{NEW_REPO_CLI}</pre>
          <CopyButton text={NEW_REPO_CLI} onCopied={onNotify} /></div>} />}

      {/* Recent Repositories below the preview */}
      {repos.length > 0 && (
        <section className="panel" aria-label="Recent repositories">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: '0.75rem' }}>
            <h2 style={{ margin: 0, fontSize: '1.02rem' }}>Recent Repositories</h2>
            <button
              type="button"
              className="secondary"
              onClick={() => onNavigate(buildPath('repositories'))}
            >
              View all repositories
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Repository</th>
                  <th>Latest Snapshot</th>
                  <th>Status</th>
                  <th>Files</th>
                  <th>Imported</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {repos.map((repo) => {
                  const snap = latestByRepo.get(repo.id);
                  return (
                    <tr key={repo.id}>
                      <td>
                        <strong>{repo.name}</strong>
                      </td>
                      <td className="mono">{snap ? snap.contentHash.slice(0, 8) : '-'}</td>
                      <td>{snap ? <StatusBadge status={snap.state} /> : '-'}</td>
                      <td>{snap ? snap.fileCount : '-'}</td>
                      <td style={{ color: 'var(--text-secondary)' }}>
                        {snap?.createdAt ? new Date(snap.createdAt).toLocaleString() : '-'}
                      </td>
                      <td>
                        <div className="row">
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => onOpenRepo(repo.id, snap?.id)}
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() =>
                              onNavigate(buildPath('import', { repositoryId: repo.id }))
                            }
                          >
                            New snapshot
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Short How It Works Disclosure */}
      <section className="panel" aria-label="How CodeScope works">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <strong style={{ fontSize: '0.92rem' }}>How CodeScope works &amp; CLI import</strong>
          <button
            type="button"
            className="secondary"
            aria-expanded={showHowItWorks}
            onClick={() => setShowHowItWorks((v) => !v)}
          >
            {showHowItWorks ? 'Hide details' : 'Show details'}
          </button>
        </div>
        {showHowItWorks && (
          <div className="stack" style={{ marginTop: '0.75rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            <div>
              Run the CLI from your local terminal to walk JS/TS files and upload a bounded snapshot
              to the loopback API (<code>127.0.0.1</code>) without executing repository code:
            </div>
            <div className="row">
              <pre className="code-block" style={{ flex: 1 }}>
                {NEW_REPO_CLI}
              </pre>
              <CopyButton text={NEW_REPO_CLI} onCopied={onNotify} />
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
