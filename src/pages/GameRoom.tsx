import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { useRoom } from '../lib/useRoom';
import { loadProfileName, saveProfileName } from '../lib/profile';
import type { RoomState } from '../lib/types';
import { RoomScaffold } from '../components/RoomScaffold';
import { Avatar } from '../components/Avatar';
import { Countdown } from '../components/Countdown';
import { RevealView } from '../components/RevealView';
import { ErrorPanel, LoadingPanel } from '../components/Panels';

export default function GameRoom() {
  const params = useParams<{ code: string }>();
  const code = (params.code ?? '').toUpperCase();
  const { creds, state, loading, error, busy, join, startNext, submitAnswer, revealNow, refresh, clearError } =
    useRoom(code);

  const joinForm = (
    <>
      <JoinForm busy={busy === 'join'} onJoin={join} />
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );

  if (!creds) {
    return (
      <RoomScaffold code={code} heading="Join this room" sub="Enter your name to jump into the game.">
        {joinForm}
      </RoomScaffold>
    );
  }

  if (loading && !state) {
    return (
      <RoomScaffold code={code} heading="Loading room…">
        <LoadingPanel />
      </RoomScaffold>
    );
  }

  if (!state) {
    return (
      <RoomScaffold code={code} heading="Room unavailable">
        <ErrorPanel message={error ?? 'We could not load this room.'} onRetry={() => refresh()} />
      </RoomScaffold>
    );
  }

  const { room } = state;
  const heading =
    room.status === 'lobby'
      ? 'Waiting room'
      : room.status === 'question'
        ? `Round ${room.roundNumber}`
        : `Round ${room.roundNumber} results`;
  const sub =
    room.status === 'lobby'
      ? `${state.players.length} ${state.players.length === 1 ? 'player' : 'players'} ready to play`
      : room.status === 'question'
        ? 'Answer before the timer runs out — the game master scores every answer 0–100.'
        : 'Scores are in. Check the leaderboard, then run it back.';

  return (
    <RoomScaffold code={code} heading={heading} sub={sub} mode={state.mode}>
      {error ? (
        <div className="toast toast--error" role="alert">
          <span>{error}</span>
          <button type="button" onClick={clearError} aria-label="Dismiss message">
            ×
          </button>
        </div>
      ) : null}
      {room.status === 'lobby' ? (
        <LobbyView state={state} busy={busy} onStart={startNext} />
      ) : room.status === 'question' ? (
        <QuestionView state={state} busy={busy} onSubmit={submitAnswer} onReveal={revealNow} />
      ) : (
        <RevealView state={state} busy={busy} onNext={startNext} />
      )}
    </RoomScaffold>
  );
}

function JoinForm({ busy, onJoin }: { busy: boolean; onJoin: (name: string) => Promise<boolean> }) {
  const [name, setName] = useState(() => loadProfileName());

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.replace(/\s+/g, ' ').trim();
    if (!trimmed || busy) return;
    const ok = await onJoin(trimmed);
    if (ok) saveProfileName(trimmed);
  }

  return (
    <form className="card form-card" onSubmit={handleSubmit}>
      <label className="field-label" htmlFor="inline-name">
        Your name
      </label>
      <input
        id="inline-name"
        className="input"
        value={name}
        onChange={(event) => setName(event.target.value)}
        placeholder="e.g. Trail Fox"
        maxLength={24}
        autoComplete="nickname"
        autoFocus
      />
      <p className="field-hint">Pick a name the other players will recognise on the leaderboard.</p>
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || !name.trim()}>
        {busy ? 'Joining the room…' : 'Join room'}
      </button>
    </form>
  );
}

