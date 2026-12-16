import { useEffect, useState } from 'react';

export function Countdown({
  startedAt,
  timeLimitSec,
  active,
}: {
  startedAt: string | null;
  timeLimitSec: number;
  active: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [active]);

  if (!startedAt) return null;
  const start = new Date(startedAt).getTime();
  const total = Math.max(1, timeLimitSec * 1000);
  const remaining = Number.isFinite(start) ? Math.max(0, start + total - now) : total;
  const ratio = remaining / total;
  const seconds = Math.ceil(remaining / 1000);
  const mm = Math.floor(seconds / 60);
  const ss = String(seconds % 60).padStart(2, '0');
  const urgent = ratio < 0.2;

  return (
    <div className={`countdown${urgent ? ' countdown--urgent' : ''}`}>
      <div className="countdown-head">
        <span className="countdown-label">{remaining <= 0 ? 'Time is up' : 'Time left'}</span>
        <span className="countdown-clock">
          {mm}:{ss}
        </span>
      </div>
      <div className="countdown-bar" aria-hidden="true">
        <div className="countdown-fill" style={{ width: `${Math.max(0, Math.min(100, ratio * 100))}%` }} />
      </div>
    </div>
  );
}
