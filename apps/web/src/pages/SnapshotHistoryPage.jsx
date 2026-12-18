import { useEffect, useState } from 'react';
import { compareRepositorySnapshots } from '../api.js';
import { buildPath } from '../app/router.jsx';
import { EmptyState, ErrorState, PageHeader, StatusBadge } from '../components/common/CommonUi.jsx';

export function SnapshotHistoryPage({ repo, snapshots, onSelectSnapshot, onNavigate }) {
  const [baseId, setBaseId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [diffState, setDiffState] = useState({ data: null, loading: false, error: '' });

  useEffect(() => {
    if (snapshots.length > 0) {
      setTargetId(snapshots[0].id);
      setBaseId(snapshots[1]?.id || snapshots[0].id);
    } else {
      setBaseId('');
      setTargetId('');
    }
    setDiffState({ data: null, loading: false, error: '' });
  }, [snapshots]);

  async function handleCompare() {
    if (!repo?.id || !baseId || !targetId) return;
    setDiffState({ data: null, loading: true, error: '' });
    try {
      const res = await compareRepositorySnapshots(repo.id, baseId, targetId);
      setDiffState({ data: res, loading: false, error: '' });
    } catch (err) {
      setDiffState({ data: null, loading: false, error: err.message });
    }
  }

  return (
    <div className="page-container">
      <PageHeader
        title={`Snapshot History${repo ? `: ${repo.name}` : ''}`}
        subtitle="Immutable content-hashed snapshots, indexing records, and structural comparison."
        actions={
          repo ? (
            <button
              type="button"
              className="secondary"
              onClick={() => onNavigate(buildPath('import', { repositoryId: repo.id }))}
            >
              Import New Snapshot
            </button>
          ) : null
        }
      />

      {snapshots.length === 0 ? (
        <EmptyState
          title="No snapshot history"
          description="Select a repository with imported snapshots or run the local CLI to create one."
          action={
            <button type="button" onClick={() => onNavigate(buildPath('repositories'))}>
              Browse Repositories
            </button>
          }
        />
      ) : (
        <>
          <section className="panel" aria-label="Snapshot history table">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Content Hash</th>
                    <th>Status</th>
                    <th>Files</th>
                    <th>Total Bytes</th>
                    <th>Parser Version</th>
                    <th>Imported</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {snapshots.map((snap) => (
                    <tr key={snap.id}>
                      <td className="mono">{snap.contentHash.slice(0, 12)}</td>
                      <td>
                        <StatusBadge status={snap.state} />
                      </td>
                      <td>{snap.fileCount}</td>
                      <td>{snap.totalBytes.toLocaleString()}</td>
                      <td className="mono">{snap.parserVersion}</td>
                      <td style={{ color: 'var(--text-secondary)' }}>
                        {new Date(snap.createdAt).toLocaleString()}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="secondary"
                          onClick={() => {
                            onSelectSnapshot(snap.id);
                            onNavigate(
                              buildPath('overview', { repositoryId: repo?.id, snapshotId: snap.id })
                            );
                          }}
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel stack" aria-label="Compare snapshots">
            <h2 style={{ margin: 0, fontSize: '1rem' }}>Compare Immutable Snapshots</h2>
            <div className="row">
              <label htmlFor="compare-base" style={{ fontSize: '0.82rem' }}>
                Base
              </label>
              <select
                id="compare-base"
                value={baseId}
                onChange={(e) => setBaseId(e.target.value)}
              >
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.contentHash.slice(0, 8)} ({s.state})
                  </option>
                ))}
              </select>

              <label htmlFor="compare-target" style={{ fontSize: '0.82rem' }}>
                Target
              </label>
              <select
                id="compare-target"
                value={targetId}
                onChange={(e) => setTargetId(e.target.value)}
              >
                {snapshots.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.contentHash.slice(0, 8)} ({s.state})
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={!baseId || !targetId || diffState.loading}
                onClick={handleCompare}
              >
                {diffState.loading ? 'Comparing...' : 'Compare'}
              </button>
            </div>

            {diffState.error && <ErrorState message={diffState.error} onRetry={handleCompare} />}

            {diffState.data && (
              <div className="stack" style={{ fontSize: '0.84rem' }}>
                {diffState.data.warnings.map((w, idx) => (
                  <div key={idx} className="banner banner-warn">
                    {w}
                  </div>
                ))}
                <div className="metrics-row">
                  <div className="metric-box">
                    <div className="metric-label">Files Added / Removed / Changed</div>
                    <div className="metric-value">
                      +{diffState.data.files.added.length} / -{diffState.data.files.removed.length} / ~
                      {diffState.data.files.changed.length}
                    </div>
                  </div>
                  <div className="metric-box">
                    <div className="metric-label">Edges Added / Removed</div>
                    <div className="metric-value">
                      +{diffState.data.edges.added.length} / -{diffState.data.edges.removed.length}
                    </div>
                  </div>
                  <div className="metric-box">
                    <div className="metric-label">Diagnostics Added / Resolved</div>
                    <div className="metric-value">
                      +{diffState.data.issues.added.length} / -{diffState.data.issues.resolved.length}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
