import type {
  AccessoryId,
  CharacterAnim,
  ModeInfo,
  OutfitId,
  Presence,
  RoomState,
  YouView,
} from './types';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export interface Creds {
  playerId: string;
  token: string;
  name: string;
  code: string;
}

export interface RoomCredentialsResponse {
  code: string;
  playerId: string;
  token: string;
  state: RoomState;
}

export interface PresencePlayer {
  id: string;
  presence: Presence;
}

export interface PresenceResponse {
  room: { status: string; roundNumber: number; ended: boolean; challengeLocation: number };
  players: PresencePlayer[];
  serverTime: number;
}

const credsKey = (code: string) => `turmester.player.${code.trim().toUpperCase()}`;
const LAST_ROOM_KEY = 'turmester.lastRoom';

export function loadCreds(code: string): Creds | null {
  try {
    const raw = localStorage.getItem(credsKey(code));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Creds>;
    if (!parsed || typeof parsed.playerId !== 'string' || typeof parsed.token !== 'string') return null;
    return {
      playerId: parsed.playerId,
      token: parsed.token,
      name: typeof parsed.name === 'string' ? parsed.name : 'Player',
      code: parsed.code?.toUpperCase() || code.toUpperCase(),
    };
  } catch {
    return null;
  }
}

export function saveCreds(creds: Creds): void {
  try {
    localStorage.setItem(credsKey(creds.code), JSON.stringify(creds));
    localStorage.setItem(LAST_ROOM_KEY, creds.code);
  } catch {
    /* storage may be unavailable in private mode; the session still works in memory */
  }
}

export function clearCreds(code: string): void {
  try {
    localStorage.removeItem(credsKey(code));
    const last = localStorage.getItem(LAST_ROOM_KEY);
    if (last === code.toUpperCase()) localStorage.removeItem(LAST_ROOM_KEY);
  } catch {
    /* ignore */
  }
}

export function loadLastRoom(): string | null {
  try {
    const code = localStorage.getItem(LAST_ROOM_KEY);
    return code && /^[A-Z0-9]{5}$/.test(code) ? code : null;
  } catch {
    return null;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError('Network problem — check your connection and try again.', 0);
  }
  const text = await response.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = {};
    }
  }
  if (!response.ok) {
    const message =
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (${response.status})`;
    throw new ApiError(message, response.status);
  }
  return data as T;
}

function authHeaders(creds: Creds): Record<string, string> {
  return { 'x-player-id': creds.playerId, 'x-player-token': creds.token };
}

function jsonHeaders(creds?: Creds): Record<string, string> {
  return { 'content-type': 'application/json', ...(creds ? authHeaders(creds) : {}) };
}

const roomPath = (code: string) => `/api/rooms/${encodeURIComponent(code.trim().toUpperCase())}`;

export const api = {
  mode: () => request<ModeInfo>('/api/health'),
  createRoom: (name: string, difficultyMode = 'adaptive') =>
    request<RoomCredentialsResponse>('/api/rooms', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ name, difficultyMode }),
    }),
  joinRoom: (code: string, name: string) =>
    request<RoomCredentialsResponse>(`${roomPath(code)}/join`, {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify({ name }),
    }),
  state: (creds: Creds) =>
    request<RoomState>(`${roomPath(creds.code)}/state`, {
      headers: authHeaders(creds),
      cache: 'no-store',
    }),
  nextRound: (creds: Creds) =>
    request<RoomState>(`${roomPath(creds.code)}/rounds/next`, {
      method: 'POST',
      headers: authHeaders(creds),
    }),
  submitAnswer: (creds: Creds, answer: string) =>
    request<RoomState>(`${roomPath(creds.code)}/answer`, {
      method: 'POST',
      headers: jsonHeaders(creds),
      body: JSON.stringify({ answer }),
    }),
  reveal: (creds: Creds) =>
    request<RoomState>(`${roomPath(creds.code)}/reveal`, {
      method: 'POST',
      headers: authHeaders(creds),
    }),
  endGame: (creds: Creds) =>
    request<RoomState>(`${roomPath(creds.code)}/end`, {
      method: 'POST',
      headers: authHeaders(creds),
    }),
  setCharacter: (creds: Creds, outfit: OutfitId, accessory: AccessoryId) =>
    request<RoomState>(`${roomPath(creds.code)}/character`, {
      method: 'POST',
      headers: jsonHeaders(creds),
      body: JSON.stringify({ outfit, accessory }),
    }),
  collect: (creds: Creds, itemId: string) =>
    request<RoomState & { collected: string; newlyEarned: boolean; you: YouView }>(
      `${roomPath(creds.code)}/collect`,
      {
        method: 'POST',
        headers: jsonHeaders(creds),
        body: JSON.stringify({ itemId }),
      },
    ),
  sendPresence: (
    creds: Creds,
    body: { x: number; y: number; z: number; heading: number; anim: CharacterAnim },
  ) =>
    request<PresenceResponse>(`${roomPath(creds.code)}/presence`, {
      method: 'POST',
      headers: jsonHeaders(creds),
      body: JSON.stringify(body),
    }),
  getPresence: (creds: Creds) =>
    request<PresenceResponse>(`${roomPath(creds.code)}/presence`, {
      headers: authHeaders(creds),
      cache: 'no-store',
    }),
};
