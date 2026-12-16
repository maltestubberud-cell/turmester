export type RoomStatus = 'lobby' | 'question' | 'revealing';

export interface Challenge {
  category: string;
  title: string;
  prompt: string;
  hint: string;
  guidance: string;
  difficulty: string;
  timeLimitSec: number;
  source?: string;
}

export interface RoomInfo {
  code: string;
  status: RoomStatus;
  roundNumber: number;
  category: string | null;
  hostPlayerId: string | null;
  question: Challenge | null;
  questionStartedAt: string | null;
  scoringSource: string | null;
  createdAt: string;
}

export interface PlayerView {
  id: string;
  name: string;
  score: number;
  roundsPlayed: number;
  isHost: boolean;
  answered: boolean;
}

export interface RevealAnswer {
  playerId: string;
  name: string;
  answer: string;
  score: number;
  feedback: string;
}

export interface RoomState {
  room: RoomInfo;
  you: {
    id: string;
    name: string;
    isHost: boolean;
    score: number;
    roundsPlayed: number;
    answered: boolean;
  } | null;
  players: PlayerView[];
  leaderboard: PlayerView[];
  myAnswer: { answer: string; score: number | null; feedback: string | null } | null;
  reveal: { roundNumber: number; scoringSource: string; answers: RevealAnswer[] } | null;
  mode: ModeInfo;
}

export interface ModeInfo {
  ok?: boolean;
  ai: boolean;
  aiModel?: string | null;
  store: string;
  warnings: string[];
}
