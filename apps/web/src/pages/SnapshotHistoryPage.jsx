import { buildPath } from '../app/router.jsx';
import { EmptyState, PageHeader, StatusBadge } from '../components/common/CommonUi.jsx';

export function SnapshotHistoryPage({ repo, snapshots, onSelectSnapshot, onNavigate }) {
  return (
    <div className="page-container">
      <PageHeader
        title={`Snapshot History${repo ? `: ${repo.name}` : ''}`}
        subtitle="Immutable content-hashed snapshots and indexing status records."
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
      )}
    </div>
  );
}
