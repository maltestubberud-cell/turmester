import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { api, clearCreds, loadCreds, saveCreds, type Creds } from './api';
import type { AccessoryId, CharacterAnim, OutfitId, Presence, RoomState, YouView } from './types';

const POLL_MS = 1400;
const PRESENCE_POLL_MS = 420;
const PRESENCE_SEND_MS = 160;

export interface PresenceSample {
  x: number;
  y: number;
  z: number;
  heading: number;
  anim: CharacterAnim;
}

export interface CollectResult {
  ok: boolean;
  newlyEarned?: boolean;
  error?: string;
}

export interface UseRoom {
  code: string;
  creds: Creds | null;
  state: RoomState | null;
  loading: boolean;
  error: string | null;
  busy: string | null;
  presenceRef: MutableRefObject<Record<string, Presence>>;
  join: (name: string) => Promise<boolean>;
  startNext: () => Promise<boolean>;
  submitAnswer: (answer: string) => Promise<boolean>;
  revealNow: () => Promise<boolean>;
  endGame: () => Promise<boolean>;
  updateCharacter: (outfit: OutfitId, accessory: AccessoryId) => Promise<boolean>;
  collectItem: (itemId: string) => Promise<CollectResult>;
  sendPresence: (sample: PresenceSample) => void;
  refresh: () => Promise<void>;
  clearError: () => void;
  /** Forget stored credentials for this room (rejoin fresh or leave a dead room). */
  leave: () => void;
}

/**
 * Live room hook: polls room state on a short cadence (the server is the source of truth),
 * pushes and pulls lightweight character presence for the shared 3D world, and performs
 * host/player actions with optimistic feedback.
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
  const presenceRef = useRef<Record<string, Presence>>({});
  const latestPresence = useRef<PresenceSample | null>(null);
  const sendingPresence = useRef(false);
  const lastPresenceSent = useRef(0);

  const mergePresence = useCallback((rows: { id: string; presence: Presence }[]) => {
    const map = presenceRef.current;
    for (const row of rows) {
      const previous = map[row.id];
      // Do not overwrite a fresher local sample with an older poll result.
      if (previous && (previous.at ?? 0) > (row.presence.at ?? 0) && previous.online && row.presence.online) {
        continue;
      }
      map[row.id] = row.presence;
    }
  }, []);

  // Switching rooms (different route code) reloads stored credentials.
  useEffect(() => {
    if (!code) {
      setCreds(null);
      setState(null);
      setError('Missing room code.');
      setLoading(false);
      return;
    }
    presenceRef.current = {};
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
        mergePresence(next.players.map((p) => ({ id: p.id, presence: p.presence })));
        setError(null);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Could not reach the game server.');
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
  }, [creds, code, mergePresence]);

  // Fast presence poll while in a room: keeps other explorers smooth between full state polls.
  const hasCreds = Boolean(creds);
  useEffect(() => {
    const current = credsRef.current;
    if (!hasCreds || !current) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      try {
        const next = await api.getPresence(current);
        if (!cancelled) {
          // Keep our own entry from the server ping fresh so the scene does not jump locally.
          mergePresence(next.players.filter((p) => p.id !== current.playerId));
        }
      } catch {
        /* transient network hiccups are retried on the next tick */
      }
      if (!cancelled) timer = setTimeout(tick, PRESENCE_POLL_MS);
    };

    timer = setTimeout(tick, PRESENCE_POLL_MS);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [hasCreds, code, mergePresence]);

  const flushPresence = useCallback(async () => {
    const current = credsRef.current;
    const sample = latestPresence.current;
    if (!current || !sample || sendingPresence.current) return;
    sendingPresence.current = true;
    lastPresenceSent.current = Date.now();
    try {
      const result = await api.sendPresence(current, sample);
      const map = presenceRef.current;
      for (const row of result.players) {
        if (row.id === current.playerId) continue;
        const previous = map[row.id];
        if (previous && previous.online && (previous.at ?? 0) > (row.presence.at ?? 0)) continue;
        map[row.id] = row.presence;
      }
    } catch {
      /* do not surface presence hiccups as game errors; the next sample retries */
    } finally {
      sendingPresence.current = false;
    }
  }, []);

  const sendPresence = useCallback(
    (sample: PresenceSample) => {
      latestPresence.current = sample;
      const map = presenceRef.current;
      const current = credsRef.current;
      if (current) {
        map[current.playerId] = { ...sample, online: true, at: Date.now() };
      }
      if (Date.now() - lastPresenceSent.current >= PRESENCE_SEND_MS) {
        void flushPresence();
      }
    },
    [flushPresence],
  );

  useEffect(() => {
    const current = credsRef.current;
    if (!current) return undefined;
    const id = setInterval(() => {
      if (latestPresence.current && Date.now() - lastPresenceSent.current >= PRESENCE_SEND_MS) {
        void flushPresence();
      }
    }, PRESENCE_SEND_MS);
    return () => clearInterval(id);
  }, [hasCreds, flushPresence]);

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
        mergePresence(result.state.players.map((p) => ({ id: p.id, presence: p.presence })));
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
    [code, mergePresence],
  );

  const startNext = useCallback(() => runAction('next', (c) => api.nextRound(c)), [runAction]);
  const submitAnswer = useCallback(
    (answer: string) => runAction('answer', (c) => api.submitAnswer(c, answer)),
    [runAction],
  );
  const revealNow = useCallback(() => runAction('reveal', (c) => api.reveal(c)), [runAction]);
  const endGame = useCallback(() => runAction('end', (c) => api.endGame(c)), [runAction]);
  const updateCharacter = useCallback(
    (outfit: OutfitId, accessory: AccessoryId) => runAction('character', (c) => api.setCharacter(c, outfit, accessory)),
    [runAction],
  );

  const collectItem = useCallback(async (itemId: string): Promise<CollectResult> => {
    const current = credsRef.current;
    if (!current) return { ok: false, error: 'Not in a room.' };
    try {
      const result = await api.collect(current, itemId);
      setState(result);
      setError(null);
      return { ok: true, newlyEarned: result.newlyEarned };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Could not pick that up.' };
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  // Drop stale credentials (room ended, server restarted) so the player is never trapped on the
  // unavailable screen — they land on the join form and can rejoin fresh or pick another room.
  const leave = useCallback(() => {
    const current = credsRef.current;
    if (current) clearCreds(current.code);
    setCreds(null);
    setState(null);
    setError(null);
    setBusy(null);
    setLoading(false);
  }, []);

  return {
    code,
    creds,
    state,
    loading,
    error,
    busy,
    presenceRef,
    join,
    startNext,
    submitAnswer,
    revealNow,
    endGame,
    updateCharacter,
    collectItem,
    sendPresence,
    refresh,
    clearError,
    leave,
  };
}

export type { YouView };
