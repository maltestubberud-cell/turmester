import { useEffect, useState } from 'react';

function toneFor(score: number): string {
  if (score >= 80) return 'gold';
  if (score >= 50) return 'mid';
  if (score >= 25) return 'low';
  return 'weak';
}

export function ScoreRing({
  score,
  size = 132,
  label = 'points',
  duration = 950,
}: {
  score: number;
  size?: number;
  label?: string;
  duration?: number;
}) {
  const clamped = Math.max(0, Math.min(100, score));
  const [display, setDisplay] = useState(0);

  useEffect(() => {
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(clamped * eased);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [clamped, duration]);

  const stroke = Math.max(7, Math.round(size * 0.085));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - display / 100);

  return (
    <div
      className={`score-ring score-ring--${toneFor(clamped)}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={`${Math.round(clamped)} out of 100 ${label}`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle className="score-ring-track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} fill="none" />
        <circle
          className="score-ring-value"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="score-ring-label">
        <strong>{Math.round(display)}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}
