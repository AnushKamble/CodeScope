import { useState } from 'react';
import { ADVISORY_DISCLAIMER } from '@patchwork/contracts/constants';
import { buildPath } from '../../app/router.jsx';
import { StatusBadge } from '../common/CommonUi.jsx';
import { HowItWorksModal } from './HowItWorksModal.jsx';

const NAV_ITEMS = [
  { key: 'workspace', label: 'Workspace', short: 'WS' },
  { key: 'repositories', label: 'Repositories', short: 'RP' },
  { key: 'impact', label: 'Impact Analysis', short: 'IM' },
  { key: 'graph', label: 'Graph Explorer', short: 'GR' },
  { key: 'diagnostics', label: 'Diagnostics', short: 'DG' },
  { key: 'history', label: 'History', short: 'HS' }
];

const ICON_PATHS = {
  workspace: 'M3 4h7v7H3z M14 4h7v5h-7z M14 13h7v7h-7z M3 15h7v5H3z',
  repositories: 'M3 6h7l2 3h9v11H3z M3 6V4h7l2 2h9v3',
  impact: 'M5 5v8a5 5 0 0 0 5 5h3 M13 14l4 4-4 4 M14 5h6v6 M20 5l-8 8',
  graph: 'M5 5l7 7 7-7 M12 12v7 M3 3h4v4H3z M17 3h4v4h-4z M10 18h4v4h-4z',
  diagnostics: 'M3 13h4l3-8 4 15 3-7h4',
  history: 'M4 12a8 8 0 1 0 3-6 M4 4v5h5 M12 8v5l4 2'
};

function ScopeIcon({ name }) {
  return <svg className="scope-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={ICON_PATHS[name]} />
  </svg>;
}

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
          <div className="scope-brand-mark" aria-hidden="true">
            <svg viewBox="0 0 16 16" fill="currentColor" shapeRendering="crispEdges">
              <path d="M2 2h5v2H4v8h3v2H2z M9 2h5v12H9v-2h3V4H9z M6 7h4v2H6z" />
            </svg>
          </div>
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
          {!collapsed && <div className="scope-nav-label">NAVIGATION</div>}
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
                <ScopeIcon name={item.key} />
                {!collapsed && <span>{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {!collapsed && (
          <div style={{ marginTop: 'auto', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
            <div className="scope-local-label"><span className="scope-pulse" /> Local workspace</div>
            <div className="scope-sidebar-note">{ADVISORY_DISCLAIMER}</div>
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

        {children}
      </div>
      <HowItWorksModal open={showHelp} onClose={() => setShowHelp(false)} />
    </div>
  );
}
