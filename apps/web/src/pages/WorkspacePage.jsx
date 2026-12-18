import { buildPath } from '../app/router.jsx';
import { CopyButton, EmptyState, ErrorState, PageHeader, StatusBadge } from '../components/common/CommonUi.jsx';

const CLI_COMMAND = 'pnpm --filter @patchwork/import-cli start -- --path ./your-repo --name your-repo';

export function WorkspacePage({ repos, latestByRepo, error, onRetry, onOpenRepo, onNavigate, onNotify }) {
  return (
    <div className="page-container">
      <PageHeader
        title="Workspace"
        subtitle="Explore static JS/TS dependencies, trace test impact with evidence, and inspect analysis limits."
        actions={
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
        }
      />

      {error && <ErrorState message={error} onRetry={onRetry} />}

      <div className="grid-12">
        <div className="col-8 stack">
          {repos.length === 0 ? (
            <EmptyState
              title="No repositories imported yet"
              description="CodeScope is local-first. Use the CLI to walk a JS/TS repository safely without executing any repository code."
              action={
                <div className="stack">
                  <pre className="code-block">{CLI_COMMAND}</pre>
                  <div>
                    <CopyButton text={CLI_COMMAND} onCopied={onNotify} />
                  </div>
                </div>
              }
            />
          ) : (
            <section className="panel" aria-label="Recent repositories">
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                <h2 style={{ margin: 0, fontSize: '1.02rem' }}>Recent Repositories</h2>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => onNavigate(buildPath('repositories'))}
                >
                  View all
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
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => onOpenRepo(repo.id, snap?.id)}
                            >
                              Open
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        <aside className="col-4 stack">
          <section className="panel" aria-label="How CodeScope works">
            <h2 style={{ margin: '0 0 0.5rem', fontSize: '1rem' }}>How CodeScope Works</h2>
            <ol className="compact-list" style={{ color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
              <li>
                <strong>Import via CLI:</strong> Walks JS/TS files locally, rejects symlinks and
                credentials, and creates an immutable SHA-256 snapshot.
              </li>
              <li>
                <strong>Static AST Parse:</strong> TypeScript Compiler API extracts static imports and
                records dynamic/syntax issues without executing code.
              </li>
              <li>
                <strong>Impact &amp; Evidence:</strong> Reverse-BFS maps changed files to candidate
                tests with explicit import chains.
              </li>
              <li>
                <strong>Graph Explorer:</strong> Inspect dependencies, neighborhoods, and test
                recommendations visually.
              </li>
            </ol>
          </section>
        </aside>
      </div>
    </div>
  );
}
