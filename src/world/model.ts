/**
 * Pure geometry/layout model for the TURMESTER adventure world. Shared by the Three.js
 * scene, the minimap and tests: terrain heights, water, trails, checkpoints, landmarks.
 * No three.js imports here so it stays cheap to load and easy to reason about.
 */

export interface Vec2 {
  x: number;
  z: number;
}

export const WORLD = {
  minX: -56,
  maxX: 56,
  minZ: -78,
  maxZ: 52,
  waterLevel: 0,
  lake: { x: -27, z: -24, inner: 7.5, outer: 14.5, depth: -3.4 },
  mountain: { x: 42, z: -38, height: 16.5, spread: 11 },
  highland: { x: 8, z: -72, height: 9, spreadX: 18, spreadZ: 8 },
  bridge: { x: 3, z: -40, halfX: 2.0, halfZ: 5.5, deckY: 1.5, ramp: 3.0 },
  dock: { x0: -23.2, x1: -13.0, z0: -25.5, z1: -22.5, y: 1.2 },
  spawn: { x: 0, z: 15, radius: 2.6 },
};

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export const RIVER: Vec2[] = [
  { x: -27, z: -35.5 },
  { x: -20, z: -38 },
  { x: -10, z: -39.5 },
  { x: 0, z: -40 },
  { x: 3, z: -40 },
  { x: 10, z: -41 },
  { x: 20, z: -46 },
  { x: 30, z: -55 },
  { x: 40, z: -62 },
  { x: 50, z: -64 },
];

export const TRAILS: Vec2[][] = [
  // 0: camp -> bridge -> summit
  [
    { x: 0, z: 14 }, { x: 0, z: 8 }, { x: 1, z: 0 }, { x: -1, z: -12 }, { x: 1, z: -24 },
    { x: 3, z: -31 }, { x: 3, z: -40 }, { x: 4, z: -46 }, { x: 10, z: -52 }, { x: 18, z: -55 },
    { x: 24, z: -55 }, { x: 30, z: -52 }, { x: 35, z: -47 }, { x: 39, z: -41 }, { x: 42, z: -36 },
  ],
  // 1: camp -> lake shore & dock
  [
    { x: 0, z: 14 }, { x: -6, z: 11 }, { x: -10, z: 6 }, { x: -13, z: 0 }, { x: -13, z: -9 },
    { x: -12, z: -17 }, { x: -13.5, z: -24 },
  ],
  // 2: camp -> ridge viewpoint
  [
    { x: 0, z: 14 }, { x: 6, z: 11 }, { x: 12, z: 8 }, { x: 18, z: 6 }, { x: 22, z: 3 },
    { x: 24, z: -3 }, { x: 27, z: -9 }, { x: 28, z: -16 }, { x: 29, z: -22 }, { x: 30, z: -27 },
  ],
  // 3: camp -> west grove
  [{ x: -6, z: 11 }, { x: -12, z: 4 }, { x: -16, z: -2 }, { x: -20, z: -4 }, { x: -22, z: -8 }],
];

export interface ChallengeSpot {
  index: number;
  name: string;
  area: string;
  x: number;
  z: number;
}

/** Keep in sync with the 5 locations the server can pick per round (order matters for round→spot). */
export const CHALLENGE_SPOTS: ChallengeSpot[] = [
  { index: 0, name: 'Campfire Circle', area: 'Base camp', x: 0, z: 6 },
  { index: 1, name: 'Lakeside Ring', area: 'Crystal Lake', x: -11.5, z: -21 },
  { index: 2, name: 'Bridge Ring', area: 'Old Bridge', x: 9, z: -34 },
  { index: 3, name: 'Ridge Overlook', area: 'Hawk Ridge', x: 30, z: -27 },
  { index: 4, name: 'Summit Ring', area: 'Summit Peak', x: 42, z: -36 },
];

export interface Checkpoint {
  id: string;
  name: string;
  x: number;
  z: number;
}

export const CHECKPOINTS: Checkpoint[] = [
  { id: 'cp1', name: 'Camp Trailhead', x: 1, z: 1 },
  { id: 'cp2', name: 'Forest Bend', x: -1, z: -13 },
  { id: 'cp3', name: 'Bridge Approach', x: 3, z: -31 },
  { id: 'cp4', name: 'Old Bridge', x: 3, z: -40 },
  { id: 'cp5', name: 'Mountain Pass', x: 21, z: -55 },
  { id: 'cp6', name: 'Summit Steps', x: 37, z: -45 },
  { id: 'cp7', name: 'Lakeshore Trail', x: -13, z: -10 },
  { id: 'cp8', name: 'Ridge Trail', x: 25, z: -2 },
];

