import { useState } from 'react';
import { ADVISORY_DISCLAIMER } from '@patchwork/contracts/constants';
import { buildPath } from '../../app/router.jsx';
import { StatusBadge } from '../common/CommonUi.jsx';

const NAV_ITEMS = [
  { key: 'workspace', label: 'Workspace', short: 'WS' },
  { key: 'repositories', label: 'Repositories', short: 'RP' },
  { key: 'impact', label: 'Impact Analysis', short: 'IM' },
  { key: 'graph', label: 'Graph Explorer', short: 'GR' },
  { key: 'diagnostics', label: 'Diagnostics', short: 'DG' },
  { key: 'history', label: 'History', short: 'HS' }
];

export function AppShell({
  activePage,
  repos,
  selectedRepoId,
  onSelectRepo,
  snapshots,
  activeSnapshot,
  onSelectSnapshot,
  onNavigate,
  children
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  return (
    <div className={`app-layout ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="sidebar-brand">
          {!collapsed && (
            <div>
              <div style={{ fontWeight: 700, fontSize: '1.05rem', letterSpacing: '-0.02em' }}>
                CodeScope
              </div>
              <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)' }}>
                Static Dependency &amp; Impact
              </div>
            </div>
          )}
          <button
            type="button"
            className="secondary"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setCollapsed((c) => !c)}
            style={{ padding: '0.3rem 0.5rem' }}
          >
            {collapsed ? '»' : '«'}
          </button>
        </div>

        <nav className="sidebar-nav">
          {NAV_ITEMS.map((item) => {
            const target = buildPath(item.key, {
              repositoryId: selectedRepoId,
              snapshotId: activeSnapshot?.id
            });
            const isActive =
              activePage === item.key || (activePage === 'overview' && item.key === 'repositories') || (activePage === 'import' && item.key === 'repositories');

            return (
              <button
                key={item.key}
                type="button"
                className={`nav-item ${isActive ? 'nav-item-active' : ''}`}
                aria-current={isActive ? 'page' : undefined}
                title={item.label}
                onClick={() => onNavigate(target)}
              >
                <span className="mono" style={{ fontSize: '0.75rem', opacity: 0.85 }}>
                  [{item.short}]
                </span>
                {!collapsed && <span>{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {!collapsed && (
          <div style={{ marginTop: 'auto', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            {ADVISORY_DISCLAIMER}
          </div>
        )}
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="row">
            <label htmlFor="global-repo-select" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Repository
            </label>
            <select
              id="global-repo-select"
              value={selectedRepoId || ''}
              onChange={(e) => onSelectRepo(e.target.value)}
            >
              <option value="">Select repository...</option>
              {repos.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>

            {snapshots.length > 0 && (
              <>
                <label
                  htmlFor="global-snap-select"
                  style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginLeft: '0.35rem' }}
                >
                  Snapshot
                </label>
                <select
                  id="global-snap-select"
                  value={activeSnapshot?.id || ''}
                  onChange={(e) => onSelectSnapshot(e.target.value)}
                >
                  {snapshots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.contentHash.slice(0, 8)} ({s.state})
                    </option>
                  ))}
                </select>
              </>
            )}

            {activeSnapshot && <StatusBadge status={activeSnapshot.state} />}
          </div>

          <div className="row">
            <button
              type="button"
              className="secondary"
              onClick={() => setShowHelp((h) => !h)}
              aria-expanded={showHelp}
            >
              How this works
            </button>
          </div>
        </header>

        {showHelp && (
          <div className="banner" style={{ margin: '0.65rem 1.25rem 0' }}>
            <strong>Advisory Static Analysis:</strong> CodeScope imports bounded JS/TS snapshots via
            the local CLI, parses static imports with the TypeScript Compiler API without executing
            code, and traces reverse import paths to candidate tests. Unselected tests must never be
            assumed safe to skip.
          </div>
        )}

        {children}
      </div>
    </div>
  );
}
