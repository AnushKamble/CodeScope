import { useEffect, useMemo, useState } from 'react';
import { ADVISORY_DISCLAIMER } from '@patchwork/contracts/constants';
import { computeImpact, getSnapshotGraph } from '../api.js';
import { buildPath } from '../app/router.jsx';
import {
  CopyButton,
  EmptyState,
  ErrorState,
  PageHeader,
  StatusBadge
} from '../components/common/CommonUi.jsx';

const NEW_REPO_CLI = 'pnpm --filter @patchwork/import-cli start -- --path ./your-repo --name your-repo';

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
      <PageHeader
        title="See how a code change affects your tests."
        subtitle="Local-first JS/TS static dependency analysis, reverse-BFS impact traversal, and evidence-linked test recommendations."
        actions={
          <>
            {sampleRepo && sampleSnapshot && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  onNavigate(
                    buildPath('graph', {
                      repositoryId: sampleRepo.id,
                      snapshotId: sampleSnapshot.id
                    })
                  )
                }
              >
                Explore sample repository
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                onNavigate(
                  repos[0]
                    ? buildPath('import', { repositoryId: repos[0].id })
                    : buildPath('repositories')
                )
              }
            >
              Import repository
            </button>
          </>
        }
      />

      {error && <ErrorState message={error} onRetry={onRetry} />}

      {/* Interactive Sample Preview */}
      {!sampleRepo || !sampleSnapshot ? (
        <EmptyState
          title="No indexed repository snapshot found"
          description="Run the local CLI in your repository directory to walk JS/TS files and upload a bounded snapshot without executing repository code."
          action={
            <div className="stack">
              <pre className="code-block">{NEW_REPO_CLI}</pre>
              <div className="row">
                <CopyButton text={NEW_REPO_CLI} onCopied={onNotify} />
                <button
                  type="button"
                  className="secondary"
                  onClick={() => onNavigate(buildPath('repositories'))}
                >
                  Open Repositories
                </button>
              </div>
            </div>
          }
        />
      ) : (
        <section className="panel stack" aria-label="Interactive sample preview">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="row">
              <h2 style={{ margin: 0, fontSize: '1.05rem' }}>
                Saved Snapshot Preview: {sampleRepo.name}
              </h2>
              <span className="mono" style={{ color: 'var(--text-muted)' }}>
                #{sampleSnapshot.contentHash.slice(0, 8)}
              </span>
              <StatusBadge status={sampleSnapshot.state} />
            </div>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
              {sampleSnapshot.fileCount} files · Import arrows: importer -&gt; imported
            </span>
          </div>

          {sampleSnapshot.state === 'partial' && (
            <div className="banner banner-warn">
              Partial static coverage: dynamic imports/requires or parse issues are recorded on this
              snapshot.
            </div>
          )}

          {sampleGraph.error && <ErrorState message={sampleGraph.error} />}

          <div className="grid-12">
            <div className="col-6 nested-card stack">
              <strong style={{ fontSize: '0.86rem' }}>
                Static Dependency Edges ({sampleEdges.length})
              </strong>
              {sampleGraph.loading ? (
                <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  Loading sample edges...
                </span>
              ) : (
                <ul className="compact-list mono" style={{ fontSize: '0.8rem', maxHeight: 165, overflowY: 'auto' }}>
                  {sampleEdges.slice(0, 8).map((edge, idx) => (
                    <li key={idx}>
                      {edge.sourcePath} -&gt; {edge.targetPath} ({edge.kind})
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="col-6 nested-card stack">
              <strong style={{ fontSize: '0.86rem' }}>Quick Impact Check</strong>
              <div className="row">
                <label htmlFor="workspace-sample-file" style={{ fontSize: '0.82rem' }}>
                  Select changed file
                </label>
                <select
                  id="workspace-sample-file"
                  value={selectedFile}
                  onChange={(e) => {
                    setSelectedFile(e.target.value);
                    setImpactState({ data: null, loading: false, error: '' });
                  }}
                  style={{ flex: 1 }}
                >
                  {sampleNodes.map((n) => (
                    <option key={n.id} value={n.path}>
                      {n.path}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!selectedFile || impactState.loading}
                  onClick={handleQuickImpact}
                >
                  {impactState.loading ? 'Analyzing...' : 'Analyze impact'}
                </button>
              </div>

              {impactState.error && <ErrorState message={impactState.error} />}

              {impactState.data && (
                <div className="stack" style={{ fontSize: '0.83rem' }} aria-label="Workspace impact summary">
                  <div>
                    <strong>Candidate Tests ({impactState.data.recommendations.length}):</strong>{' '}
                    {impactState.data.recommendations.length === 0 ? (
                      <span style={{ color: 'var(--text-secondary)' }}>
                        None reached via static imports.
                      </span>
                    ) : (
                      <span className="mono">
                        {impactState.data.recommendations.map((r) => r.testPath).join(', ')}
                      </span>
                    )}
                  </div>
                  <div className="row">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        onNavigate(
                          buildPath('impact', {
                            repositoryId: sampleRepo.id,
                            snapshotId: sampleSnapshot.id
                          })
                        )
                      }
                    >
                      Open Full Impact View
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        onNavigate(
                          `${buildPath('graph', {
                            repositoryId: sampleRepo.id,
                            snapshotId: sampleSnapshot.id
                          })}?changed=${encodeURIComponent(selectedFile)}`
                        )
                      }
                    >
                      View in Graph Explorer
                    </button>
                  </div>
                </div>
              )}

              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {ADVISORY_DISCLAIMER}
              </div>
            </div>
          </div>
        </section>
      )}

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
