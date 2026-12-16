import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useRoom, type UseRoom } from '../lib/useRoom';
import { loadProfileName, saveProfileName } from '../lib/profile';
import type { Creds } from '../lib/api';
import type { RoomState } from '../lib/types';
import { RoomScaffold } from '../components/RoomScaffold';
import { Avatar } from '../components/Avatar';
import { Countdown } from '../components/Countdown';
import { RevealView } from '../components/RevealView';
import { Podium } from '../components/Podium';
import { ErrorPanel, LoadingPanel } from '../components/Panels';
import { AdventureWorld } from '../world/AdventureWorld';
import { Joystick } from '../components/Joystick';
import { Minimap } from '../components/Minimap';
import { CustomizeSheet } from '../components/CustomizeSheet';
import type { SceneHandlers, ScenePlayer, WorldScene } from '../world/scene';
import { CHALLENGE_SPOTS } from '../world/model';
import { isSoundEnabled, setSoundEnabled, unlockAudio, sfx } from '../lib/audio';
import { COLLECTIBLES, COLLECT_TOTAL, DIFFICULTY_MODES } from '../lib/customization';

const SPOT_COUNT = CHALLENGE_SPOTS.length;

export default function GameRoom() {
  const params = useParams<{ code: string }>();
  const code = (params.code ?? '').toUpperCase();
  const room = useRoom(code);
  const { creds, state, loading, error, busy, join, refresh, clearError, leave } = room;

  if (!creds) {
    return (
      <RoomScaffold code={code} heading="Join this room" sub="Enter your name to jump into the adventure.">
        <JoinForm busy={busy === 'join'} onJoin={join} />
        {error ? (
          <p className="form-error" role="alert">
            {error}
          </p>
        ) : null}
      </RoomScaffold>
    );
  }

  if (loading && !state) {
    return (
      <RoomScaffold code={code} heading="Entering the valley…">
        <LoadingPanel />
      </RoomScaffold>
    );
  }

  if (!state) {
    return (
      <RoomScaffold code={code} heading="Room unavailable">
        <ErrorPanel message={error ?? 'We could not load this room.'} onRetry={() => refresh()} />
        <button type="button" className="btn btn-secondary" data-testid="rejoin-fresh" onClick={leave}>
          Rejoin with a new player name
        </button>
      </RoomScaffold>
    );
  }

  return <RoomExperience code={code} creds={creds} room={room} state={state} error={error} clearError={clearError} />;
}

/* ------------------------------------------------------------------ gate */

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
      <p className="field-hint">Pick a name the other explorers will recognise above their character.</p>
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || !name.trim()}>
        {busy ? 'Joining the room…' : 'Join room'}
      </button>
    </form>
  );
}

/* ------------------------------------------------------------ experience */