function LobbyView({
  state,
  busy,
  onStart,
}: {
  state: RoomState;
  busy: string | null;
  onStart: () => Promise<boolean>;
}) {
  const { room, players, you } = state;
  const [copied, setCopied] = useState(false);

  async function copyText(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  function flashCopied() {
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  async function handleCopy() {
    if (await copyText(room.code)) flashCopied();
  }

  async function handleShare() {
    const url = `${window.location.origin}/join?code=${room.code}`;
    try {
      if (typeof navigator.share === 'function') {
        await navigator.share({
          title: 'TURMESTER',
          text: `Join my TURMESTER room with code ${room.code}!`,
          url,
        });
        return;
      }
    } catch {
      return; // share sheet dismissed
    }
    if (await copyText(url)) flashCopied();
  }

  return (
    <div className="stack">
      <section className="card code-card">
        <span className="label-soft">Room code</span>
        <div className="code-display" aria-label={`Room code ${room.code}`}>
          {room.code.split('').map((char, index) => (
            <span key={`${char}-${index}`} className="code-char" style={{ animationDelay: `${index * 80}ms` }}>
              {char}
            </span>
          ))}
        </div>
        <div className="code-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopy}>
            {copied ? 'Copied ✓' : 'Copy code'}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleShare}>
            Share invite
          </button>
        </div>
        <p className="code-hint">
          Friends tap <strong>Join with a code</strong> and type this in on their own phone.
        </p>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Players in this room</h2>
          <span className="pill">{players.length} joined</span>
        </div>
        <ul className="player-list">
          {players.map((player) => (
            <li key={player.id} className={`player-row${player.id === you?.id ? ' is-you' : ''}`}>
              <Avatar name={player.name} size={42} ring={player.id === you?.id} />
              <div className="player-meta">
                <span className="player-name">
                  {player.name}
                  {player.id === you?.id ? <em> (you)</em> : null}
                </span>
                <span className="player-sub">{player.isHost ? 'Room host' : 'Challenger'}</span>
              </div>
              {player.isHost ? <span className="pill pill--host">Host</span> : null}
            </li>
          ))}
        </ul>
      </section>

      <section className="card card--cta">
        {you?.isHost ? (
          <>
            <h2>Everyone ready?</h2>
            <p className="muted">
              Start round 1 whenever you like — friends can still join with the code, even mid-game.
            </p>
            <button
              type="button"
              className="btn btn-primary btn-lg btn-block"
              onClick={() => onStart()}
              disabled={busy === 'next'}
            >
              {busy === 'next' ? 'Game master is writing…' : 'Start first round'}
            </button>
          </>
        ) : (
          <>
            <div className="waiting-row">
              <span className="waiting-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span>Waiting for the host to start the first round…</span>
            </div>
            <p className="muted small">Keep this page open — the question appears here automatically.</p>
          </>
        )}
      </section>
    </div>
  );
}

function QuestionView({
  state,
  busy,
  onSubmit,
  onReveal,
}: {
  state: RoomState;
  busy: string | null;
  onSubmit: (answer: string) => Promise<boolean>;
  onReveal: () => Promise<boolean>;
}) {
  const { room, players, you, myAnswer } = state;
  const question = room.question;
  const [draft, setDraft] = useState('');
  const [hintOpen, setHintOpen] = useState(false);
  const draftKey = `turmester.draft.${room.code}.${room.roundNumber}`;
  const answeredCount = players.filter((player) => player.answered).length;
  const answered = Boolean(you?.answered);

  useEffect(() => {
    try {
      setDraft(localStorage.getItem(draftKey) ?? '');
    } catch {
      setDraft('');
    }
    setHintOpen(false);
  }, [draftKey]);

  useEffect(() => {
    if (answered) return;
    try {
      localStorage.setItem(draftKey, draft);
    } catch {
      /* ignore */
    }
  }, [draft, draftKey, answered]);

  if (!question) return <LoadingPanel label="The game master is preparing the challenge…" />;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const answer = draft.trim();
    if (!answer || busy === 'answer') return;
    const ok = await onSubmit(answer);
    if (ok) {
      try {
        localStorage.removeItem(draftKey);
      } catch {
        /* ignore */
      }
      setDraft('');
    }
  }

  return (
    <div className="stack">
      <Countdown startedAt={room.questionStartedAt} timeLimitSec={question.timeLimitSec} active={!answered} />

      <article className="card question-card">
        <div className="question-top">
          <span className="pill pill--category">{question.category}</span>
          <span className={`pill pill--difficulty pill--${question.difficulty}`}>{question.difficulty}</span>
          <span className="pill pill--source">
            {question.source === 'openai' ? 'AI generated' : 'Practice engine'}
          </span>
        </div>
        <h2 className="question-title">{question.title}</h2>
        <p className="question-prompt">{question.prompt}</p>
        {question.guidance ? (
          <div className="guidance">
            <span className="guidance-label">A top answer includes</span>
            <p>{question.guidance}</p>
          </div>
        ) : null}
        {question.hint ? (
          <div className="hint">
            <button
              type="button"
              className="hint-toggle"
              onClick={() => setHintOpen((open) => !open)}
              aria-expanded={hintOpen}
            >
              {hintOpen ? 'Hide hint' : 'Show hint'}
            </button>
            {hintOpen ? <p className="hint-text">{question.hint}</p> : null}
          </div>
        ) : null}
      </article>

      {answered ? (
        <section className="card card--locked">
          <div className="locked-head">
            <span className="check-badge" aria-hidden="true">
              ✓
            </span>
            <div>
              <h3>Answer locked in</h3>
              <p className="muted small">Your answer is waiting for the game master.</p>
            </div>
          </div>
          <blockquote className="answer-quote">{myAnswer?.answer}</blockquote>
          <div className="progress-row">
            <span>
              {answeredCount} of {players.length} players answered
            </span>
            <div className="progress-bar" aria-hidden="true">
              <div
                className="progress-fill"
                style={{ width: `${players.length ? (answeredCount / players.length) * 100 : 0}%` }}
              />
            </div>
          </div>
          {you?.isHost ? (
            <button
              type="button"
              className="btn btn-primary btn-block"
              onClick={() => onReveal()}
              disabled={busy === 'reveal'}
            >
              {busy === 'reveal' ? 'Scoring answers…' : 'Reveal answers & score now'}
            </button>
          ) : (
            <p className="waiting-line">
              <span className="waiting-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>{' '}
              Waiting for the others… scores appear automatically.
            </p>
          )}
        </section>
      ) : (
        <form className="card answer-form" onSubmit={handleSubmit}>
          <label className="field-label" htmlFor="answer">
            Your answer
          </label>
          <textarea
            id="answer"
            className="textarea"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Type your best answer… be specific and practical."
            rows={5}
            maxLength={1200}
          />
          <div className="field-foot">
            <span>{draft.trim().length} / 1200</span>
            <span>Submitting locks your answer for round {room.roundNumber}</span>
          </div>
          <button
            type="submit"
            className="btn btn-primary btn-lg btn-block"
            disabled={busy === 'answer' || !draft.trim()}
          >
            {busy === 'answer' ? 'Locking in…' : 'Submit answer'}
          </button>
          {you?.isHost ? (
            <button
              type="button"
              className="btn btn-ghost btn-block"
              onClick={() => onReveal()}
              disabled={busy === 'reveal'}
            >
              {busy === 'reveal' ? 'Scoring answers…' : 'Reveal & score everyone now'}
            </button>
          ) : null}
        </form>
      )}

      <section className="card">
        <div className="card-head">
          <h2>Who has answered</h2>
          <span className="pill">
            {answeredCount}/{players.length}
          </span>
        </div>
        <ul className="player-list player-list--compact">
          {players.map((player) => (
            <li key={player.id} className={`player-row${player.id === you?.id ? ' is-you' : ''}`}>
              <Avatar name={player.name} size={34} />
              <div className="player-meta">
                <span className="player-name">
                  {player.name}
                  {player.id === you?.id ? <em> (you)</em> : null}
                </span>
              </div>
              <span className={`pill ${player.answered ? 'pill--ok' : 'pill--wait'}`}>
                {player.answered ? 'Answered' : 'Thinking…'}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
