import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

export function TopBar({ right }: { right?: ReactNode }) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link to="/" className="brand" aria-label="TURMESTER home">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" width="26" height="26" fill="none">
              <path d="M3 25 12.5 8l4.2 7.2L20 10l9 15H3Z" fill="currentColor" />
              <path d="M10 15.2 12.5 11l2.2 3.6-1.6 1.2-1-1.2-.8 1.2-1.3-.6Z" fill="#04150e" opacity=".85" />
            </svg>
          </span>
          <span className="brand-name">TURMESTER</span>
        </Link>
        <div className="topbar-right">{right}</div>
      </div>
    </header>
  );
}