function RoomExperience({
  code,
  creds,
  room,
  state,
  error,
  clearError,
}: {
  code: string;
  creds: Creds;
  room: UseRoom;
  state: RoomState;
  error: string | null;
  clearError: () => void;
}) {
  const { busy, startNext, submitAnswer, revealNow, endGame, updateCharacter, collectItem, sendPresence, presenceRef } =
    room;
  const { room: info, you, players } = state;
  void code;
  const navigate = useNavigate();
  const sceneRef = useRef<WorldScene | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const [sound, setSound] = useState(() => isSoundEnabled());
  const [nearby, setNearby] = useState<string | null>(null);
  const [zone, setZone] = useState('Base Camp');
  const [pop, setPop] = useState<string | null>(null);
  const popTimer = useRef<number | undefined>(undefined);

  const flash = useCallback((text: string) => {
    setPop(text);
    if (popTimer.current) window.clearTimeout(popTimer.current);
    popTimer.current = window.setTimeout(() => setPop(null), 2800);
  }, []);

  useEffect(
    () => () => {
      if (popTimer.current) window.clearTimeout(popTimer.current);
    },
    [],
  );

  // Sound cues on room transitions.
  const statusRef = useRef(info.status);
  const roundRef = useRef(info.roundNumber);
  const isHostRef = useRef(Boolean(you?.isHost));
  isHostRef.current = Boolean(you?.isHost);

  useEffect(() => {
    const statusChanged = statusRef.current !== info.status;
    const roundChanged = roundRef.current !== info.roundNumber;
    if (!statusChanged && !roundChanged) return;
    statusRef.current = info.status;
    roundRef.current = info.roundNumber;
    if (info.status === 'question') {
      setPanelOpen(true);
      sfx.start();
    } else if (info.status === 'revealing') {
      sfx.reveal();
      if (isHostRef.current) setPanelOpen(true);
    }
  }, [info.status, info.roundNumber]);

  // Finale celebration.
  const endedRef = useRef(false);
  useEffect(() => {
    if (info.ended && !endedRef.current) {
      endedRef.current = true;
      setPanelOpen(false);
      setCustomizeOpen(false);
      setBoardOpen(false);
      sfx.win();
      const name = info.finalWinner?.name;
      sceneRef.current?.celebrate(name ? `${name} wins TURMESTER!` : 'Adventure complete!');
    }
    if (!info.ended) endedRef.current = false;
  }, [info.ended, info.finalWinner]);

  const objectiveIndex = info.status === 'lobby' ? null : Math.max(0, Math.min(SPOT_COUNT - 1, info.challengeLocation));
  const objectiveActive = info.status === 'question' && !info.ended;

  const self: ScenePlayer = {
    id: you?.id ?? creds.playerId,
    name: you?.name ?? creds.name,
    isHost: you?.isHost ?? false,
    character: you?.character ?? { outfit: 'ranger', accessory: 'hat' },
  };
  const worldPlayers: ScenePlayer[] = players.map((player) => ({
    id: player.id,
    name: player.name,
    isHost: player.isHost,
    character: player.character,
  }));
  const collected = you?.collectibles ?? [];

  const handlers: SceneHandlers = {
    onCollectRequest: async (itemId) => {
      const result = await collectItem(itemId);
      if (!result.ok) return false;
      if (result.newlyEarned) {
        sfx.collect();
        const def = COLLECTIBLES.find((item) => item.id === itemId);
        flash(`Treasure found: ${def?.icon ?? '🎁'} ${def?.name ?? 'Hidden treasure'}!`);
      }
      return true;
    },
    onCheckpoint: (cp) => {
      sfx.checkpoint();
      flash(`Checkpoint reached: ${cp.name}`);
    },
    onChallengeSpot: (index) => {
      if (info.status === 'question' || info.status === 'lobby') {
        setPanelOpen(true);
        if (index === info.challengeLocation) sfx.click();
      }
    },
    onNearby: (label) => setNearby(label),
    onZone: (name) => setZone(name),
    onMove: (sample) => sendPresence(sample),
  };

  const modalOpen = customizeOpen || boardOpen || (info.ended && Boolean(info.finalWinner));
  const inputEnabled = !panelOpen && !modalOpen;
  const answered = Boolean(you?.answered);

  // Release the joystick when controls get locked.
  useEffect(() => {
    if (!inputEnabled) sceneRef.current?.setJoystick(0, 0);
  }, [inputEnabled]);

  function toggleSound() {
    const next = !sound;
    unlockAudio();
    setSoundEnabled(next);
    setSound(next);
    if (next) sfx.click();
  }

  const difficultyMode = DIFFICULTY_MODES.find((mode) => mode.id === info.difficultyMode)?.name ?? 'Adaptive';
  const currentDiff = info.currentDifficulty
    ? info.currentDifficulty.charAt(0).toUpperCase() + info.currentDifficulty.slice(1)
    : 'Medium';
  const diffLabel = info.difficultyMode === 'adaptive' ? `Adaptive · ${currentDiff}` : `${difficultyMode} · ${currentDiff}`;

  const activeSpot = objectiveIndex !== null ? CHALLENGE_SPOTS[objectiveIndex] : null;
  const finalWinner = info.finalWinner;

  const openPanelLabel =
    info.status === 'question'
      ? answered
        ? 'Waiting for the room · open challenge'
        : 'Answer the challenge'
      : info.status === 'revealing'
        ? 'See round results'
        : 'Room panel';

  return (
    <div className="play" data-testid="play-view">
      <AdventureWorld
        self={self}
        players={worldPlayers}
        collected={collected}
        objective={objectiveIndex}
        objectiveActive={objectiveActive}
        inputEnabled={inputEnabled}
        presenceRef={presenceRef}
        handlers={handlers}
        sceneRef={sceneRef}
      />

      {/* Top HUD */}
      <header className="play-hud">
        <div className="hud-left">
          <button type="button" className="hud-btn hud-home" onClick={() => navigate('/')} aria-label="Back to home">
            ←
          </button>
          <div className="hud-badge">
            <span className="hud-label">Room</span>
            <strong className="hud-code">{info.code}</strong>
          </div>
          <div className="hud-badge hud-badge--round">
            <span className="hud-label">
              {info.status === 'lobby' ? 'Lobby' : info.status === 'question' ? `Round ${info.roundNumber}` : 'Results'}
            </span>
            <strong className="hud-diff">{diffLabel}</strong>
          </div>
          {info.status === 'question' && info.question ? (
            <TimerChip
              startedAt={info.questionStartedAt}
              timeLimitSec={info.question.timeLimitSec}
              answered={answered}
            />
          ) : null}
        </div>
        <div className="hud-right">
          <button
            type="button"
            className="hud-btn"
            onClick={toggleSound}
            aria-label={sound ? 'Turn sound effects off' : 'Turn sound effects on'}
            aria-pressed={sound}
            data-testid="sound-toggle"
          >
            {sound ? '🔊' : '🔇'}
          </button>
          <button
            type="button"
            className="hud-btn hud-btn--score"
            onClick={() => setBoardOpen(true)}
            aria-label="Open live leaderboard"
            data-testid="open-leaderboard"
          >
            🏆 <strong>{you?.score ?? 0}</strong>
          </button>
          <button
            type="button"
            className="hud-btn"
            onClick={() => setCustomizeOpen(true)}
            aria-label="Customize your explorer"
            disabled={!you || info.ended}
            data-testid="open-customize"
          >
            🎒
          </button>
        </div>
      </header>

      {/* Left column: minimap + location */}
      <aside className="play-left" aria-label="World info">
        <Minimap sceneRef={sceneRef} size={108} />
        <div className="world-chips">
          <span className="world-chip" data-testid="world-zone">
            📍 {zone}
          </span>
          <span className="world-chip world-chip--treasure">
            🎁 {collected.length}/{COLLECT_TOTAL}
          </span>
        </div>
        {nearby && !panelOpen ? (
          <div className="world-nearby" role="status" data-testid="world-nearby">
            {nearby}
          </div>
        ) : null}
      </aside>

      {/* Touch controls */}
      {inputEnabled ? (
        <>
          <Joystick onChange={(x, y) => sceneRef.current?.setJoystick(x, y)} />
          <div className="play-controls">
            <button
              type="button"
              className="round-btn round-btn--sm"
              onClick={() => sceneRef.current?.resetCamera()}
              aria-label="Reset camera"
            >
              🎥
            </button>
            <button
              type="button"
              className="round-btn round-btn--jump"
              onClick={() => sceneRef.current?.jump()}
              aria-label="Jump"
            >
              ⤒
            </button>
          </div>
          <p className="controls-hint">WASD / arrows move · Shift run · Space jump</p>
        </>
      ) : null}

      {/* Open-panel pill when exploring */}
      {!panelOpen && !info.ended ? (
        <button
          type="button"
          className={`open-panel${info.status === 'question' && !answered ? ' open-panel--urgent' : ''}${
            info.status === 'revealing' || (info.status === 'question' && answered) ? ' open-panel--pulse' : ''
          }`}
          onClick={() => setPanelOpen(true)}
          data-testid="open-panel"
        >
          {openPanelLabel}
        </button>
      ) : null}

      {/* Main game panel */}
      {panelOpen && !modalOpen ? (
        <section className="play-panel" aria-label="Game panel" data-testid="game-panel">
          <div className="sheet-grab" aria-hidden="true" />
          <header className="panel-head">
            <div className="panel-title">
              <span className="panel-sub">Room {info.code}</span>
              <strong>
                {info.status === 'lobby'
                  ? 'Waiting room'
                  : info.status === 'question'
                    ? `Round ${info.roundNumber} challenge`
                    : `Round ${info.roundNumber} results`}
              </strong>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setPanelOpen(false)}
              data-testid="explore-button"
            >
              Explore world
            </button>
          </header>
          {activeSpot && info.status !== 'lobby' ? (
            <div className="panel-spot">
              <span className="spot-pulse" aria-hidden="true" />
              {info.status === 'question'
                ? `Meet at ${activeSpot.name} · ${activeSpot.area} — the glowing ring in the world.`
                : `Round ${info.roundNumber} was held at ${activeSpot.name} · ${activeSpot.area}.`}
            </div>
          ) : null}
          <div className="panel-scroll">
            {info.status === 'lobby' ? (
              <LobbyView state={state} busy={busy} onStart={startNext} onCustomize={() => setCustomizeOpen(true)} />
            ) : info.status === 'question' ? (
              <QuestionView state={state} busy={busy} onSubmit={submitAnswer} onReveal={revealNow} />
            ) : (
              <RevealView
                state={state}
                busy={busy}
                onNext={startNext}
                onEnd={endGame}
                onCustomize={() => setCustomizeOpen(true)}
              />
            )}
          </div>
        </section>
      ) : null}

      {/* Error toast */}
      {error ? (
        <div className="toast toast--error play-toast" role="alert">
          <span>{error}</span>
          <button type="button" onClick={clearError} aria-label="Dismiss message">
            ×
          </button>
        </div>
      ) : null}

      {/* Collection / checkpoint pop */}
      {pop ? (
        <div className="pop-toast" role="status" data-testid="pop-toast">
          {pop}
        </div>
      ) : null}

      {/* Customize sheet */}
      {customizeOpen && you ? (
        <CustomizeSheet
          you={you}
          busy={busy}
          onClose={() => setCustomizeOpen(false)}
          onSave={async (outfit, accessory) => {
            const ok = await updateCharacter(outfit, accessory);
            if (ok) flash('New look equipped — everyone can see it!');
            return ok;
          }}
        />
      ) : null}

      {/* Leaderboard sheet */}
      {boardOpen ? (
        <LeaderboardSheet
          state={state}
          onClose={() => setBoardOpen(false)}
          onCustomize={
            you && !info.ended
              ? () => {
                  setBoardOpen(false);
                  setCustomizeOpen(true);
                }
              : undefined
          }
        />
      ) : null}

      {/* Final winner celebration */}
      {info.ended && finalWinner && !boardOpen && !customizeOpen ? (
        <FinaleOverlay state={state} onBoard={() => setBoardOpen(true)} onHome={() => navigate('/')} />
      ) : null}

    </div>
  );
}

