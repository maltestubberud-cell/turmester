import { useCallback, useEffect, useRef, useState } from 'react';
import { api, loadCreds, saveCreds, type Creds } from './api';
import type { RoomState } from './types';

const POLL_MS = 1400;

export interface UseRoom {
  code: string;
  creds: Creds | null;
  state: RoomState | null;
  loading: boolean;
  error: string | null;
  busy: string | null;
  join: (name: string) => Promise<boolean>;
  startNext: () => Promise<boolean>;
  submitAnswer: (answer: string) => Promise<boolean>;
  revealNow: () => Promise<boolean>;
  refresh: () => Promise<void>;
  clearError: () => void;
}

/**
 * Live room hook: polls room state on a short cadence (the server is the source of truth),
 * and performs host/player actions with optimistic feedback.
 */
export function useRoom(rawCode: string): UseRoom {
  const code = rawCode.trim().toUpperCase();
  const [creds, setCreds] = useState<Creds | null>(() => (code ? loadCreds(code) : null));
  const [state, setState] = useState<RoomState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const credsRef = useRef<Creds | null>(creds);
  credsRef.current = creds;

  // Switching rooms (different route code) reloads stored credentials.
  useEffect(() => {
    if (!code) {
      setCreds(null);
      setState(null);
      setError('Missing room code.');
      setLoading(false);
      return;
    }
    setCreds((prev) => (prev && prev.code === code ? prev : loadCreds(code)));
    setState(null);
    setError(null);
    setLoading(true);
  }, [code]);

  const refresh = useCallback(async () => {
    const current = credsRef.current;
    if (!current) return;
    try {
      setState(await api.state(current));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reach the game server.');
    }
  }, []);

  useEffect(() => {
    const current = creds;
    if (!current || current.code !== code) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      try {
        const next = await api.state(current);
        if (cancelled) return;
        setState(next);
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Could not reach the game server.');
        // A room that no longer exists will not come back; stop hammering the server.
        if (err instanceof Error && 'status' in err && (err as { status?: number }).status === 404) {
          setLoading(false);
          return;
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
      if (!cancelled) timer = setTimeout(tick, POLL_MS);
    };

    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [creds, code]);

  const runAction = useCallback(
    async (label: string, action: (current: Creds) => Promise<RoomState>) => {
      const current = credsRef.current;
      if (!current) return false;
      setBusy(label);
      try {
        setState(await action(current));
        setError(null);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
        return false;
      } finally {
        setBusy(null);
      }
    },
    [],
  );

  const join = useCallback(
    async (name: string) => {
      const trimmed = name.trim();
      if (!trimmed) {
        setError('Please enter your name.');
        return false;
      }
      setBusy('join');
      try {
        const result = await api.joinRoom(code, trimmed);
        const nextCreds: Creds = {
          playerId: result.playerId,
          token: result.token,
          name: trimmed,
          code: result.code,
        };
        saveCreds(nextCreds);
        setCreds(nextCreds);
        setState(result.state);
        setError(null);
        setLoading(false);
        return true;
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not join the room.');
        return false;
      } finally {
        setBusy(null);
      }
    },
    [code],
  );

  const startNext = useCallback(() => runAction('next', (c) => api.nextRound(c)), [runAction]);
  const submitAnswer = useCallback(
    (answer: string) => runAction('answer', (c) => api.submitAnswer(c, answer)),
    [runAction],
  );
  const revealNow = useCallback(() => runAction('reveal', (c) => api.reveal(c)), [runAction]);
  const clearError = useCallback(() => setError(null), []);

  return { code, creds, state, loading, error, busy, join, startNext, submitAnswer, revealNow, refresh, clearError };
}
