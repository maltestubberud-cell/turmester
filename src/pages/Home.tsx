import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, loadLastRoom } from '../lib/api';
import type { ModeInfo } from '../lib/types';
import { TopBar } from '../components/TopBar';
import { ModeNotice } from '../components/RoomScaffold';

const STEPS = [
  { n: '01', title: 'Create a room', text: 'Type your name and get a 5-character room code in one tap.' },
  { n: '02', title: 'Share the code', text: 'Friends join from their own phones — no download, no sign-up.' },
  { n: '03', title: 'Answer the challenge', text: 'The AI game master invents a fresh outdoor challenge every round and scores each answer 0–100.' },
  { n: '04', title: 'Climb the podium', text: 'Watch the live leaderboard shift and fire the next round whenever you are ready.' },
];

const FEATURES = [
  {
    title: 'AI game master',
    text: 'Navigation, weather reading, camp craft, survival riddles — every round is written on the spot and judged with fair 0–100 scores.',
  },
  {
    title: 'Live leaderboard',
    text: 'Scores update for every phone the moment answers are judged. Gold, silver and bronze go to the top three.',
  },
  {
    title: 'Unlimited rounds',
    text: 'There is no final question. Tap “Start next round” as long as your crew can keep up.',
  },
];

export default function Home() {
  const [mode, setMode] = useState<ModeInfo | null>(null);
  const [lastRoom] = useState<string | null>(() => loadLastRoom());

  useEffect(() => {
    let alive = true;
    api
      .health()
      .then((info) => {
        if (alive) setMode(info);
      })
      .catch(() => {
        if (alive) setMode(null);
      });
    return () => {
      alive = false;
    };
  }, []);

  return (
    <>
      <TopBar />
      <main className="container home">
        <section className="hero">
          <div className="hero-glow" aria-hidden="true" />
          <span className="eyebrow eyebrow--chip">
            <span className="pulse-dot" aria-hidden="true" /> AI game master · unlimited rounds
          </span>
          <h1 className="hero-title">TURMESTER</h1>
          <p className="hero-tagline">
            The outdoor adventure quiz race for you and your friends — everyone on their own phone, one
            live leaderboard.
          </p>
          <div className="hero-actions">
            <Link to="/create" className="btn btn-primary btn-lg">
              Create a room
            </Link>
            <Link to="/join" className="btn btn-secondary btn-lg">
              Join with a code
            </Link>
          </div>
          {lastRoom ? (
            <Link to={`/room/${lastRoom}`} className="resume-link">
              Continue your last room <strong>{lastRoom}</strong> <span aria-hidden="true">→</span>
            </Link>
          ) : null}
          <div className="hero-facts">
            <div className="hero-fact">
              <strong>0–100</strong>
              <span>AI judged answers</span>
            </div>
            <div className="hero-fact">
              <strong>∞</strong>
              <span>rounds per room</span>
            </div>
            <div className="hero-fact">
              <strong>5 letters</strong>
              <span>to bring friends in</span>
            </div>
          </div>
        </section>

        <section className="section">
          <div className="section-head">
            <span className="eyebrow">How it plays</span>
            <h2>From campfire to podium in four steps</h2>
          </div>
          <div className="steps-grid">
            {STEPS.map((step) => (
              <article key={step.n} className="step-card">
                <span className="step-n">{step.n}</span>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="section">
          <div className="section-head">
            <span className="eyebrow">Why it works</span>
            <h2>Built for phones, trails and friendly arguments</h2>
          </div>
          <div className="feature-grid">
            {FEATURES.map((feature) => (
              <article key={feature.title} className="feature-card">
                <h3>{feature.title}</h3>
                <p>{feature.text}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="section">
          <div className="section-head">
            <span className="eyebrow">Game status</span>
            <h2>Live systems</h2>
          </div>
          <div className="card mode-card">
            {mode ? <ModeNotice mode={mode} /> : <p className="muted">Checking the game master…</p>}
            {mode && mode.warnings.length > 0 ? (
              <ul className="mode-warnings">
                {mode.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            ) : null}
            {mode && mode.ai && mode.store === 'supabase' ? (
              <p className="muted small">
                AI generation and scoring are live{mode.aiModel ? ` (${mode.aiModel})` : ''}, and rooms, scores
                and progress are stored in Supabase.
              </p>
            ) : (
              <p className="muted small">
                Full live mode needs two owner steps: connect Supabase in Settings → Supabase and run{' '}
                <code>supabase/schema.sql</code>; add <code>OPENAI_API_KEY</code> in Settings → Environment
                variables. Until then the game stays fully playable in practice mode.
              </p>
            )}
          </div>
        </section>

        <footer className="footer">
          <span>© TURMESTER</span>
          <span>Built for phones, trails and good arguments.</span>
        </footer>
      </main>
    </>
  );
}