/* -------------------------------------------------------------- timer chip */

function TimerChip({
  startedAt,
  timeLimitSec,
  answered,
}: {
  startedAt: string | null;
  timeLimitSec: number;
  answered: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 400);
    return () => clearInterval(id);
  }, []);
  if (!startedAt) return null;
  const start = new Date(startedAt).getTime();
  const total = Math.max(1, timeLimitSec * 1000);
  const remaining = Number.isFinite(start) ? Math.max(0, start + total - now) : total;
  const seconds = Math.ceil(remaining / 1000);
  const mm = Math.floor(seconds / 60);
  const ss = String(seconds % 60).padStart(2, '0');
  const urgent = remaining / total < 0.2;
  return (
    <span className={`hud-timer${urgent ? ' is-urgent' : ''}`} role="timer" aria-label="Time left" data-testid="hud-timer">
      ⏱ {remaining <= 0 ? '0:00' : `${mm}:${ss}`}
      {answered ? ' ✓' : ''}
    </span>
  );
}

/* --------------------------------------------------------------- lobby view */

function LobbyView({
  state,
  busy,
  onStart,
  onCustomize,
}: {
  state: RoomState;
  busy: string | null;
  onStart: () => Promise<boolean>;
  onCustomize: () => void;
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
          text: `Join my TURMESTER adventure room with code ${room.code}!`,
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
          Friends tap <strong>Join with a code</strong> and enter this on their own phone. Close this panel any time to
          explore the valley together while you wait.
        </p>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Explorers in this room</h2>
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
                <span className="player-sub">
                  {player.isHost ? 'Room host' : 'Challenger'} · {player.collectibles.length}/{COLLECT_TOTAL} treasures
                </span>
              </div>
              {player.isHost ? <span className="pill pill--host">Host</span> : null}
            </li>
          ))}
        </ul>
        {you ? (
          <button type="button" className="btn btn-ghost btn-block" onClick={onCustomize}>
            🎒 Customize your explorer
          </button>
        ) : null}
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
              data-testid="start-round"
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
            <p className="muted small">
              Keep this page open — the first challenge opens here and at the glowing ring in the world.
            </p>
          </>
        )}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------ question view */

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
      sfx.submit();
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
              {answeredCount} of {players.length} explorers answered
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
              Waiting for the others… scores appear automatically. Close this panel to keep exploring while you wait.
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
            data-testid="submit-answer"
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

