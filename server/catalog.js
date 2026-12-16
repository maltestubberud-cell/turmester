/**
 * Shared game rules for TURMESTER: categories, difficulty ladder, unlockables and
 * the collectible / challenge-location ids used by the 3D world and the server.
 */

export const CATEGORIES = [
  'Nature',
  'Geography',
  'General knowledge',
  'Creativity',
  'Outdoor activities',
  'Wilderness skills',
];

export const DIFFICULTIES = ['easy', 'medium', 'hard'];
export const DIFFICULTY_MODES = ['adaptive', ...DIFFICULTIES];

export const CHALLENGE_LOCATIONS = 5;
export const COLLECTIBLE_IDS = [
  'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11', 'c12',
];

export const BASE_OUTFITS = ['ranger', 'sunset', 'lake'];
export const BASE_ACCESSORIES = ['none', 'hat', 'pack'];
export const OUTFITS = [...BASE_OUTFITS, 'trailblazer', 'captain', 'summit'];
export const ACCESSORIES = [...BASE_ACCESSORIES, 'lantern', 'scarf', 'crown'];

export function defaultCharacter() {
  return { outfit: 'ranger', accessory: 'hat' };
}

/** Which outfits and accessories a player has earned so far. */
export function computeUnlocked(player = {}) {
  const score = Number(player?.score) || 0;
  const roundsWon = Number(player?.roundsWon) || 0;
  const collected = Array.isArray(player?.collectibles) ? player.collectibles.length : 0;

  const outfits = [...BASE_OUTFITS];
  if (roundsWon >= 1) outfits.push('trailblazer');
  if (roundsWon >= 3) outfits.push('captain');
  if (score >= 500) outfits.push('summit');

  const accessories = [...BASE_ACCESSORIES];
  if (score >= 150) accessories.push('lantern');
  if (roundsWon >= 1) accessories.push('scarf');
  if (roundsWon >= 3 || collected >= 6) accessories.push('crown');

  return { outfits, accessories };
}

/** Coerce anything stored/requested into a valid, unlocked character. */
export function normalizeCharacter(character, unlocked = null) {
  const allowed = unlocked || computeUnlocked({});
  const outfit = allowed.outfits.includes(character?.outfit) ? character.outfit : 'ranger';
  const accessory = allowed.accessories.includes(character?.accessory) ? character.accessory : 'none';
  return { outfit, accessory };
}

/** Rotate through the least-used categories so every round feels different. */
export function pickCategory(used = []) {
  const list = Array.isArray(used) ? used : [];
  const counts = CATEGORIES.map((category) => list.filter((entry) => entry === category).length);
  const min = Math.min(...counts);
  return CATEGORIES[counts.indexOf(min)];
}

/** Adaptive difficulty: climbs after strong rounds, drops after hard ones. */
export function nextDifficultyFor(current = 'medium', average = null) {
  const start = Math.max(0, DIFFICULTIES.indexOf(current));
  const avg = Number(average);
  if (average === null || average === undefined || !Number.isFinite(avg)) return DIFFICULTIES[start];
  let index = start;
  if (avg >= 75) index += 1;
  else if (avg <= 45) index -= 1;
  return DIFFICULTIES[Math.max(0, Math.min(DIFFICULTIES.length - 1, index))];
}

/** Challenge locations in the 3D world are used round by round. */
export function locationForRound(roundNumber) {
  return (Math.max(1, Number(roundNumber) || 1) - 1) % CHALLENGE_LOCATIONS;
}

/** Spawn ring around the campfire at the world origin (0, 0). */
export function spawnPosition(index = 0, total = 1) {
  const count = Math.max(1, Number(total) || 1);
  if (count === 1) return { x: 0, y: 0, z: 4.2 };
  const angle = (Number(index) || 0) / count * Math.PI * 2;
  const radius = 3.6;
  return {
    x: Number((Math.sin(angle) * radius).toFixed(2)),
    y: 0,
    z: Number((Math.cos(angle) * radius).toFixed(2)),
  };
}