export function lakeDistance(x: number, z: number): number {
  return Math.hypot(x - WORLD.lake.x, z - WORLD.lake.z);
}

function distToSegment(px: number, pz: number, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz || 1e-6;
  const t = clamp(((px - a.x) * dx + (pz - a.z) * dz) / len2, 0, 1);
  return Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t));
}

export function distanceToPath(x: number, z: number, path: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < path.length - 1; i += 1) {
    const d = distToSegment(x, z, path[i], path[i + 1]);
    if (d < best) best = d;
  }
  return best;
}

export function trailDistance(x: number, z: number): number {
  let best = Infinity;
  for (const trail of TRAILS) {
    const d = distanceToPath(x, z, trail);
    if (d < best) best = d;
  }
  return best;
}

export function riverDistance(x: number, z: number): number {
  return distanceToPath(x, z, RIVER);
}

/** Height of the natural terrain (no bridge/dock deck) at world x/z. */
export function terrainHeight(x: number, z: number): number {
  let h =
    2.0 +
    1.15 * Math.sin(x * 0.06 + 1.2) +
    0.85 * Math.cos(z * 0.055 - 0.4) +
    0.5 * Math.sin((x - z) * 0.045);

  // Mountain and northern highland.
  const mdx = x - WORLD.mountain.x;
  const mdz = z - WORLD.mountain.z;
  const m = Math.exp(-(mdx * mdx + mdz * mdz) / (2 * WORLD.mountain.spread * WORLD.mountain.spread));
  h += WORLD.mountain.height * m;
  h += 2.2 * m * m; // sharper peak
  const hdx = x - WORLD.highland.x;
  const hdz = z - WORLD.highland.z;
  h += WORLD.highland.height * Math.exp(-(hdx * hdx) / (2 * WORLD.highland.spreadX ** 2) - (hdz * hdz) / (2 * WORLD.highland.spreadZ ** 2));

  // Lake basin.
  const dl = lakeDistance(x, z);
  const lakeK = smoothstep(WORLD.lake.inner, WORLD.lake.outer, dl);
  h = mix(WORLD.lake.depth, h, lakeK);

  // River valley + channel carved through the landscape.
  const dr = riverDistance(x, z);
  const valley = smoothstep(16, 7, dr);
  h = mix(h, 1.15, valley);
  const channel = smoothstep(4.6, 2.2, dr);
  h = mix(h, -2.6, channel);

  return h;
}

export type Surface = 'ground' | 'bridge' | 'dock';

export interface WalkResult {
  y: number;
  walkable: boolean;
  surface: Surface;
}

/** Walkable surface height at x/z, including the bridge deck and the lake dock. */
export function walkAt(x: number, z: number): WalkResult {
  const ground = terrainHeight(x, z);

  const b = WORLD.bridge;
  if (Math.abs(x - b.x) <= b.halfX && Math.abs(z - b.z) <= b.halfZ) {
    const rampIn = smoothstep(-b.halfZ, -b.halfZ + b.ramp, z - b.z);
    const rampOut = 1 - smoothstep(b.halfZ - b.ramp, b.halfZ, z - b.z);
    const k = Math.min(rampIn, rampOut);
    return { y: mix(1.15, b.deckY, k), walkable: true, surface: 'bridge' };
  }

  const d = WORLD.dock;
  if (x >= d.x0 && x <= d.x1 && z >= d.z0 && z <= d.z1) {
    // Blend with the shore at the landward end so stepping on is smooth.
    const k = smoothstep(d.x1, d.x1 - 2.2, x);
    return { y: mix(Math.max(ground, 1.2), d.y, k), walkable: true, surface: 'dock' };
  }

  return { y: ground, walkable: ground > -0.45, surface: 'ground' };
}

/** Spawn ring around the camp fire. */
export function spawnPoint(index: number, total: number): Vec2 {
  const n = Math.max(1, total);
  const angle = (index / n) * Math.PI * 2 + 0.6;
  return {
    x: WORLD.spawn.x + Math.sin(angle) * WORLD.spawn.radius,
    z: WORLD.spawn.z + Math.cos(angle) * WORLD.spawn.radius - 1,
  };
}

