import { useEffect, useState } from 'react';
import { getSnapshot, importGithubRepository } from '../api.js';
import { buildPath } from '../app/router.jsx';
import { CopyButton, ErrorState, PageHeader, StatusBadge } from '../components/common/CommonUi.jsx';

export function ImportRepositoryPage({
  repo,
  snapshots,
  onRefreshSnapshots,
  onImported,
  onNavigate,
  onNotify
}) {
  const [githubUrl, setGithubUrl] = useState('');
  const [branch, setBranch] = useState('');
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState('');
  const [importedResult, setImportedResult] = useState(null);
  const [polling, setPolling] = useState(false);

  const repoName = repo?.name || 'my-repo';
  const cliCmd = `pnpm --filter @patchwork/import-cli start -- --path ./path/to/repo --name ${repoName}`;

  useEffect(() => {
    if (!polling || !repo?.id) return undefined;
    const timer = setInterval(() => {
      onRefreshSnapshots(repo.id);
    }, 3000);
    return () => clearInterval(timer);
  }, [polling, repo?.id, onRefreshSnapshots]);

  // Poll newly imported GitHub snapshot until terminal
  useEffect(() => {
    const snap = importedResult?.snapshot;
    if (!snap || ['completed', 'partial', 'failed'].includes(snap.state)) {
      return undefined;
    }
    const timer = setInterval(() => {
      getSnapshot(snap.id)
        .then((updated) => {
          setImportedResult((prev) => (prev ? { ...prev, snapshot: updated } : prev));
        })
        .catch(() => {});
    }, 1500);
    return () => clearInterval(timer);
  }, [importedResult?.snapshot]);

  async function handleGithubSubmit(e) {
    e.preventDefault();
    if (!githubUrl.trim()) return;
    setImporting(true);
    setImportError('');
    setImportedResult(null);
    try {
      const res = await importGithubRepository({
        url: githubUrl.trim(),
        branch: branch.trim()
      });
      setImportedResult(res);
      onImported?.(res.repository, res.snapshot);
      onNotify?.(`Imported ${res.repository.name} (${res.snapshot.state})`);
    } catch (err) {
      setImportError(err.message);
    } finally {
      setImporting(false);
    }
  }

  const latest = importedResult?.snapshot || snapshots[0] || null;
  const activeRepoId = importedResult?.repository?.id || repo?.id;

  return (
    <div className="page-container">
      <PageHeader
        title={`Import Repository${repo ? `: ${repo.name}` : ''}`}
        subtitle="Import a public GitHub repository directly or use the local CLI for private local folders."
        actions={
          activeRepoId && latest ? (
            <button
              type="button"
              onClick={() =>
                onNavigate(buildPath('overview', { repositoryId: activeRepoId, snapshotId: latest.id }))
              }
            >
              Open Snapshot Overview
            </button>
          ) : null
        }
      />

      <div className="grid-12">
        <div className="col-8 stack">
          {/* Option 1: Public GitHub URL */}
          <section className="panel stack" aria-label="Import from GitHub URL">
            <h2 style={{ margin: 0, fontSize: '1.02rem' }}>Public GitHub Repository URL</h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
              Shallow-clones a public <code>https://github.com/&lt;owner&gt;/&lt;repo&gt;</code>{' '}
              repository with git hooks disabled, extracts JS/TS files under safety limits, and
              deletes the temporary clone immediately.
            </p>

            <form onSubmit={handleGithubSubmit} className="stack">
              <div className="row">
                <input
                  type="text"
                  aria-label="GitHub repository URL"
                  placeholder="https://github.com/owner/repo"
                  value={githubUrl}
                  onChange={(e) => setGithubUrl(e.target.value)}
                  style={{ flex: 2, minWidth: 220 }}
                />
                <input
                  type="text"
                  aria-label="Optional branch or tag"
                  placeholder="Branch (optional)"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  style={{ flex: 1, minWidth: 130 }}
                />
                <button type="submit" disabled={importing || !githubUrl.trim()}>
                  {importing ? 'Cloning & validating...' : 'Import from GitHub'}
                </button>
              </div>
            </form>

            {importError && <ErrorState message={importError} />}

            {importedResult && (
              <section className="nested-card stack" aria-label="GitHub import result">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong>{importedResult.repository.name}</strong>
                  <StatusBadge status={importedResult.snapshot.state} />
                </div>
                <div className="mono" style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  Snapshot #{importedResult.snapshot.contentHash.slice(0, 12)} ·{' '}
                  {importedResult.snapshot.fileCount} files
                </div>
                <div className="row">
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(
                        buildPath('graph', {
                          repositoryId: importedResult.repository.id,
                          snapshotId: importedResult.snapshot.id
                        })
                      )
                    }
                  >
                    Open in Graph Explorer
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      onNavigate(
                        buildPath('overview', {
                          repositoryId: importedResult.repository.id,
                          snapshotId: importedResult.snapshot.id
                        })
                      )
                    }
                  >
                    View Overview
                  </button>
                </div>
              </section>
            )}
          </section>

          {/* Option 2: Local CLI */}
          <section className="panel stack" aria-label="Import via Local CLI">
            <h2 style={{ margin: 0, fontSize: '1.02rem' }}>Local CLI Import (Private / Offline Repos)</h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.86rem' }}>
              Scans JS/TS extensions locally without executing code, skipping{' '}
              <code>node_modules</code>, <code>.git</code>, <code>dist</code>, and <code>build</code>.
            </p>
            <pre className="code-block">{cliCmd}</pre>
            <div className="row">
              <CopyButton text={cliCmd} onCopied={onNotify} />
              <button
                type="button"
                className="secondary"
                onClick={() => setPolling((p) => !p)}
                disabled={!repo}
              >
                {polling ? 'Stop waiting' : 'Wait & poll for CLI snapshot'}
              </button>
            </div>
            {polling && (
              <div className="banner" role="status">
                Waiting for CLI import... Polling repository snapshots every 3 seconds.
              </div>
            )}
          </section>
        </div>

        <aside className="col-4 stack">
          <section className="panel stack">
            <h2 style={{ margin: 0, fontSize: '1rem' }}>Security Boundaries</h2>
            <ul className="compact-list" style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
              <li>Never executes repository code or package scripts.</li>
              <li>GitHub clones allowlist <code>https://github.com</code> only (SSRF protected) and rate-limit per IP.</li>
              <li>Caps snapshots at 10,000 files, 1 MiB/file, and 50 MiB total.</li>
              <li>Rejects symlinks, traversal, and credential files (<code>.env</code>, <code>.ssh</code>).</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