/* -------------------------------------------------------- leaderboard sheet */

function LeaderboardSheet({
  state,
  onClose,
  onCustomize,
}: {
  state: RoomState;
  onClose: () => void;
  onCustomize?: () => void;
}) {
  const { leaderboard, you } = state;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const medals = ['🥇', '🥈', '🥉'];

  return (
    <div className="sheet-backdrop" role="presentation" onClick={onClose}>
      <section
        className="sheet board-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Live leaderboard"
        onClick={(event) => event.stopPropagation()}
        data-testid="leaderboard-sheet"
      >
        <div className="sheet-grab" aria-hidden="true" />
        <header className="sheet-head">
          <div>
            <span className="eyebrow">Live standings</span>
            <h2>Leaderboard</h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close leaderboard">
            ✕
          </button>
        </header>
        <div className="sheet-body">
          <div className="podium-wrap">
            <Podium leaders={leaderboard.slice(0, 3)} highlightId={you?.id} showConfetti={false} />
          </div>
          <ol className="board-list">
            {leaderboard.map((player, index) => (
              <li
                key={player.id}
                className={`board-row${player.id === you?.id ? ' is-you' : ''}${
                  index === 0 ? ' board-row--gold' : index === 1 ? ' board-row--silver' : index === 2 ? ' board-row--bronze' : ''
                }`}
                data-testid={`board-row-${index}`}
              >
                <span className="board-rank">{index < 3 ? medals[index] : index + 1}</span>
                <Avatar name={player.name} size={36} ring={player.id === you?.id} />
                <div className="player-meta">
                  <span className="player-name">
                    {player.name}
                    {player.id === you?.id ? <em> (you)</em> : null}
                  </span>
                  <span className="player-sub">
                    🏆 {player.roundsWon} won · 🎁 {player.collectibles.length}/{COLLECT_TOTAL}
                  </span>
                </div>
                <span className="board-score">{player.score}</span>
              </li>
            ))}
          </ol>
        </div>
        {onCustomize ? (
          <footer className="sheet-foot">
            <button type="button" className="btn btn-secondary btn-block" onClick={onCustomize}>
              🎒 Customize your explorer
            </button>
          </footer>
        ) : null}
      </section>
    </div>
  );
}

