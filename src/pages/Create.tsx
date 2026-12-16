import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, saveCreds } from '../lib/api';
import { loadProfileName, saveProfileName } from '../lib/profile';
import { DIFFICULTY_MODES } from '../lib/customization';
import { TopBar } from '../components/TopBar';

export default function Create() {
  const navigate = useNavigate();
  const [name, setName] = useState(() => loadProfileName());
  const [difficulty, setDifficulty] = useState('adaptive');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.replace(/\s+/g, ' ').trim();
    if (!trimmed) {
      setError('Please enter your name.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.createRoom(trimmed, difficulty);
      saveProfileName(trimmed);
      saveCreds({ playerId: result.playerId, token: result.token, name: trimmed, code: result.code });
      navigate(`/room/${result.code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the room. Please try again.');
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar right={<Link to="/" className="btn btn-ghost btn-sm">Home</Link>} />
      <main className="container container--narrow page">
        <Link to="/" className="back-link">
          <span aria-hidden="true">←</span> Back to home
        </Link>
        <span className="eyebrow">Step 1 of 2</span>
        <h1 className="page-title">Create a game room</h1>
        <p className="page-lead">
          You become the host. We generate a 5-character code that friends type in to join from their own
          phones.
        </p>

        <form className="card form-card" onSubmit={handleSubmit} noValidate>
          <label className="field-label" htmlFor="host-name">
            Your name
          </label>
          <input
            id="host-name"
            className="input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Trail Fox"
            maxLength={24}
            autoComplete="nickname"
            autoFocus
          />
          <p className="field-hint">This is the name everyone sees above their explorer and on the live leaderboard.</p>

          <span className="field-label">Game master difficulty</span>
          <div className="difficulty-grid" role="radiogroup" aria-label="Difficulty mode">
            {DIFFICULTY_MODES.map((mode) => {
              const active = difficulty === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`difficulty-card${active ? ' is-selected' : ''}`}
                  onClick={() => setDifficulty(mode.id)}
                >
                  <strong>{mode.name}</strong>
                  <span>{mode.blurb}</span>
                </button>
              );
            })}
          </div>
          <p className="field-hint">
            Adaptive watches how the room scores each round and scales the next challenge up or down automatically.
          </p>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={busy || !name.trim()}>
            {busy ? 'Building your room…' : 'Create room & get code'}
          </button>
        </form>

        <section className="card info-card">
          <h2>What happens next</h2>
          <ul className="check-list">
            <li>You land in a shared 3D valley with a room code ready to share — explore while friends join.</li>
            <li>Friends tap “Join with a code”, enter it with their own name, and appear as explorers beside you.</li>
            <li>You start the round — the AI game master writes a unique challenge and lights a meeting ring in the world.</li>
            <li>Everyone types answers, the AI judges all of them 0–100 with feedback, and the podium updates live.</li>
            <li>Walk the trails for checkpoints and hidden treasures that unlock outfits and accessories.</li>
            <li>Hit “Start next round” for unlimited rounds, then end the game to crown the winner.</li>
          </ul>
        </section>

        <p className="muted small center">
          Already have a code? <Link to="/join" className="text-link">Join a room</Link>
        </p>
      </main>
    </>
  );
}
