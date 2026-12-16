import type { AccessoryId, CharacterLook, OutfitId, UnlockedLooks } from './types';

/** Mirrors server/catalog.js — keep the two in sync. */
export const OUTFITS: { id: OutfitId; name: string; colors: { jacket: string; pants: string; pack: string }; hint: string }[] = [
  { id: 'ranger', name: 'Forest Ranger', colors: { jacket: '#2f7d4f', pants: '#243b2c', pack: '#8a6a45' }, hint: 'Unlocked from the start' },
  { id: 'sunset', name: 'Sunset Hiker', colors: { jacket: '#d97736', pants: '#3b2f2a', pack: '#5b8c4b' }, hint: 'Unlocked from the start' },
  { id: 'lake', name: 'Lake Scout', colors: { jacket: '#2f8fb0', pants: '#1f3340', pack: '#c9a227' }, hint: 'Unlocked from the start' },
  { id: 'trailblazer', name: 'Trailblazer', colors: { jacket: '#8b5cf6', pants: '#2b2140', pack: '#f59e0b' }, hint: 'Win your first round' },
  { id: 'captain', name: 'Camp Captain', colors: { jacket: '#c0264f', pants: '#33202a', pack: '#1f8a70' }, hint: 'Win 3 rounds' },
  { id: 'summit', name: 'Summit Legend', colors: { jacket: '#e8b923', pants: '#2a2a2a', pack: '#3b82f6' }, hint: 'Reach 500 total points' },
];

export const ACCESSORIES: { id: AccessoryId; name: string; hint: string }[] = [
  { id: 'none', name: 'No accessory', hint: 'Unlocked from the start' },
  { id: 'hat', name: 'Explorer hat', hint: 'Unlocked from the start' },
  { id: 'pack', name: 'Backpack', hint: 'Unlocked from the start' },
  { id: 'lantern', name: 'Trail lantern', hint: 'Reach 150 total points' },
  { id: 'scarf', name: 'Adventure scarf', hint: 'Win your first round' },
  { id: 'crown', name: 'Summit crown', hint: 'Win 3 rounds or find 6 treasures' },
];

export const DIFFICULTY_MODES: { id: string; name: string; blurb: string }[] = [
  { id: 'adaptive', name: 'Adaptive', blurb: 'The game master raises or lowers the difficulty as the room scores.' },
  { id: 'easy', name: 'Easy', blurb: 'Gentle warm-up challenges for every round.' },
  { id: 'medium', name: 'Medium', blurb: 'A balanced challenge with room to shine.' },
  { id: 'hard', name: 'Hard', blurb: 'Tough expert-level challenges for trail veterans.' },
];

export interface CollectibleDef {
  id: string;
  name: string;
  icon: string;
  x: number;
  z: number;
  area: string;
}

/** Twelve hidden forest treasures placed around the 3D world. */
export const COLLECTIBLES: CollectibleDef[] = [
  { id: 'c1', name: 'Trail Coin', icon: '🪙', x: 6, z: -9, area: 'Camp trail' },
  { id: 'c2', name: 'Crystal Drop', icon: '💧', x: -11, z: -14, area: 'Lake shore' },
  { id: 'c3', name: 'Oak Acorn', icon: '🌰', x: 15, z: -20, area: 'North woods' },
  { id: 'c4', name: 'Pine Cone', icon: '🌲', x: -22, z: -8, area: 'West grove' },
  { id: 'c5', name: 'Old Compass', icon: '🧭', x: 24, z: -6, area: 'East ridge trail' },
  { id: 'c6', name: 'Totem Feather', icon: '🪶', x: 40, z: -14, area: 'Summit trail' },
  { id: 'c7', name: 'River Stone', icon: '🪨', x: 3, z: -40, area: 'Bridge crossing' },
  { id: 'c8', name: 'Golden Leaf', icon: '🍁', x: 27, z: -68, area: 'Mountain pass' },
  { id: 'c9', name: 'Summit Star', icon: '⭐', x: 45, z: -34, area: 'Summit peak' },
  { id: 'c10', name: 'Camp Ember', icon: '🔥', x: -8, z: 8, area: 'Campsite' },
  { id: 'c11', name: 'Hawk Egg', icon: '🥚', x: 19, z: -45, area: 'Ridge viewpoint' },
  { id: 'c12', name: 'Harbor Pearl', icon: '🐚', x: -31, z: -42, area: 'Cove lookout' },
];

export const COLLECT_TOTAL = COLLECTIBLES.length;

export function computeUnlocked(score: number, roundsWon: number, collectedCount: number): UnlockedLooks {
  const outfits: OutfitId[] = ['ranger', 'sunset', 'lake'];
  if (roundsWon >= 1) outfits.push('trailblazer');
  if (roundsWon >= 3) outfits.push('captain');
  if (score >= 500) outfits.push('summit');

  const accessories: AccessoryId[] = ['none', 'hat', 'pack'];
  if (score >= 150) accessories.push('lantern');
  if (roundsWon >= 1) accessories.push('scarf');
  if (roundsWon >= 3 || collectedCount >= 6) accessories.push('crown');
  return { outfits, accessories };
}

export function outfitById(id: string): OutfitId {
  return (OUTFITS.find((o) => o.id === id)?.id ?? 'ranger') as OutfitId;
}

export function outfitColors(id: string): { jacket: string; pants: string; pack: string } {
  return (OUTFITS.find((o) => o.id === id) ?? OUTFITS[0]).colors;
}

export function sanitizeLook(look: Partial<CharacterLook> | null | undefined): CharacterLook {
  const outfit = OUTFITS.some((o) => o.id === look?.outfit) ? (look!.outfit as OutfitId) : 'ranger';
  const accessory = ACCESSORIES.some((a) => a.id === look?.accessory) ? (look!.accessory as AccessoryId) : 'none';
  return { outfit, accessory };
}

/** Client-side fallback for unlock previews when the server has not sent `unlocked` yet. */
export function previewUnlocked(player: { score?: number; roundsWon?: number; collectibles?: string[] }): UnlockedLooks {
  return computeUnlocked(Number(player.score) || 0, Number(player.roundsWon) || 0, player.collectibles?.length || 0);
}
