import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, saveCreds } from '../lib/api';
import { loadProfileName, saveProfileName } from '../lib/profile';
import { TopBar } from '../components/TopBar';

function cleanCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export default function Join() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [code, setCode] = useState(() => cleanCode(searchParams.get('code') ?? ''));
  const [name, setName] = useState(() => loadProfileName());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.replace(/\s+/g, ' ').trim();
    const trimmedCode = cleanCode(code);
    if (trimmedCode.length < 5) {
      setError('Enter the full 5-character room code.');
      return;
    }
    if (!trimmedName) {
      setError('Please enter your name.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await api.joinRoom(trimmedCode, trimmedName);
      saveProfileName(trimmedName);
      saveCreds({
        playerId: result.playerId,
        token: result.token,
        name: trimmedName,
        code: result.code,
      });
      navigate(`/room/${result.code}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not join the room. Check the code and try again.');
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
        <span className="eyebrow">Step 2 of 2</span>
        <h1 className="page-title">Join a room</h1>
        <p className="page-lead">Ask the host for the 5-character room code, enter your name, and you are in.</p>

        <form className="card form-card" onSubmit={handleSubmit} noValidate>
          <label className="field-label" htmlFor="room-code">
            Room code
          </label>
          <input
            id="room-code"
            className="input input--code"
            value={code}
            onChange={(event) => setCode(cleanCode(event.target.value))}
            placeholder="ABCDE"
            maxLength={6}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            autoFocus={code.length < 5}
          />
          <label className="field-label" htmlFor="player-name">
            Your name
          </label>
          <input
            id="player-name"
            className="input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="e.g. Ridge Runner"
            maxLength={24}
            autoComplete="nickname"
            autoFocus={code.length >= 5}
          />
          <p className="field-hint">Your name must be unique inside the room.</p>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            className="btn btn-primary btn-lg btn-block"
            disabled={busy || !name.trim() || cleanCode(code).length < 5}
          >
            {busy ? 'Joining the room…' : 'Join game'}
          </button>
        </form>

        <p className="muted small center">
          No code yet? <Link to="/create" className="text-link">Create your own room</Link>
        </p>
      </main>
    </>
  );
}
