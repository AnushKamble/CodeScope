import { useEffect, useState } from 'react';
import { buildPath } from '../app/router.jsx';
import { CopyButton, PageHeader, StatusBadge } from '../components/common/CommonUi.jsx';

export function ImportRepositoryPage({ repo, snapshots, onRefreshSnapshots, onNavigate, onNotify }) {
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

  const latest = snapshots[0] || null;

  return (
    <div className="page-container">
      <PageHeader
        title={`Import Local Snapshot${repo ? `: ${repo.name}` : ''}`}
        subtitle="CodeScope uses a local CLI walker so the server never accesses arbitrary host paths."
        actions={
          repo && latest ? (
            <button
              type="button"
              onClick={() =>
                onNavigate(buildPath('overview', { repositoryId: repo.id, snapshotId: latest.id }))
              }
            >
              Open Latest Snapshot
            </button>
          ) : null
        }
      />

      <div className="grid-12">
        <div className="col-8 stack">
          <section className="panel stack">
            <h2 style={{ margin: 0, fontSize: '1rem' }}>1. Prepare Repository</h2>
            <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
              The CLI scans only JS/TS extensions (<code>.js</code>, <code>.jsx</code>,{' '}
              <code>.mjs</code>, <code>.cjs</code>, <code>.ts</code>, <code>.tsx</code>,{' '}
              <code>.mts</code>, <code>.cts</code>), skips <code>node_modules</code>,{' '}
              <code>.git</code>, <code>dist</code>, <code>build</code>, and <code>coverage</code>,
              and enforces caps of 10,000 files, 1 MiB/file, and 50 MiB total.
            </p>
          </section>

          <section className="panel stack">
            <h2 style={{ margin: 0, fontSize: '1rem' }}>2. Run Local CLI</h2>
            <pre className="code-block">{cliCmd}</pre>
            <div className="row">
              <CopyButton text={cliCmd} onCopied={onNotify} />
              <button
                type="button"
                className="secondary"
                onClick={() => setPolling((p) => !p)}
                disabled={!repo}
              >
                {polling ? 'Stop waiting for import' : 'Wait & poll for new snapshot'}
              </button>
            </div>
            {polling && (
              <div className="banner" role="status">
                Waiting for CLI import... Polling repository snapshots every 3 seconds.
              </div>
            )}
          </section>

          {latest && (
            <section className="panel stack">
              <h2 style={{ margin: 0, fontSize: '1rem' }}>3. Latest Snapshot</h2>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span className="mono">{latest.contentHash}</span>
                <StatusBadge status={latest.state} />
              </div>
              <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                {latest.fileCount} files · {latest.totalBytes} bytes · Parser {latest.parserVersion}
              </div>
            </section>
          )}
        </div>

        <aside className="col-4 stack">
          <section className="panel stack">
            <h2 style={{ margin: 0, fontSize: '1rem' }}>Security Boundaries</h2>
            <ul className="compact-list" style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
              <li>Never executes repository code or package scripts.</li>
              <li>Rejects symbolic links, path traversal, and credential files (<code>.env</code>, <code>.ssh</code>).</li>
              <li>Uploads only to loopback API hosts (<code>127.0.0.1</code> / <code>localhost</code>).</li>
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