/* ---------------------------------------------------------- finale overlay */

function FinaleOverlay({
  state,
  onBoard,
  onHome,
}: {
  state: RoomState;
  onBoard: () => void;
  onHome: () => void;
}) {
  const { room, leaderboard, you } = state;
  const winner = room.finalWinner;
  const confetti = useMemo(
    () =>
      Array.from({ length: 30 }, (_, i) => ({
        left: `${(i * 37) % 100}%`,
        delay: `${(i % 10) * 0.22}s`,
        dur: `${2.6 + (i % 5) * 0.55}s`,
        color: ['#ffd76a', '#8df08a', '#ffffff', '#4fd1a5', '#f4a261'][i % 5],
        width: `${6 + (i % 4) * 2}px`,
      })),
    [],
  );
  const isWinner = winner && you ? winner.playerId === you.id : false;

  return (
    <div className="finale" role="dialog" aria-modal="true" aria-label="Final results" data-testid="finale">
      <div className="finale-confetti" aria-hidden="true">
        {confetti.map((bit, i) => (
          <i
            key={i}
            style={{
              left: bit.left,
              width: bit.width,
              height: `${8 + (i % 3) * 3}px`,
              background: bit.color,
              animationDelay: bit.delay,
              animationDuration: bit.dur,
            }}
          />
        ))}
      </div>
      <div className="finale-card">
        <span className="eyebrow">{isWinner ? 'You are the champion!' : 'Game over'}</span>
        <h2 className="finale-title">🏆 {winner?.name ?? 'Winner'} wins TURMESTER!</h2>
        {winner ? (
          <p className="finale-sub">
            {winner.score} points · {winner.roundsWon} {winner.roundsWon === 1 ? 'round' : 'rounds'} won ·{' '}
            {winner.roundsPlayed} {winner.roundsPlayed === 1 ? 'round' : 'rounds'} played · {winner.players}{' '}
            {winner.players === 1 ? 'explorer' : 'explorers'}
          </p>
        ) : null}
        <div className="podium-wrap">
          <Podium leaders={leaderboard.slice(0, 3)} highlightId={you?.id} showConfetti={false} />
        </div>
        <ol className="board-list board-list--compact">
          {leaderboard.map((player, index) => (
            <li key={player.id} className={`board-row${player.id === you?.id ? ' is-you' : ''}`}>
              <span className="board-rank">{index + 1}</span>
              <div className="player-meta">
                <span className="player-name">
                  {player.name}
                  {player.id === you?.id ? <em> (you)</em> : null}
                </span>
                <span className="player-sub">🏆 {player.roundsWon} rounds won</span>
              </div>
              <span className="board-score">{player.score}</span>
            </li>
          ))}
        </ol>
        <div className="finale-actions">
          <button type="button" className="btn btn-secondary btn-block" onClick={onBoard}>
            Full leaderboard
          </button>
          <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onHome}>
            Back to home
          </button>
        </div>
      </div>
    </div>
  );
}
