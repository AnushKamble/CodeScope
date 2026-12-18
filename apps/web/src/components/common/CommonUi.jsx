export function PageHeader({ title, subtitle, actions }) {
  return (
    <header className="page-header">
      <div>
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="row">{actions}</div>}
    </header>
  );
}

export function StatusBadge({ status }) {
  const normalized = status || 'unknown';
  return <span className={`badge badge-${normalized}`}>{normalized}</span>;
}

export function EmptyState({ title, description, action }) {
  return (
    <div className="panel" role="status">
      <h2 style={{ margin: '0 0 0.35rem', fontSize: '1.05rem' }}>{title}</h2>
      <p style={{ margin: '0 0 0.85rem', color: 'var(--text-secondary)', fontSize: '0.88rem' }}>
        {description}
      </p>
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div role="alert" className="banner banner-err row" style={{ justifyContent: 'space-between' }}>
      <span>{message}</span>
      {onRetry && (
        <button type="button" className="secondary" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function LoadingState({ label = 'Loading...' }) {
  return (
    <div className="panel" role="status" aria-live="polite" style={{ color: 'var(--text-secondary)' }}>
      {label}
    </div>
  );
}

export function CopyButton({ text, label = 'Copy command', onCopied }) {
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      onCopied?.('Copied to clipboard');
    } catch {
      onCopied?.('Copy failed; select and copy manually');
    }
  }
  return (
    <button type="button" className="secondary" onClick={handleCopy}>
      {label}
    </button>
  );
}

export function ToastRegion({ toasts }) {
  if (!toasts || toasts.length === 0) return null;
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          {t.message}
        </div>
      ))}
    </div>
  );
}