/** Deterministic PRNG so the forest looks the same on every device. */
export function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function inBounds(x: number, z: number, margin = 1.5): boolean {
  return x > WORLD.minX + margin && x < WORLD.maxX - margin && z > WORLD.minZ + margin && z < WORLD.maxZ - margin;
}

/** True when (x,z) is a clear spot for scenery (not on trails, water, buildings or gameplay spots). */
export function isClearForScenery(x: number, z: number, collectibles: Vec2[]): boolean {
  if (!inBounds(x, z)) return false;
  if (terrainHeight(x, z) < 0.55) return false;
  if (lakeDistance(x, z) < WORLD.lake.outer + 1) return false;
  if (riverDistance(x, z) < 6.5) return false;
  if (trailDistance(x, z) < 2.6) return false;
  if (Math.hypot(x - WORLD.spawn.x, z - WORLD.spawn.z) < 12) return false;
  for (const spot of CHALLENGE_SPOTS) {
    if (Math.hypot(x - spot.x, z - spot.z) < 4.4) return false;
  }
  for (const c of collectibles) {
    if (Math.hypot(x - c.x, z - c.z) < 1.8) return false;
  }
  for (const cp of CHECKPOINTS) {
    if (Math.hypot(x - cp.x, z - cp.z) < 2) return false;
  }
  // Keep the cabin clearings open.
  if (Math.hypot(x - 10.5, z - 20) < 6 || Math.hypot(x - -21, z - 3) < 6) return false;
  return true;
}

/** Ground colour band for terrain vertex colouring. */
export function terrainColor(h: number, slope: number, x: number, z: number): [number, number, number] {
  // sand/shore
  if (h < 0.5) return [0.72, 0.66, 0.46];
  if (h < 1.1) return [0.7, 0.66, 0.45];
  // grass with subtle variation
  const meadow = clamp(0.5 + 0.5 * Math.sin(x * 0.21 + z * 0.17), 0, 1);
  let r = mix(0.2, 0.3, meadow);
  let g = mix(0.46, 0.58, meadow);
  let b = mix(0.17, 0.22, meadow);
  // rock on steep slopes and high ground
  const rockK = Math.max(smoothstep(0.55, 1.1, slope), smoothstep(9.5, 13.5, h));
  r = mix(r, 0.46, rockK);
  g = mix(g, 0.44, rockK);
  b = mix(b, 0.43, rockK);
  // snow near the summit
  const snowK = smoothstep(13.5, 16.2, h);
  r = mix(r, 0.92, snowK);
  g = mix(g, 0.94, snowK);
  b = mix(b, 0.96, snowK);
  return [r, g, b];
}

export interface SceneryItem {
  x: number;
  z: number;
  y: number;
  scale: number;
  rot: number;
  kind: 'pine' | 'oak' | 'bush';
}

/** Generate deterministic tree/rock scatter positions. */
export function generateScenery(collectiblePositions: Vec2[]): SceneryItem[] {
  const rand = seededRandom(20261216);
  const items: SceneryItem[] = [];
  const target = 520;
  let attempts = 0;
  while (items.length < target && attempts < 6000) {
    attempts += 1;
    const x = WORLD.minX + rand() * (WORLD.maxX - WORLD.minX);
    const z = WORLD.minZ + rand() * (WORLD.maxZ - WORLD.minZ);
    const r = rand();
    // Denser forests on the west/north, sparse near ridge.
    const h = terrainHeight(x, z);
    if (!isClearForScenery(x, z, collectiblePositions)) continue;
    if (h > 12.5) continue;
    const region = 0.55 + 0.45 * Math.sin(x * 0.09 + 1.4) * Math.cos(z * 0.08 - 0.6);
    if (r > region + 0.25) continue;
    const kind: SceneryItem['kind'] = h > 5 ? 'pine' : r < 0.22 ? 'bush' : r < 0.68 ? 'pine' : 'oak';
    const scale = kind === 'bush' ? 0.7 + rand() * 0.5 : kind === 'pine' ? 0.8 + rand() * 0.75 : 0.75 + rand() * 0.5;
    items.push({ x, z, y: h, scale, rot: rand() * Math.PI * 2, kind });
  }
  return items;
}
