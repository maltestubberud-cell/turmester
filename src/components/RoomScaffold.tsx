import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import type { ModeInfo } from '../lib/types';
import { TopBar } from './TopBar';

export function ModeNotice({ mode }: { mode: ModeInfo }) {
  if (mode.ai && mode.store === 'supabase') {
    return (
      <div className="mode-pill mode-pill--live">
        <span className="live-dot" aria-hidden="true" /> Live AI · Supabase multiplayer
      </div>
    );
  }
  const parts: string[] = [];
  if (!mode.ai) parts.push('practice question engine');
  if (mode.store !== 'supabase') parts.push('memory storage resets on restart');
  return (
    <div className="mode-pill mode-pill--warn">
      <span className="warn-dot" aria-hidden="true" />
      <span>Practice mode — live AI and Supabase are not connected yet ({parts.join(' · ')}).</span>
    </div>
  );
}

export function RoomTabs({ code }: { code: string }) {
  const tabs = [
    { to: `/room/${code}`, label: 'Play' },
    { to: `/results/${code}`, label: 'Results' },
    { to: `/leaderboard/${code}`, label: 'Leaderboard' },
  ];
  return (
    <nav className="room-tabs" aria-label="Room navigation">
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end
          className={({ isActive }) => `room-tab${isActive ? ' is-active' : ''}`}
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  );
}

export function RoomScaffold({
  code,
  heading,
  sub,
  mode,
  children,
}: {
  code: string;
  heading: string;
  sub?: string;
  mode?: ModeInfo;
  children: ReactNode;
}) {
  return (
    <>
      <TopBar right={<Link to="/" className="btn btn-ghost btn-sm">Home</Link>} />
      <main className="container page page--room">
        <div className="room-head">
          <div className="room-head-text">
            <span className="eyebrow">Room</span>
            <h1 className="room-heading">{heading}</h1>
            {sub ? <p className="room-sub">{sub}</p> : null}
          </div>
          <div className="code-chip" title={`Room code ${code}`}>
            <span className="code-chip-label">Code</span>
            <span className="code-chip-value">{code}</span>
          </div>
        </div>
        <RoomTabs code={code} />
        {mode ? <ModeNotice mode={mode} /> : null}
        {children}
      </main>
    </>
  );
}
