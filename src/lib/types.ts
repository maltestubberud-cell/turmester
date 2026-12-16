export type RoomStatus = 'lobby' | 'question' | 'revealing';
export type OutfitId = 'ranger' | 'sunset' | 'lake' | 'trailblazer' | 'captain' | 'summit';
export type AccessoryId = 'none' | 'hat' | 'pack' | 'lantern' | 'scarf' | 'crown';
export type CharacterAnim = 'idle' | 'walk' | 'run' | 'jump';

export interface CharacterLook {
  outfit: OutfitId;
  accessory: AccessoryId;
}

export interface UnlockedLooks {
  outfits: OutfitId[];
  accessories: AccessoryId[];
}

export interface Presence {
  x: number;
  y: number;
  z: number;
  heading: number;
  anim: CharacterAnim;
  online: boolean;
  at: number | null;
}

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
  difficultyMode: string;
  currentDifficulty: string;
  challengeLocation: number;
  ended: boolean;
  endedAt: string | null;
  finalWinner: {
    playerId: string;
    name: string;
    score: number;
    roundsWon: number;
    players: number;
    roundsPlayed: number;
  } | null;
  createdAt: string;
}

export interface PlayerView {
  id: string;
  name: string;
  score: number;
  roundsPlayed: number;
  roundsWon: number;
  isHost: boolean;
  answered: boolean;
  rank?: number;
  character: CharacterLook;
  collectibles: string[];
  unlocked: UnlockedLooks;
  presence: Presence;
}

export interface RevealAnswer {
  playerId: string;
  name: string;
  answer: string;
  score: number;
  feedback: string;
  winner?: boolean;
}

export interface RevealInfo {
  roundNumber: number;
  scoringSource: string;
  winners: string[];
  category: string | null;
  difficulty: string | null;
  guidance: string | null;
  nextDifficulty: string;
  answers: RevealAnswer[];
}

export interface YouView {
  id: string;
  name: string;
  isHost: boolean;
  score: number;
  roundsPlayed: number;
  roundsWon: number;
  answered: boolean;
  rank?: number;
  character: CharacterLook;
  collectibles: string[];
  unlocked: UnlockedLooks;
  presence: Presence;
}

export interface RoomState {
  room: RoomInfo;
  you: YouView | null;
  players: PlayerView[];
  leaderboard: PlayerView[];
  myAnswer: { answer: string; score: number | null; feedback: string | null } | null;
  reveal: RevealInfo | null;
  mode: ModeInfo;
}

export interface ModeInfo {
  ok?: boolean;
  ai: boolean;
  aiModel?: string | null;
  store: string;
  warnings: string[];
}
