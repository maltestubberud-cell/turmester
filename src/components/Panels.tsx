export function LoadingPanel({ label = 'Syncing with the game room…' }: { label?: string }) {
  return (
    <div className="panel panel--center loading-panel" role="status" aria-live="polite">
      <div className="loader" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <p className="muted">{label}</p>
    </div>
  );
}

export function ErrorPanel({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="panel panel--center" role="alert">
      <span className="error-badge" aria-hidden="true">
        !
      </span>
      <h2>Lost the trail</h2>
      <p className="muted">{message}</p>
      {onRetry ? (
        <button type="button" className="btn btn-secondary" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}
