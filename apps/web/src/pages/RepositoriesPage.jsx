import { useState } from 'react';
import { buildPath } from '../app/router.jsx';
import { EmptyState, PageHeader, StatusBadge } from '../components/common/CommonUi.jsx';

export function RepositoriesPage({ repos, latestByRepo, onOpenRepo, onNavigate, onRefresh }) {
  const [query, setQuery] = useState('');

  const filtered = repos.filter((r) =>
    r.name.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div className="page-container">
      <PageHeader
        title="Repositories"
        subtitle="Browse locally imported repositories and open their latest immutable snapshots."
        actions={
          <>
            <button type="button" className="secondary" onClick={onRefresh}>
              Refresh
            </button>
            <button
              type="button"
              onClick={() =>
                onNavigate(
                  repos[0]
                    ? buildPath('import', { repositoryId: repos[0].id })
                    : buildPath('workspace')
                )
              }
            >
              Import local repository
            </button>
          </>
        }
      />

      <div className="row">
        <input
          type="search"
          aria-label="Filter repositories"
          placeholder="Filter repositories by name..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ minWidth: 260 }}
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No matching repositories"
          description={
            repos.length === 0
              ? 'No repositories have been imported yet. Run the local CLI to create a repository snapshot.'
              : `No repositories match "${query}".`
          }
        />
      ) : (
        <section className="panel" aria-label="Repository list">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Latest Hash</th>
                  <th>Status</th>
                  <th>Files</th>
                  <th>Last Updated</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((repo) => {
                  const snap = latestByRepo.get(repo.id);
                  return (
                    <tr key={repo.id}>
                      <td>
                        <strong>{repo.name}</strong>
                      </td>
                      <td className="mono">{snap ? snap.contentHash.slice(0, 10) : '-'}</td>
                      <td>{snap ? <StatusBadge status={snap.state} /> : '-'}</td>
                      <td>{snap ? snap.fileCount : '-'}</td>
                      <td style={{ color: 'var(--text-secondary)' }}>
                        {new Date(repo.updatedAt || repo.createdAt).toLocaleString()}
                      </td>
                      <td>
                        <div className="row">
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => onOpenRepo(repo.id, snap?.id)}
                          >
                            Overview
                          </button>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() =>
                              onNavigate(buildPath('import', { repositoryId: repo.id }))
                            }
                          >
                            Import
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
    </div>
  );
}
