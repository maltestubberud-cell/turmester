import * as THREE from 'three';
import { COLLECTIBLES, outfitColors } from '../lib/customization';
import type { CharacterAnim, CharacterLook, Presence } from '../lib/types';
import { createExplorer, type CharacterRig } from './character';
import * as M from './model';

export interface ScenePlayer {
  id: string;
  name: string;
  isHost: boolean;
  character: CharacterLook;
}

export interface MoveSample {
  x: number;
  y: number;
  z: number;
  heading: number;
  anim: CharacterAnim;
}

export interface SceneHandlers {
  onCollectRequest?: (itemId: string) => Promise<boolean>;
  onCheckpoint?: (cp: { id: string; name: string }) => void;
  onChallengeSpot?: (index: number, spot: M.ChallengeSpot) => void;
  onNearby?: (label: string | null) => void;
  onZone?: (zone: string) => void;
  onMove?: (sample: MoveSample) => void;
}

export interface SceneOptions {
  container: HTMLElement;
  self: ScenePlayer;
  handlers: SceneHandlers;
  getPresence: () => Record<string, Presence>;
  lowPower?: boolean;
}

export interface MapPlayerDot {
  id: string;
  name: string;
  x: number;
  z: number;
  color: string;
  online: boolean;
}

export interface MapInfo {
  self: { x: number; z: number; heading: number; anim: CharacterAnim };
  others: MapPlayerDot[];
  objective: number | null;
  collectibles: { id: string; x: number; z: number; icon: string; taken: boolean }[];
  checkpoints: { id: string; x: number; z: number; name: string; visited: boolean }[];
}

interface RemoteRig {
  rig: CharacterRig;
  name: string;
  look: CharacterLook;
  anim: CharacterAnim;
}

interface RingVisual {
  spot: M.ChallengeSpot;
  group: THREE.Group;
  ring: THREE.Mesh;
  disc: THREE.Mesh;
  beacon: THREE.Mesh;
}

interface CollectibleVisual {
  id: string;
  x: number;
  z: number;
  y: number;
  group: THREE.Group;
  gem: THREE.Mesh;
  halo: THREE.Mesh;
  taken: boolean;
  pending: boolean;
  phase: number;
  hideAt: number;
}

interface CheckpointVisual {
  cp: M.Checkpoint;
  flag: THREE.Mesh;
  flagMat: THREE.MeshBasicMaterial;
  visited: boolean;
}

interface Burst {
  points: THREE.Points;
  vel: Float32Array;
  age: number;
  life: number;
}

interface FloatLabel {
  sprite: THREE.Sprite;
  born: number;
  life: number;
  rise: number;
}

const DAY_CYCLE_SECONDS = 480;
const START_PHASE = 0.36;

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

interface SkyStop {
  t: number;
  sky: THREE.Color;
  fog: THREE.Color;
  sun: THREE.Color;
  sunI: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiI: number;
  ambI: number;
  night: number;
}

const SKY_RAW = [
  { t: 0.0, sky: 0x060b1e, fog: 0x0a1228, sun: 0x9fb4ff, sunI: 0.42, hemiSky: 0x2a3a6b, hemiGround: 0x16202c, hemiI: 0.66, ambI: 0.26, night: 1 },
  { t: 0.2, sky: 0x3b3e63, fog: 0x6a4f66, sun: 0xffb07a, sunI: 0.9, hemiSky: 0x7a6a9a, hemiGround: 0x3a3a44, hemiI: 0.74, ambI: 0.26, night: 0.55 },
  { t: 0.3, sky: 0x8fc4ee, fog: 0xcfe2f3, sun: 0xffe2b8, sunI: 1.9, hemiSky: 0xbfe0ff, hemiGround: 0x6b7a55, hemiI: 0.95, ambI: 0.3, night: 0 },
  { t: 0.5, sky: 0x7fc3f4, fog: 0xc4e6ff, sun: 0xfff8e6, sunI: 2.35, hemiSky: 0xcfe9ff, hemiGround: 0x7d8a5c, hemiI: 1.05, ambI: 0.32, night: 0 },
  { t: 0.68, sky: 0xe8b071, fog: 0xf3d2a8, sun: 0xffc07a, sunI: 2.0, hemiSky: 0xffe0c0, hemiGround: 0x8a7150, hemiI: 0.9, ambI: 0.3, night: 0 },
  { t: 0.78, sky: 0x7a4668, fog: 0x9a5a70, sun: 0xff8a5c, sunI: 1.0, hemiSky: 0xb07a98, hemiGround: 0x4a3a48, hemiI: 0.74, ambI: 0.26, night: 0.5 },
  { t: 0.88, sky: 0x0b1230, fog: 0x101a35, sun: 0x9fb4ff, sunI: 0.42, hemiSky: 0x2a3a6b, hemiGround: 0x16202c, hemiI: 0.66, ambI: 0.26, night: 1 },
  { t: 1.0, sky: 0x060b1e, fog: 0x0a1228, sun: 0x9fb4ff, sunI: 0.42, hemiSky: 0x2a3a6b, hemiGround: 0x16202c, hemiI: 0.66, ambI: 0.26, night: 1 },
];

/** Class that owns the WebGL renderer, the world, characters, controls and the game loop. */
export class WorldScene {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private clock = new THREE.Clock();
  private container: HTMLElement;
  private handlers: SceneHandlers;
  private getPresence: () => Record<string, Presence>;
  private lowPower: boolean;
  private raf = 0;
  private disposed = false;
  private resizeObs: ResizeObserver | null = null;

  // Self state
  private selfId: string;
  private selfRig: CharacterRig;
  private selfName: string;
  private selfIsHost: boolean;
  private px = M.WORLD.spawn.x;
  private pz = M.WORLD.spawn.z;
  private py = 1.5;
  private jumpY = 0;
  private vy = 0;
  private grounded = true;
  private heading = Math.PI;
  private anim: CharacterAnim = 'idle';
  private vx = 0;
  private vz = 0;
  private camYaw = Math.PI;
  private camPitch = 0.4;
  private camDist = 7.8;
  private camTarget = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  private camReady = false;

  // Input
  private keys = new Set<string>();
  private joyX = 0;
  private joyY = 0;
  private inputEnabled = true;
  private pointerId: number | null = null;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastDragAt = 0;
  private jumpQueued = false;

  // World objects
  private remotes = new Map<string, RemoteRig>();
  private rings: RingVisual[] = [];
  private objective: number | null = null;
  private objectiveActive = false;
  private objectiveBeamFrom = 0;
  private collectibles: CollectibleVisual[] = [];
  private checkpoints: CheckpointVisual[] = [];
  private bursts: Burst[] = [];
  private labels: FloatLabel[] = [];

  // Atmosphere
  private sunLight!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private ambient!: THREE.AmbientLight;
  private fillLight!: THREE.DirectionalLight;
  private fireLight: THREE.PointLight | null = null;
  private windowMats: THREE.MeshLambertMaterial[] = [];
  private flameMeshes: THREE.Mesh[] = [];
  private waterMesh: THREE.Mesh | null = null;
  private waterBase: Float32Array | null = null;
  private stars: THREE.Points | null = null;
  private fireflies: THREE.Points | null = null;
  private sunDisc: THREE.Mesh | null = null;
  private moonDisc: THREE.Mesh | null = null;
  private clouds: THREE.Object3D[] = [];
  private skyStops: SkyStop[];
  private phase = START_PHASE;
  private autoDayCycle = true;

  // Scratch
  private cA = new THREE.Color();
  private tmpV = new THREE.Vector3();

  // Timers
  private elapsed = 0;
  private interactAcc = 0;
  private moveEmitAcc = 0;
  private lastMoveSample = '';
  private spotCooldownUntil = new Map<number, number>();
  private lastNearby: string | null = null;
  private lastZone: string | null = null;

  constructor(opts: SceneOptions) {
    this.container = opts.container;
    this.handlers = opts.handlers;
    this.getPresence = opts.getPresence;
    this.lowPower = !!opts.lowPower;
    const self = opts.self;
    this.selfId = self.id;
    this.selfName = self.name;
    this.selfIsHost = self.isHost;

    this.skyStops = SKY_RAW.map((s) => ({
      t: s.t,
      sky: new THREE.Color(s.sky),
      fog: new THREE.Color(s.fog),
      sun: new THREE.Color(s.sun),
      sunI: s.sunI,
      hemiSky: new THREE.Color(s.hemiSky),
      hemiGround: new THREE.Color(s.hemiGround),
      hemiI: s.hemiI,
      ambI: s.ambI,
      night: s.night,
    }));

    const renderer = new THREE.WebGLRenderer({
      antialias: !this.lowPower,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.lowPower ? 1.5 : 2));
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    renderer.setSize(w, h);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.setAttribute('aria-label', 'TURMESTER 3D adventure world');
    renderer.domElement.dataset.testid = 'world-canvas';
    this.container.appendChild(renderer.domElement);
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x7fc3f4);
    this.scene.fog = new THREE.Fog(0xc4e6ff, 58, 150);
    this.camera = new THREE.PerspectiveCamera(58, w / h, 0.1, 700);

    this.buildLights();
    this.buildTerrain();
    this.buildWater();
    this.buildTrails();
    this.buildBridge();
    this.buildScenery();
    this.buildLandmarks();
    this.buildRings();
    this.buildCollectibles();
    this.buildCheckpoints();
    this.buildSky();

    const spawn = M.walkAt(this.px, this.pz).y;
    this.py = spawn;
    this.selfRig = createExplorer(self.character, { name: self.name, isYou: true, isHost: self.isHost });
    this.selfRig.root.position.set(this.px, this.py, this.pz);
    this.selfRig.root.rotation.y = this.heading;
    this.scene.add(this.selfRig.root);

    this.bindEvents();
    this.applyDaylight(this.phase);
    this.resize();
    this.clock.start();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ---------------------------------------------------------------- world building

  private buildLights(): void {
    this.hemi = new THREE.HemisphereLight(0xcfe9ff, 0x7d8a5c, 1.05);
    this.scene.add(this.hemi);
    this.ambient = new THREE.AmbientLight(0xffffff, 0.32);
    this.scene.add(this.ambient);
    this.sunLight = new THREE.DirectionalLight(0xfff8e6, 2.3);
    this.sunLight.position.set(30, 70, 25);
    this.scene.add(this.sunLight);
    // Cool sky fill from the opposite side so shaded slopes, character backs and
    // tree canopies keep readable form instead of going flat.
    this.fillLight = new THREE.DirectionalLight(0xb8e2ff, 0.42);
    this.fillLight.position.set(-55, 38, -52);
    this.scene.add(this.fillLight);
  }

  private buildTerrain(): void {
    const width = M.WORLD.maxX - M.WORLD.minX;
    const depth = M.WORLD.maxZ - M.WORLD.minZ;
    const centerZ = (M.WORLD.minZ + M.WORLD.maxZ) / 2;
    const segX = this.lowPower ? 56 : 76;
    const segZ = this.lowPower ? 64 : 88;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i) + centerZ;
      const h = M.terrainHeight(x, z);
      pos.setY(i, h);
      const slope = (Math.abs(M.terrainHeight(x + 1.5, z) - M.terrainHeight(x - 1.5, z)) + Math.abs(M.terrainHeight(x, z + 1.5) - M.terrainHeight(x, z - 1.5))) / 3;
      const [r, g, b] = M.terrainColor(h, slope, x, z);
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    pos.needsUpdate = true;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.z = 0; // world z already baked into attribute positions + centerZ below
    mesh.position.z = centerZ;
    this.scene.add(mesh);
  }

  private buildWater(): void {
    const seg = this.lowPower ? 22 : 36;
    const geo = new THREE.PlaneGeometry(300, 320, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const WATER_Z = -13;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const base = new Float32Array(pos.count * 3);
    const colors = new Float32Array(pos.count * 3);
    const shallow = new THREE.Color(0x63d8cf);
    const mid = new THREE.Color(0x2496c4);
    const deep = new THREE.Color(0x0f4d86);
    const foam = new THREE.Color(0xecfbf6);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      base[i * 3] = x;
      base[i * 3 + 1] = pos.getY(i);
      base[i * 3 + 2] = z;
      // Depth-based gradient: pale turquoise shallows → deep blue beds, with a bright foam
      // band where the waterline meets the shore of the lake and river.
      const depth = Math.max(0, M.WORLD.waterLevel - M.terrainHeight(x, z + WATER_Z));
      if (depth < 0.7) {
        c.lerpColors(foam, shallow, M.clamp(depth / 0.7, 0, 1));
        c.lerp(foam, 0.35 * (1 - depth / 0.7));
      } else if (depth < 2.2) {
        c.lerpColors(shallow, mid, (depth - 0.7) / 1.5);
      } else {
        c.lerpColors(mid, deep, M.clamp((depth - 2.2) / 2.4, 0, 1));
      }
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    this.waterBase = base;
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.MeshPhongMaterial({
      color: 0xffffff,
      vertexColors: true,
      specular: 0xbfe9ff,
      shininess: 110,
      transparent: true,
      opacity: 0.9,
      flatShading: true,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, M.WORLD.waterLevel - 0.15, WATER_Z);
    mesh.renderOrder = 1;
    this.waterMesh = mesh;
    this.scene.add(mesh);
  }

  private buildTrails(): void {
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    const halfW = 0.95;
    for (const path of M.TRAILS) {
      const samples: M.Vec2[] = [];
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        const len = Math.hypot(b.x - a.x, b.z - a.z);
        const steps = Math.max(1, Math.round(len / 1.1));
        for (let s = 0; s < steps; s++) {
          const t = s / steps;
          samples.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
        }
      }
      samples.push(path[path.length - 1]);
      let prevIdx = -1;
      for (let i = 0; i < samples.length; i++) {
        const p = samples[i];
        const n = samples[Math.min(samples.length - 1, i + 1)];
        const pr = samples[Math.max(0, i - 1)];
        let dx = n.x - pr.x;
        let dz = n.z - pr.z;
        const dl = Math.hypot(dx, dz) || 1;
        dx /= dl;
        dz /= dl;
        const nx = -dz;
        const nz = dx;
        const y = M.walkAt(p.x, p.z).y + 0.07;
        const idx = positions.length / 3;
        positions.push(p.x + nx * halfW, y, p.z + nz * halfW, p.x - nx * halfW, y, p.z - nz * halfW);
        normals.push(0, 1, 0, 0, 1, 0);
        if (prevIdx >= 0) indices.push(prevIdx, prevIdx + 1, idx, idx, prevIdx + 1, idx + 1);
        prevIdx = idx;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setIndex(indices);
    const mat = new THREE.MeshLambertMaterial({
      color: 0xcfb287,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    this.scene.add(mesh);
  }

  private buildBridge(): void {
    const b = M.WORLD.bridge;
    const wood = new THREE.MeshLambertMaterial({ color: 0x8a6a45, flatShading: true });
    const dark = new THREE.MeshLambertMaterial({ color: 0x5e4630, flatShading: true });
    const group = new THREE.Group();
    // deck
    const deck = new THREE.Mesh(new THREE.BoxGeometry(b.halfX * 2 + 0.5, 0.24, b.halfZ * 2 + 0.4), wood);
    deck.position.set(b.x, b.deckY - 0.12, b.z);
    group.add(deck);
    // ramp boards at both ends
    const rampLen = 3.3;
    const rampDrop = 0.35;
    const ang = Math.atan2(rampDrop, rampLen);
    for (const dir of [-1, 1]) {
      const ramp = new THREE.Mesh(new THREE.BoxGeometry(b.halfX * 2 + 0.5, 0.14, rampLen), wood);
      ramp.position.set(b.x, b.deckY - rampDrop / 2 - 0.12, b.z + dir * (b.halfZ + rampLen / 2 - 0.5));
      ramp.rotation.x = dir * ang;
      group.add(ramp);
    }
    // support beams
    for (const dx of [-1.6, 1.6]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, b.halfZ * 2 + 0.6), dark);
      beam.position.set(b.x + dx, b.deckY - 0.4, b.z);
      group.add(beam);
      for (const dz of [-b.halfZ + 0.8, 0, b.halfZ - 0.8]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.3, 3.6, 0.3), dark);
        post.position.set(b.x + dx, b.deckY - 2.1, b.z + dz);
        group.add(post);
      }
    }
    // rails & posts
    const postGeo = new THREE.BoxGeometry(0.17, 1.15, 0.17);
    const railGeo = new THREE.BoxGeometry(0.12, 0.11, b.halfZ * 2 + 0.2);
    for (const dx of [-b.halfX - 0.15, b.halfX + 0.15]) {
      const rail = new THREE.Mesh(railGeo, wood);
      rail.position.set(b.x + dx, b.deckY + 0.95, b.z);
      group.add(rail);
      const midRail = new THREE.Mesh(railGeo, wood);
      midRail.position.set(b.x + dx, b.deckY + 0.5, b.z);
      group.add(midRail);
      for (let z = -b.halfZ; z <= b.halfZ + 0.01; z += b.halfZ / 3.5) {
        const post = new THREE.Mesh(postGeo, dark);
        post.position.set(b.x + dx, b.deckY + 0.55, b.z + z);
        group.add(post);
      }
    }
    // planks
    const plankGeo = new THREE.BoxGeometry(b.halfX * 2 + 0.36, 0.05, 0.5);
    for (let z = -b.halfZ + 0.45; z <= b.halfZ - 0.4; z += 1.05) {
      const plank = new THREE.Mesh(plankGeo, dark);
      plank.position.set(b.x, b.deckY + 0.005, b.z + z);
      group.add(plank);
    }
    this.scene.add(group);
  }

  private instanced(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    items: { x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number; color: number }[]
  ): THREE.InstancedMesh | null {
    if (!items.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.rot, 0);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, col.setHex(it.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  private buildScenery(): void {
    const scenery = M.generateScenery(COLLECTIBLES.map((c) => ({ x: c.x, z: c.z })));
    const rand = M.seededRandom(7717);
    const pick = (base: number, v: number) => {
      const c = new THREE.Color(base);
      c.offsetHSL((rand() - 0.5) * 0.03, (rand() - 0.5) * 0.12, (rand() - 0.5) * v);
      return c.getHex();
    };
    type It = { x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number; color: number };
    const pineTrunks: It[] = [];
    const pineLow: It[] = [];
    const pineHigh: It[] = [];
    const oakTrunks: It[] = [];
    const oakCrowns: It[] = [];
    const bushes: It[] = [];
    for (const s of scenery) {
      const { x, y, z, scale: sc, rot } = s;
      if (s.kind === 'pine') {
        const trunkColor = pick(0x6b4a33, 0.12);
        pineTrunks.push({ x, y: y + 1.2 * sc, z, sx: sc, sy: sc, sz: sc, rot, color: trunkColor });
        const fc = pick(0x2f7345, 0.14);
        pineLow.push({ x, y: y + 3.25 * sc, z, sx: sc, sy: sc, sz: sc, rot, color: fc });
        pineHigh.push({ x, y: y + 4.55 * sc, z, sx: sc * 0.66, sy: sc * 0.8, sz: sc * 0.66, rot: rot + 0.6, color: pick(0x3a8752, 0.14) });
      } else if (s.kind === 'oak') {
        const trunkColor = pick(0x6f5138, 0.12);
        oakTrunks.push({ x, y: y + 1.35 * sc, z, sx: sc, sy: sc * 1.05, sz: sc, rot, color: trunkColor });
        oakCrowns.push({ x, y: y + 3.55 * sc, z, sx: sc * 1.1, sy: sc * 0.95, sz: sc * 1.1, rot, color: pick(0x4f9a48, 0.16) });
        oakCrowns.push({
          x: x + Math.cos(rot) * 0.9 * sc,
          y: y + 3.0 * sc,
          z: z + Math.sin(rot) * 0.9 * sc,
          sx: sc * 0.72,
          sy: sc * 0.66,
          sz: sc * 0.72,
          rot: rot + 1.1,
          color: pick(0x62ad52, 0.16),
        });
      } else {
        bushes.push({ x, y: y + 0.4 * sc, z, sx: sc, sy: sc * 0.8, sz: sc, rot, color: pick(0x4b8c44, 0.14) });
      }
    }

    const trunkMat = new THREE.MeshLambertMaterial({ flatShading: true });
    const leafMat = new THREE.MeshLambertMaterial({ flatShading: true });
    const collar = new THREE.CylinderGeometry(0.28, 0.34, 0.5, 6);

    this.instanced(collar, trunkMat, pineTrunks.map((t) => ({ ...t, y: t.y - (t.sy * 1.2 - 0.25) })));
    this.instanced(new THREE.CylinderGeometry(0.13, 0.22, 2.4, 6), trunkMat, pineTrunks);
    this.instanced(new THREE.ConeGeometry(1.38, 3.0, 7), leafMat, pineLow);
    this.instanced(new THREE.ConeGeometry(1.38, 3.0, 7), leafMat, pineHigh);
    this.instanced(collar, trunkMat, oakTrunks.map((t) => ({ ...t, y: t.y - (t.sy * 1.35 - 0.25) })));
    this.instanced(new THREE.CylinderGeometry(0.17, 0.28, 2.7, 6), trunkMat, oakTrunks);
    this.instanced(new THREE.IcosahedronGeometry(1.55, 0), leafMat, oakCrowns);
    this.instanced(new THREE.IcosahedronGeometry(0.78, 0), leafMat, bushes);

    // rocks
    const rocks: It[] = [];
    const r2 = M.seededRandom(4242);
    let attempts = 0;
    while (rocks.length < 150 && attempts < 1600) {
      attempts += 1;
      const x = M.WORLD.minX + 2 + r2() * (M.WORLD.maxX - M.WORLD.minX - 4);
      const z = M.WORLD.minZ + 2 + r2() * (M.WORLD.maxZ - M.WORLD.minZ - 4);
      const h = M.terrainHeight(x, z);
      if (h < 0.8) continue;
      if (M.lakeDistance(x, z) < M.WORLD.lake.inner + 1) continue;
      if (M.riverDistance(x, z) < 3.4) continue;
      if (M.trailDistance(x, z) < 1.7) continue;
      const s = 0.45 + r2() * 1.2;
      if (Math.hypot(x - M.WORLD.spawn.x, z - M.WORLD.spawn.z) < 9) continue;
      if (M.CHALLENGE_SPOTS.some((sp) => Math.hypot(x - sp.x, z - sp.z) < 4)) continue;
      const c = new THREE.Color(0x8d8f8a);
      c.offsetHSL(0, 0, (r2() - 0.5) * 0.16);
      rocks.push({ x, y: h + 0.22 * s, z, sx: s, sy: s * 0.78, sz: s, rot: r2() * 6.28, color: c.getHex() });
    }
    this.instanced(new THREE.DodecahedronGeometry(0.7, 0), new THREE.MeshLambertMaterial({ flatShading: true }), rocks);
  }

  private cabin(x: number, z: number, rotY: number): void {
    const y = M.walkAt(x, z).y;
    const group = new THREE.Group();
    group.position.set(x, y, z);
    group.rotation.y = rotY;
    const wallMat = new THREE.MeshLambertMaterial({ color: 0x7b5836, flatShading: true });
    const roofMat = new THREE.MeshLambertMaterial({ color: 0x59392b, flatShading: true });
    const stoneMat = new THREE.MeshLambertMaterial({ color: 0x7c7c78, flatShading: true });
    const walls = new THREE.Mesh(new THREE.BoxGeometry(5.0, 2.6, 4.2), wallMat);
    walls.position.y = 1.3;
    group.add(walls);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(4.35, 2.2, 4), roofMat);
    roof.position.y = 3.65;
    roof.rotation.y = Math.PI / 4;
    group.add(roof);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.05, 1.8, 0.1), new THREE.MeshLambertMaterial({ color: 0x3d2a1c }));
    door.position.set(0, 0.9, 2.12);
    group.add(door);
    const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, 0.6), stoneMat);
    chimney.position.set(1.4, 4.0, -0.6);
    group.add(chimney);
    const winMat = new THREE.MeshLambertMaterial({ color: 0x2b3a4a, emissive: 0xffc46b, emissiveIntensity: 0 });
    this.windowMats.push(winMat);
    for (const wx of [-1.5, 1.5]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.75, 0.1), winMat);
      win.position.set(wx, 1.55, 2.11);
      group.add(win);
      const winSide = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.75, 0.85), winMat);
      winSide.position.set(wx > 0 ? 2.51 : -2.51, 1.55, 0);
      group.add(winSide);
    }
    this.scene.add(group);
  }

  private buildLandmarks(): void {
    const spawn = M.WORLD.spawn;
    // ---- camp: fire, stones, logs, tents
    const campY = M.walkAt(spawn.x, spawn.z).y;
    const fire = new THREE.Group();
    fire.position.set(spawn.x, campY, spawn.z);
    const stoneMat = new THREE.MeshLambertMaterial({ color: 0x85837d, flatShading: true });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.26, 0), stoneMat);
      s.position.set(Math.cos(a) * 0.62, 0.15, Math.sin(a) * 0.62);
      s.rotation.y = a;
      fire.add(s);
    }
    const logMat = new THREE.MeshLambertMaterial({ color: 0x6b4526, flatShading: true });
    for (let i = 0; i < 3; i++) {
      const log = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.15, 6), logMat);
      log.position.set(0, 0.22, 0);
      log.rotation.z = Math.PI / 2 - 0.35;
      log.rotation.y = (i / 3) * Math.PI;
      fire.add(log);
    }
    const flameOuter = new THREE.Mesh(
      new THREE.ConeGeometry(0.34, 0.95, 6),
      new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.95 })
    );
    flameOuter.position.y = 0.72;
    fire.add(flameOuter);
    const flameInner = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.62, 5), new THREE.MeshBasicMaterial({ color: 0xffe17a }));
    flameInner.position.y = 0.6;
    fire.add(flameInner);
    this.flameMeshes.push(flameOuter, flameInner);
    const fireLight = new THREE.PointLight(0xffa04a, 40, 22, 2);
    fireLight.position.set(0, 1.1, 0);
    fire.add(fireLight);
    this.fireLight = fireLight;
    // log seats
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.5;
      const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 1.5, 7), logMat);
      seat.position.set(Math.cos(a) * 2.65, 0.24, Math.sin(a) * 2.65);
      seat.rotation.z = Math.PI / 2;
      seat.rotation.y = a + Math.PI / 2;
      fire.add(seat);
    }
    this.scene.add(fire);
    // tents
    const tentColors = [0xd97a3a, 0x3f8c5a, 0xd8b24a];
    const tentSpots = [
      { x: 4.6, z: 13.4, r: 0.4 },
      { x: -4.4, z: 17.6, r: 2.5 },
      { x: -3.0, z: 11.9, r: -0.8 },
    ];
    tentSpots.forEach((t, i) => {
      const ty = M.terrainHeight(t.x, t.z);
      const tent = new THREE.Mesh(
        new THREE.ConeGeometry(1.85, 2.15, 4),
        new THREE.MeshLambertMaterial({ color: tentColors[i], flatShading: true })
      );
      tent.position.set(t.x, Math.max(ty, campY) + 1.05, t.z);
      tent.rotation.y = t.r + Math.PI / 4;
      this.scene.add(tent);
    });
    // cabins
    this.cabin(11.5, 19, -0.35);
    this.cabin(-21, 4, 0.55);
    // dock
    const d = M.WORLD.dock;
    const dockW = d.x1 - d.x0;
    const dockD = d.z1 - d.z0;
    const dockCx = (d.x0 + d.x1) / 2;
    const dockCz = (d.z0 + d.z1) / 2;
    const dockWood = new THREE.MeshLambertMaterial({ color: 0x94714b, flatShading: true });
    const dockDeck = new THREE.Mesh(new THREE.BoxGeometry(dockW, 0.2, dockD), dockWood);
    dockDeck.position.set(dockCx, d.y - 0.1, dockCz);
    this.scene.add(dockDeck);
    const postGeo = new THREE.CylinderGeometry(0.15, 0.17, 4.2, 6);
    for (const px of [d.x0 + 0.4, dockCx, d.x1 - 0.4]) {
      for (const pz of [d.z0 + 0.3, d.z1 - 0.3]) {
        const post = new THREE.Mesh(postGeo, dockWood);
        post.position.set(px, -1.4, pz);
        this.scene.add(post);
      }
    }
    const dockRailGeo = new THREE.BoxGeometry(dockW - 0.5, 0.1, 0.1);
    for (const pz of [d.z0 + 0.1, d.z1 - 0.1]) {
      const rail = new THREE.Mesh(dockRailGeo, dockWood);
      rail.position.set(dockCx, d.y + 0.65, pz);
      this.scene.add(rail);
      for (let rx = d.x0 + 0.4; rx <= d.x1 - 0.3; rx += (dockW - 0.6) / 3) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.85, 0.12), dockWood);
        p.position.set(rx, d.y + 0.3, pz);
        this.scene.add(p);
      }
    }
    // rowboat beside the dock
    const boat = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.SphereGeometry(1, 12, 8),
      new THREE.MeshLambertMaterial({ color: 0xc95f2c, flatShading: true })
    );
    hull.scale.set(1.75, 0.34, 0.62);
    boat.add(hull);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.95), dockWood);
    seat.position.y = 0.16;
    boat.add(seat);
    boat.position.set(dockCx + 1.6, 0.0, d.z1 + 1.0);
    boat.rotation.y = 0.35;
    this.scene.add(boat);

    // lookout tower on Hawk Ridge
    const lx = 33.5;
    const lz = -29.5;
    const ly = M.terrainHeight(lx, lz);
    const tower = new THREE.Group();
    tower.position.set(lx, ly, lz);
    const tWood = new THREE.MeshLambertMaterial({ color: 0x7a5c3c, flatShading: true });
    for (const sx of [-1.2, 1.2]) {
      for (const sz of [-1.2, 1.2]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 4.4, 0.22), tWood);
        leg.position.set(sx, 2.2, sz);
        tower.add(leg);
      }
    }
    const platform = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.2, 3.4), tWood);
    platform.position.y = 4.35;
    tower.add(platform);
    for (const sx of [-1.6, 1.6]) {
      for (const sz of [-1.6, 1.6]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.05, 0.12), tWood);
        post.position.set(sx, 4.95, sz);
        tower.add(post);
      }
    }
    for (const s of [-1.6, 1.6]) {
      const railA = new THREE.Mesh(new THREE.BoxGeometry(3.35, 0.1, 0.1), tWood);
      railA.position.set(0, 5.35, s);
      tower.add(railA);
      const railB = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 3.35), tWood);
      railB.position.set(s, 5.35, 0);
      tower.add(railB);
    }
    const tRoof = new THREE.Mesh(new THREE.ConeGeometry(2.5, 1.3, 4), new THREE.MeshLambertMaterial({ color: 0x2e7a4a, flatShading: true }));
    tRoof.position.y = 6.35;
    tRoof.rotation.y = Math.PI / 4;
    tower.add(tRoof);
    this.scene.add(tower);

    // summit cairn + flag
    const sx0 = M.WORLD.mountain.x;
    const sz0 = M.WORLD.mountain.z;
    const summit = new THREE.Group();
    const sy = M.terrainHeight(sx0, sz0);
    summit.position.set(sx0, sy, sz0);
    const cMat = new THREE.MeshLambertMaterial({ color: 0x8f8d86, flatShading: true });
    const rockSizes: [number, number, number][] = [
      [1.05, 0.55, 0.3],
      [0.8, 0.42, 0.8],
      [0.55, 0.4, 1.24],
    ];
    for (const [r, y, ry] of rockSizes) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), cMat);
      rock.position.y = y;
      rock.rotation.y = ry;
      summit.add(rock);
    }
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 3.2, 6), dockWood);
    pole.position.y = 2.9;
    summit.add(pole);
    const flag = new THREE.Mesh(
      new THREE.BoxGeometry(1.25, 0.7, 0.05),
      new THREE.MeshLambertMaterial({ color: 0xf2c14e, emissive: 0x6b4a00, emissiveIntensity: 0.25, side: THREE.DoubleSide })
    );
    flag.position.set(0.68, 3.95, 0);
    summit.add(flag);
    this.scene.add(summit);

    // signposts
    const signPosts = [
      { x: 2.0, z: 8.5 },
      { x: -6.4, z: 10.4 },
      { x: 3.4, z: -30.2 },
    ];
    for (const sp of signPosts) {
      const gy = M.terrainHeight(sp.x, sp.z);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 2.0, 6), dockWood);
      post.position.set(sp.x, gy + 1.0, sp.z);
      this.scene.add(post);
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.32, 0.08), new THREE.MeshLambertMaterial({ color: 0xdcc08f }));
      board.position.set(sp.x + 0.3, gy + 1.75, sp.z);
      board.rotation.y = 0.5;
      this.scene.add(board);
    }
  }

  private buildRings(): void {
    for (const spot of M.CHALLENGE_SPOTS) {
      const gy = M.walkAt(spot.x, spot.z).y;
      const group = new THREE.Group();
      group.position.set(spot.x, gy, spot.z);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0x86ffb8, transparent: true, opacity: 0.45, fog: false });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.13, 8, 44), ringMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.35;
      group.add(ring);
      const discMat = new THREE.MeshBasicMaterial({
        color: 0x52e08f,
        transparent: true,
        opacity: 0.12,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
      });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(2.1, 36), discMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.12;
      group.add(disc);
      const beamMat = new THREE.MeshBasicMaterial({
        color: 0x8dffc0,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
      });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.9, 34, 10, 1, true), beamMat);
      beam.position.y = 17;
      beam.visible = false;
      group.add(beam);
      this.scene.add(group);
      this.rings.push({ spot, group, ring, disc, beacon: beam });
    }
  }

  private buildCollectibles(): void {
    const gemMat = new THREE.MeshLambertMaterial({
      color: 0xffd45c,
      emissive: 0xff9a1f,
      emissiveIntensity: 0.9,
      flatShading: true,
      fog: false,
    });
    const haloMat = new THREE.MeshBasicMaterial({ color: 0xffe9a6, transparent: true, opacity: 0.75, fog: false });
    COLLECTIBLES.forEach((c, i) => {
      const gy = M.walkAt(c.x, c.z).y;
      const group = new THREE.Group();
      group.position.set(c.x, gy + 1.05, c.z);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), gemMat);
      gem.scale.set(0.9, 1.35, 0.9);
      group.add(gem);
      const halo = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.045, 6, 26), haloMat);
      halo.rotation.x = Math.PI / 2.4;
      group.add(halo);
      const glow = new THREE.Mesh(
        new THREE.CircleGeometry(0.62, 18),
        new THREE.MeshBasicMaterial({ color: 0xffe9a6, transparent: true, opacity: 0.22, depthWrite: false, fog: false })
      );
      glow.rotation.x = -Math.PI / 2;
      glow.position.y = -0.9;
      group.add(glow);
      this.scene.add(group);
      this.collectibles.push({
        id: c.id,
        x: c.x,
        z: c.z,
        y: gy + 1.05,
        group,
        gem,
        halo,
        taken: false,
        pending: false,
        phase: i * 1.37,
        hideAt: 0,
      });
    });
  }

  private buildCheckpoints(): void {
    const poleMat = new THREE.MeshLambertMaterial({ color: 0x6f5237, flatShading: true });
    for (const cp of M.CHECKPOINTS) {
      const gy = M.walkAt(cp.x, cp.z).y;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 2.3, 6), poleMat);
      pole.position.set(cp.x, gy + 1.15, cp.z);
      this.scene.add(pole);
      const flagMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, side: THREE.DoubleSide, fog: false });
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.44), flagMat);
      flag.position.set(cp.x + 0.38, gy + 2.05, cp.z);
      flag.rotation.y = 0.4;
      this.scene.add(flag);
      this.checkpoints.push({ cp, flag, flagMat, visited: false });
    }
  }

  private buildSky(): void {
    // stars
    const starCount = 520;
    const starPos = new Float32Array(starCount * 3);
    const r = M.seededRandom(99);
    for (let i = 0; i < starCount; i++) {
      const az = r() * Math.PI * 2;
      const el = Math.acos(1 - r() * 1.15);
      const rad = 290;
      const y = Math.cos(el) * rad;
      starPos[i * 3] = Math.sin(el) * Math.cos(az) * rad;
      starPos[i * 3 + 1] = Math.abs(y) + 20;
      starPos[i * 3 + 2] = Math.sin(el) * Math.sin(az) * rad;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 1.9,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: false,
    });
    const stars = new THREE.Points(starGeo, starMat);
    stars.frustumCulled = false;
    this.stars = stars;
    this.scene.add(stars);

    // fireflies
    const ffCount = 70;
    const ffPos = new Float32Array(ffCount * 3);
    const centers = [
      { x: 0, z: 15 },
      { x: -14, z: -18 },
      { x: -20, z: 6 },
      { x: 22, z: -10 },
    ];
    for (let i = 0; i < ffCount; i++) {
      const c = centers[i % centers.length];
      const x = c.x + (r() - 0.5) * 18;
      const z = c.z + (r() - 0.5) * 18;
      ffPos[i * 3] = x;
      ffPos[i * 3 + 1] = Math.max(0.8, M.terrainHeight(x, z)) + 0.9 + r() * 2.4;
      ffPos[i * 3 + 2] = z;
    }
    const ffGeo = new THREE.BufferGeometry();
    ffGeo.setAttribute('position', new THREE.BufferAttribute(ffPos, 3));
    const ffMat = new THREE.PointsMaterial({
      color: 0xfff28a,
      size: 0.3,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const ff = new THREE.Points(ffGeo, ffMat);
    ff.frustumCulled = false;
    this.fireflies = ff;
    this.scene.add(ff);

    // sun & moon discs
    const sunDisc = new THREE.Mesh(
      new THREE.SphereGeometry(7, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xfff3c4, fog: false })
    );
    this.sunDisc = sunDisc;
    this.scene.add(sunDisc);
    const moonDisc = new THREE.Mesh(
      new THREE.SphereGeometry(4.2, 14, 10),
      new THREE.MeshBasicMaterial({ color: 0xe4eaff, fog: false })
    );
    this.moonDisc = moonDisc;
    this.scene.add(moonDisc);

    // clouds
    const cloudMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      emissive: 0x9fb6cc,
      emissiveIntensity: 0.35,
      flatShading: true,
      transparent: true,
      opacity: 0.85,
      fog: false,
    });
    const cloudGeo = new THREE.IcosahedronGeometry(1, 1);
    for (let i = 0; i < 10; i++) {
      const cloud = new THREE.Group();
      const puffs = 3 + Math.floor(r() * 3);
      for (let p = 0; p < puffs; p++) {
        const puff = new THREE.Mesh(cloudGeo, cloudMat);
        const s = 2.6 + r() * 2.6;
        puff.position.set((p - puffs / 2) * 2.6, (r() - 0.5) * 0.9, (r() - 0.5) * 2.2);
        puff.scale.set(s, s * 0.42, s * 0.8);
        cloud.add(puff);
      }
      cloud.position.set(-110 + r() * 220, 48 + r() * 18, -100 + r() * 130);
      cloud.userData.drift = 0.5 + r() * 0.9;
      this.clouds.push(cloud);
      this.scene.add(cloud);
    }
  }

  // ---------------------------------------------------------------- public API

  setHandlers(next: Partial<SceneHandlers>): void {
    this.handlers = { ...this.handlers, ...next };
  }

  setSelf(player: ScenePlayer): void {
    if (player.id !== this.selfId) {
      this.selfId = player.id;
    }
    if (player.name !== this.selfName) {
      this.selfName = player.name;
      this.selfRig.setName(player.name, { isYou: true, isHost: player.isHost });
    }
    if (player.isHost !== this.selfIsHost) {
      this.selfIsHost = player.isHost;
      this.selfRig.setName(player.name, { isYou: true, isHost: player.isHost });
    }
    this.selfRig.setLook(player.character);
  }

  updatePlayers(list: ScenePlayer[]): void {
    const seen = new Set<string>();
    const total = list.length;
    list.forEach((p, index) => {
      if (p.id === this.selfId) {
        this.setSelf(p);
        return;
      }
      seen.add(p.id);
      let entry = this.remotes.get(p.id);
      if (!entry) {
        const rig = createExplorer(p.character, { name: p.name, isYou: false, isHost: p.isHost });
        const sp = M.spawnPoint(index, total);
        rig.root.position.set(sp.x, M.walkAt(sp.x, sp.z).y, sp.z);
        rig.root.rotation.y = index * 1.7;
        this.scene.add(rig.root);
        entry = { rig, name: p.name, look: p.character, anim: 'idle' };
        this.remotes.set(p.id, entry);
      } else if (p.name !== entry.name || p.isHost) {
        if (p.name !== entry.name || p.isHost !== !!rig_Host(entry)) {
          entry.name = p.name;
          entry.rig.setName(p.name, { isYou: false, isHost: p.isHost });
          (entry as RemoteRig & { host?: boolean }).host = p.isHost;
        }
      }
      if (p.character.outfit !== entry.look.outfit || p.character.accessory !== entry.look.accessory) {
        entry.look = p.character;
        entry.rig.setLook(p.character);
      }
    });
    for (const [id, entry] of this.remotes) {
      if (!seen.has(id)) {
        this.scene.remove(entry.rig.root);
        entry.rig.dispose();
        this.remotes.delete(id);
      }
    }
  }

  setCollected(ids: string[]): void {
    const set = new Set(ids);
    for (const c of this.collectibles) {
      if (set.has(c.id) && !c.taken) {
        c.taken = true;
        c.hideAt = this.elapsed + 0.01;
      } else if (!set.has(c.id) && c.taken && c.hideAt === 0) {
        // keep locally collected until server list catches up
      }
    }
  }

  setObjective(index: number | null, active: boolean): void {
    this.objective = index;
    this.objectiveActive = active;
    this.objectiveBeamFrom = this.elapsed;
  }

  setDayPhase(phase: number): void {
    this.autoDayCycle = false;
    this.phase = ((phase % 1) + 1) % 1;
    this.applyDaylight(this.phase);
  }

  setJoystick(x: number, y: number): void {
    this.joyX = x;
    this.joyY = y;
    if (Math.abs(x) > 0.05 || Math.abs(y) > 0.05) {
      this.lastDragAt = performance.now() - 900;
    }
  }

  setInputEnabled(enabled: boolean): void {
    this.inputEnabled = enabled;
    if (!enabled) {
      this.keys.clear();
      this.joyX = 0;
      this.joyY = 0;
    }
  }

  jump(): void {
    if (this.inputEnabled && this.grounded) this.jumpQueued = true;
  }

  teleport(x: number, z: number, heading?: number): void {
    this.px = x;
    this.pz = z;
    this.py = M.walkAt(x, z).y;
    this.jumpY = 0;
    this.vy = 0;
    this.grounded = true;
    if (heading !== undefined) {
      this.heading = heading;
      this.camYaw = heading;
    }
    this.camReady = false;
  }

  teleportToSpot(index: number): void {
    const spot = M.CHALLENGE_SPOTS[index];
    if (!spot) return;
    this.teleport(spot.x, spot.z + 3.2, Math.PI);
  }

  resetCamera(): void {
    this.camYaw = this.heading;
    this.camPitch = 0.4;
    this.camDist = 7.8;
  }

  /** Fireworks + floating score popup above the local explorer. */
  celebrate(label?: string): void {
    const colors = [0xffd166, 0x7dffb0, 0xff7d9c, 0x8ab6ff, 0xffffff, 0xffa24a];
    const origin = this.tmpV.set(this.px, this.py + this.jumpY + 3.2, this.pz);
    const bursts = 3;
    for (let b = 0; b < bursts; b++) {
      const count = 90;
      const positions = new Float32Array(count * 3);
      const cols = new Float32Array(count * 3);
      const vel = new Float32Array(count * 3);
      const c = new THREE.Color();
      const ox = origin.x + (b - 1) * 2.6;
      const oy = origin.y + b * 1.4;
      const oz = origin.z + (b === 1 ? 0.5 : -0.8);
      for (let i = 0; i < count; i++) {
        positions[i * 3] = ox;
        positions[i * 3 + 1] = oy;
        positions[i * 3 + 2] = oz;
        const az = Math.random() * Math.PI * 2;
        const el = Math.acos(2 * Math.random() - 1);
        const sp = 3.4 + Math.random() * 4.6;
        vel[i * 3] = Math.sin(el) * Math.cos(az) * sp;
        vel[i * 3 + 1] = Math.cos(el) * sp;
        vel[i * 3 + 2] = Math.sin(el) * Math.sin(az) * sp;
        c.setHex(colors[Math.floor(Math.random() * colors.length)]);
        cols[i * 3] = c.r;
        cols[i * 3 + 1] = c.g;
        cols[i * 3 + 2] = c.b;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      const mat = new THREE.PointsMaterial({
        size: 0.34,
        vertexColors: true,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      });
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      points.visible = false;
      this.scene.add(points);
      this.bursts.push({ points, vel, age: -b * 0.18, life: 1.9 });
    }
    if (label) this.spawnLabel(label);
  }

  private spawnLabel(text: string): void {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 160;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.font = 'bold 84px system-ui, -apple-system, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(4, 22, 14, 0.9)';
    ctx.strokeText(text, 256, 84);
    ctx.fillStyle = '#ffe08a';
    ctx.fillText(text, 256, 84);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, fog: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(6.4, 2.0, 1);
    sprite.position.set(this.px, this.py + this.jumpY + 3.4, this.pz);
    sprite.renderOrder = 10;
    this.scene.add(sprite);
    this.labels.push({ sprite, born: this.elapsed, life: 2.1, rise: 2.6 });
  }

  getPlayerSnapshot(): MoveSample {
    return { x: this.px, y: this.py + this.jumpY, z: this.pz, heading: this.heading, anim: this.anim };
  }

  getMapInfo(): MapInfo {
    const presences = this.getPresence();
    const others: MapPlayerDot[] = [];
    for (const [id, entry] of this.remotes) {
      const p = presences[id];
      const pos = entry.rig.root.position;
      others.push({
        id,
        name: entry.name,
        x: p && p.online ? p.x : pos.x,
        z: p && p.online ? p.z : pos.z,
        color: outfitColors(entry.look.outfit).jacket,
        online: !!(p && p.online),
      });
    }
    return {
      self: { x: this.px, z: this.pz, heading: this.heading, anim: this.anim },
      others,
      objective: this.objective,
      collectibles: this.collectibles.map((c) => ({ id: c.id, x: c.x, z: c.z, icon: COLLECTIBLES.find((d) => d.id === c.id)?.icon ?? '◆', taken: c.taken })),
      checkpoints: this.checkpoints.map((c) => ({ id: c.cp.id, x: c.cp.x, z: c.cp.z, name: c.cp.name, visited: c.visited })),
    };
  }

  // ---------------------------------------------------------------- events / input

  private bindEvents(): void {
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.onPointerUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('resize', this.onResize);
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObs = new ResizeObserver(() => this.resize());
      this.resizeObs.observe(this.container);
    }
  }

  private onContextMenu = (e: Event) => e.preventDefault();

  private onKeyDown = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (!this.inputEnabled) return;
    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) this.jumpQueued = true;
      return;
    }
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onBlur = () => {
    this.keys.clear();
  };

  private onPointerDown = (e: PointerEvent) => {
    if (this.pointerId !== null) return;
    this.pointerId = e.pointerId;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    try {
      this.renderer.domElement.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (this.pointerId !== e.pointerId) return;
    const dx = e.clientX - this.lastPointerX;
    const dy = e.clientY - this.lastPointerY;
    this.lastPointerX = e.clientX;
    this.lastPointerY = e.clientY;
    this.camYaw -= dx * 0.0055;
    this.camPitch = M.clamp(this.camPitch + dy * 0.0035, 0.12, 1.05);
    this.lastDragAt = performance.now();
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.pointerId !== e.pointerId) return;
    this.pointerId = null;
    try {
      this.renderer.domElement.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  };

  private onWheel = (e: WheelEvent) => {
    if (!this.inputEnabled) return;
    e.preventDefault();
    this.camDist = M.clamp(this.camDist + e.deltaY * 0.01, 4.6, 12.5);
    this.lastDragAt = performance.now();
  };

  private onResize = () => this.resize();

  resize(): void {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- simulation

  private inputVector(): { ix: number; iy: number; run: boolean } {
    let ix = 0;
    let iy = 0;
    if (this.inputEnabled) {
      const k = this.keys;
      if (k.has('KeyW') || k.has('ArrowUp')) iy += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) iy -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) ix += 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) ix -= 1;
      ix += this.joyX;
      iy += this.joyY;
      const mag = Math.hypot(ix, iy);
      if (mag > 1) {
        ix /= mag;
        iy /= mag;
      }
    }
    const run = this.inputEnabled && (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || Math.hypot(this.joyX, this.joyY) > 0.86);
    return { ix, iy, run };
  }

  private tryMove(x: number, z: number, nx: number, nz: number): { x: number; z: number } {
    if (M.inBounds(nx, nz, 1) && M.walkAt(nx, nz).walkable) return { x: nx, z: nz };
    if (M.inBounds(nx, z, 1) && M.walkAt(nx, z).walkable) return { x: nx, z };
    if (M.inBounds(x, nz, 1) && M.walkAt(x, nz).walkable) return { x, z: nz };
    return { x, z };
  }

  private stepSelf(dt: number): void {
    const { ix, iy, run } = this.inputVector();
    const fx = Math.sin(this.camYaw);
    const fz = Math.cos(this.camYaw);
    const rx = -fz;
    const rz = fx;
    let mx = fx * iy + rx * ix;
    let mz = fz * iy + rz * ix;
    const mag = Math.hypot(mx, mz);
    if (mag > 1) {
      mx /= mag;
      mz /= mag;
    }
    const speed = run ? 9.8 : 5.4;
    const targetVx = mx * speed;
    const targetVz = mz * speed;
    const k = 1 - Math.exp(-dt * (mag > 0.02 ? 11 : 14));
    this.vx += (targetVx - this.vx) * k;
    this.vz += (targetVz - this.vz) * k;
    const curSpeed = Math.hypot(this.vx, this.vz);

    if (curSpeed > 0.25) {
      const nx = this.px + this.vx * dt;
      const nz = this.pz + this.vz * dt;
      const moved = this.tryMove(this.px, this.pz, nx, nz);
      if (moved.x === this.px && moved.z === this.pz) {
        this.vx *= 0.4;
        this.vz *= 0.4;
      }
      this.px = moved.x;
      this.pz = moved.z;
    }

    const s = M.walkAt(this.px, this.pz);
    this.py = s.y;

    // jump physics
    if (this.jumpQueued && this.grounded) {
      this.vy = 6.9;
      this.grounded = false;
    }
    this.jumpQueued = false;
    if (!this.grounded) {
      this.jumpY += this.vy * dt;
      this.vy -= 21 * dt;
      if (this.jumpY <= 0) {
        this.jumpY = 0;
        this.vy = 0;
        this.grounded = true;
      }
    }

    // heading follows movement direction
    if (curSpeed > 0.5) {
      const targetHeading = Math.atan2(this.vx, this.vz);
      this.heading = lerpAngle(this.heading, targetHeading, 1 - Math.exp(-dt * 11));
    }

    // animation state
    let anim: CharacterAnim = 'idle';
    if (!this.grounded || this.jumpY > 0.06) anim = 'jump';
    else if (curSpeed > 6.4) anim = 'run';
    else if (curSpeed > 0.55) anim = 'walk';
    this.anim = anim;

    this.selfRig.root.position.set(this.px, this.py, this.pz);
    this.selfRig.root.rotation.y = this.heading;
    this.selfRig.setAirborne(this.jumpY);
    this.selfRig.update(dt, anim);
  }

  private updateRemotePresence(dt: number): void {
    const presences = this.getPresence();
    for (const [id, entry] of this.remotes) {
      const p = presences[id];
      const root = entry.rig.root;
      if (!p || !p.online) {
        entry.anim = 'idle';
        entry.rig.setAirborne(0);
        entry.rig.update(dt, 'idle');
        continue;
      }
      const dx = p.x - root.position.x;
      const dz = p.z - root.position.z;
      // Remote jump height is applied to the body only, so the blob shadow stays grounded.
      const groundY = M.walkAt(p.x, p.z).y;
      const d2 = dx * dx + dz * dz;
      if (d2 > 900) {
        root.position.set(p.x, groundY, p.z);
      } else {
        const k = 1 - Math.exp(-dt * 10);
        root.position.x += dx * k;
        root.position.y += (groundY - root.position.y) * k;
        root.position.z += dz * k;
      }
      entry.rig.setAirborne(p.anim === 'jump' ? M.clamp(p.y - groundY, 0, 2.2) : 0);
      root.rotation.y = lerpAngle(root.rotation.y, p.heading, 1 - Math.exp(-dt * 10));
      entry.anim = p.anim;
      entry.rig.update(dt, p.anim);
    }
  }

  private updateWorldAnimations(dt: number, t: number): void {
    // water waves
    if (this.waterMesh && this.waterBase) {
      const geo = this.waterMesh.geometry as THREE.BufferGeometry;
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      const base = this.waterBase;
      for (let i = 0; i < pos.count; i++) {
        const x = base[i * 3];
        const z = base[i * 3 + 2];
        arr[i * 3 + 1] = Math.sin(x * 0.14 + t * 1.3) * 0.1 + Math.cos(z * 0.17 + t * 1.05) * 0.085;
      }
      pos.needsUpdate = true;
    }
    // flames
    for (let i = 0; i < this.flameMeshes.length; i++) {
      const f = this.flameMeshes[i];
      const s = 1 + Math.sin(t * 11 + i * 2.1) * 0.12 + Math.sin(t * 17.3 + i) * 0.05;
      f.scale.set(1 + Math.sin(t * 13 + i) * 0.08, s, 1 + Math.cos(t * 9 + i) * 0.08);
      f.rotation.y = t * (i === 0 ? 1.6 : -2.2);
    }
    if (this.fireLight) {
      this.fireLight.intensity = (10 + 52 * this.currentNight) * (0.9 + Math.sin(t * 12.7) * 0.08 + Math.sin(t * 7.3) * 0.05);
    }
    // clouds drift
    for (const c of this.clouds) {
      c.position.x += (c.userData.drift as number) * dt;
      if (c.position.x > 125) c.position.x = -125;
    }
    // stars twinkle
    if (this.stars) {
      (this.stars.material as THREE.PointsMaterial).opacity = M.clamp((this.currentNight - 0.2) * 1.25, 0, 0.95) * (0.86 + Math.sin(t * 1.7) * 0.14);
      this.stars.rotation.y = t * 0.004;
    }
    if (this.fireflies) {
      (this.fireflies.material as THREE.PointsMaterial).opacity = M.clamp(this.currentNight * 1.1, 0, 0.95);
      this.fireflies.position.y = Math.sin(t * 0.9) * 0.4;
      this.fireflies.rotation.y = Math.sin(t * 0.2) * 0.05;
    }
    // rings
    const beamPulse = 0.5 + Math.sin(t * 3.2) * 0.5;
    for (const r of this.rings) {
      const isObj = this.objective === r.spot.index;
      const active = isObj && this.objectiveActive;
      const ringMat = r.ring.material as THREE.MeshBasicMaterial;
      const discMat = r.disc.material as THREE.MeshBasicMaterial;
      const beamMat = r.beacon.material as THREE.MeshBasicMaterial;
      if (active) {
        const since = Math.max(0, this.elapsed - this.objectiveBeamFrom);
        const grow = M.clamp(since / 1.4, 0, 1);
        ringMat.color.setHex(0x9dffc9);
        ringMat.opacity = 0.95;
        const sc = 1.05 + Math.sin(t * 3.4) * 0.06 + (1 - grow) * 0.45;
        r.ring.scale.set(sc, sc, sc);
        r.ring.position.y = 0.4 + Math.sin(t * 2.6) * 0.12;
        discMat.color.setHex(0x52e08f);
        discMat.opacity = 0.2 + Math.sin(t * 3.4) * 0.08;
        r.beacon.visible = true;
        beamMat.opacity = (0.16 + beamPulse * 0.16) * grow;
        r.beacon.scale.set(1 + Math.sin(t * 2.2) * 0.08, 1, 1 + Math.sin(t * 2.2) * 0.08);
      } else if (isObj) {
        ringMat.color.setHex(0xffe08a);
        ringMat.opacity = 0.6;
        r.ring.scale.set(1, 1, 1);
        r.ring.position.y = 0.35;
        discMat.color.setHex(0xffc45c);
        discMat.opacity = 0.12;
        r.beacon.visible = false;
      } else {
        ringMat.color.setHex(0x86ffb8);
        ringMat.opacity = 0.4;
        r.ring.scale.set(0.94, 0.94, 0.94);
        r.ring.position.y = 0.35;
        discMat.color.setHex(0x52e08f);
        discMat.opacity = 0.08;
        r.beacon.visible = false;
      }
    }
    // collectibles
    for (const c of this.collectibles) {
      if (c.taken && this.elapsed >= c.hideAt) {
        if (c.group.visible) c.group.visible = false;
        continue;
      }
      const bob = Math.sin(t * 2.1 + c.phase) * 0.16;
      c.group.position.y = c.y + bob;
      c.gem.rotation.y = t * 1.4 + c.phase;
      c.gem.rotation.x = Math.sin(t * 0.8 + c.phase) * 0.22;
      c.halo.rotation.z = t * 1.1 + c.phase;
    }
    // checkpoints flags flutter
    for (const cp of this.checkpoints) {
      cp.flag.rotation.y = 0.4 + Math.sin(t * 2.6 + cp.cp.x) * 0.18;
      const s = cp.flag.scale;
      s.x = 1 + Math.sin(t * 6 + cp.cp.z) * 0.05;
    }
    // bursts
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i];
      b.age += dt;
      if (b.age < 0) continue;
      b.points.visible = true;
      if (b.age >= b.life) {
        this.scene.remove(b.points);
        b.points.geometry.dispose();
        (b.points.material as THREE.Material).dispose();
        this.bursts.splice(i, 1);
        continue;
      }
      const pos = b.points.geometry.attributes.position as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      const k = Math.exp(-b.age * 1.3);
      for (let p = 0; p < pos.count; p++) {
        arr[p * 3] += b.vel[p * 3] * dt * k;
        arr[p * 3 + 1] += b.vel[p * 3 + 1] * dt * k;
        arr[p * 3 + 2] += b.vel[p * 3 + 2] * dt * k;
        b.vel[p * 3 + 1] -= 5.2 * dt;
      }
      pos.needsUpdate = true;
      (b.points.material as THREE.PointsMaterial).opacity = M.clamp(1 - b.age / b.life, 0, 1);
    }
    // floating labels
    for (let i = this.labels.length - 1; i >= 0; i--) {
      const l = this.labels[i];
      const age = this.elapsed - l.born;
      if (age >= l.life) {
        this.scene.remove(l.sprite);
        l.sprite.material.map?.dispose();
        l.sprite.material.dispose();
        this.labels.splice(i, 1);
        continue;
      }
      const k = age / l.life;
      l.sprite.position.y += (l.rise * dt) / l.life;
      (l.sprite.material as THREE.SpriteMaterial).opacity = k < 0.75 ? 1 : (1 - k) / 0.25;
      const sc = 1 + Math.min(0.18, k * 0.5);
      l.sprite.scale.set(6.4 * sc, 2.0 * sc, 1);
    }
  }

  private zoneAt(x: number, z: number): string {
    if (Math.abs(x - M.WORLD.bridge.x) < 6 && Math.abs(z - M.WORLD.bridge.z) < 8) return 'Old Bridge';
    if (M.lakeDistance(x, z) < M.WORLD.lake.outer + 1.5) return 'Crystal Lake';
    if (M.riverDistance(x, z) < 5) return 'River Valley';
    const h = M.terrainHeight(x, z);
    if (h > 12.5) return 'Summit Peak';
    if (h > 7) return 'Mountain Slopes';
    if (Math.hypot(x - M.WORLD.spawn.x, z - M.WORLD.spawn.z) < 13) return 'Base Camp';
    if (x > 15) return 'Hawk Ridge';
    if (z < -30) return 'North Woods';
    if (x < -7) return 'West Grove';
    return 'Pine Forest';
  }

  private checkInteractions(now: number): void {
    // collectibles
    for (const c of this.collectibles) {
      if (c.taken || c.pending) continue;
      const d = Math.hypot(this.px - c.x, this.pz - c.z);
      if (d < 1.75) {
        c.pending = true;
        const finish = (ok: boolean) => {
          c.pending = false;
          if (ok) {
            c.taken = true;
            c.hideAt = this.elapsed + 0.12;
            this.celebrate('+1 Treasure');
          }
        };
        if (this.handlers.onCollectRequest) {
          this.handlers.onCollectRequest(c.id).then(finish).catch(() => finish(false));
        } else {
          finish(true);
        }
      }
    }
    // checkpoints
    for (const cp of this.checkpoints) {
      if (cp.visited) continue;
      const d = Math.hypot(this.px - cp.cp.x, this.pz - cp.cp.z);
      if (d < 2.4) {
        cp.visited = true;
        cp.flagMat.color.setHex(0x4ade80);
        this.handlers.onCheckpoint?.({ id: cp.cp.id, name: cp.cp.name });
      }
    }
    // active challenge spot
    if (this.objective !== null && this.objectiveActive) {
      const spot = M.CHALLENGE_SPOTS[this.objective];
      if (spot) {
        const d = Math.hypot(this.px - spot.x, this.pz - spot.z);
        const cool = this.spotCooldownUntil.get(spot.index) ?? 0;
        if (d < 2.6 && now >= cool) {
          this.spotCooldownUntil.set(spot.index, now + 9000);
          this.handlers.onChallengeSpot?.(spot.index, spot);
        }
      }
    }
    // nearby prompt
    let best: { d: number; text: string } | null = null;
    const consider = (d: number, text: string, bias = 0) => {
      if (d > 9) return;
      if (!best || d + bias < best.d) best = { d: d + bias, text };
    };
    if (this.objective !== null && this.objectiveActive) {
      const spot = M.CHALLENGE_SPOTS[this.objective];
      if (spot) {
        const d = Math.hypot(this.px - spot.x, this.pz - spot.z);
        if (d < 55) consider(d * 0.7, `Step into the glowing ring — ${spot.name}`);
      }
    }
    for (const c of this.collectibles) {
      if (c.taken) continue;
      const d = Math.hypot(this.px - c.x, this.pz - c.z) - 1.8;
      if (d < 7) consider(Math.max(0.5, d), 'A hidden treasure glints nearby…');
    }
    for (const cp of this.checkpoints) {
      if (cp.visited) continue;
      const d = Math.hypot(this.px - cp.cp.x, this.pz - cp.cp.z) - 1.2;
      if (d < 7) consider(Math.max(0.8, d) + 0.4, `Checkpoint — ${cp.cp.name}`);
    }
    const label = best ? (best as { d: number; text: string }).text : null;
    if (label !== this.lastNearby) {
      this.lastNearby = label;
      this.handlers.onNearby?.(label);
    }
    const zone = this.zoneAt(this.px, this.pz);
    if (zone !== this.lastZone) {
      this.lastZone = zone;
      this.handlers.onZone?.(zone);
    }
  }

  private updateCamera(dt: number): void {
    const now = performance.now();
    const speed = Math.hypot(this.vx, this.vz);
    if (speed > 1.4 && now - this.lastDragAt > 1500 && this.pointerId === null) {
      this.camYaw = lerpAngle(this.camYaw, this.heading, 1 - Math.exp(-dt * 2.4));
    }
    const targetY = this.py + this.jumpY * 0.45 + 1.5;
    if (!this.camReady) {
      this.camTarget.set(this.px, targetY, this.pz);
      this.camReady = true;
    } else {
      const k = 1 - Math.exp(-dt * 10);
      this.camTarget.x += (this.px - this.camTarget.x) * k;
      this.camTarget.z += (this.pz - this.camTarget.z) * k;
      this.camTarget.y += (targetY - this.camTarget.y) * k;
    }
    const cp = Math.cos(this.camPitch);
    const sp = Math.sin(this.camPitch);
    const desiredX = this.camTarget.x - Math.sin(this.camYaw) * cp * this.camDist;
    const desiredY = this.camTarget.y + sp * this.camDist;
    const desiredZ = this.camTarget.z - Math.cos(this.camYaw) * cp * this.camDist;
    const groundAtCam = M.terrainHeight(desiredX, desiredZ) + 0.9;
    const finalY = Math.max(desiredY, groundAtCam);
    if (!this.camReady) {
      this.camPos.set(desiredX, finalY, desiredZ);
    }
    const kc = 1 - Math.exp(-dt * 9);
    this.camPos.x += (desiredX - this.camPos.x) * kc;
    this.camPos.y += (finalY - this.camPos.y) * kc;
    this.camPos.z += (desiredZ - this.camPos.z) * kc;
    this.camera.position.copy(this.camPos);
    this.tmpV.set(this.camTarget.x + Math.sin(this.camYaw) * 0.8, this.camTarget.y, this.camTarget.z + Math.cos(this.camYaw) * 0.8);
    this.camera.lookAt(this.tmpV);
  }

  private currentNight = 0;

  private applyDaylight(phase: number): void {
    const stops = this.skyStops;
    let a = stops[0];
    let b = stops[stops.length - 1];
    for (let i = 0; i < stops.length - 1; i++) {
      if (phase >= stops[i].t && phase <= stops[i + 1].t) {
        a = stops[i];
        b = stops[i + 1];
        break;
      }
    }
    const span = b.t - a.t || 1;
    const k = M.clamp((phase - a.t) / span, 0, 1);
    (this.scene.background as THREE.Color).lerpColors(a.sky, b.sky, k);
    (this.scene.fog as THREE.Fog).color.lerpColors(a.fog, b.fog, k);
    this.sunLight.color.lerpColors(a.sun, b.sun, k);
    this.sunLight.intensity = a.sunI + (b.sunI - a.sunI) * k;
    this.hemi.color.lerpColors(a.hemiSky, b.hemiSky, k);
    this.hemi.groundColor.lerpColors(a.hemiGround, b.hemiGround, k);
    this.hemi.intensity = a.hemiI + (b.hemiI - a.hemiI) * k;
    this.ambient.intensity = a.ambI + (b.ambI - a.ambI) * k;
    const night = a.night + (b.night - a.night) * k;
    this.currentNight = night;
    this.fillLight.intensity = 0.16 + 0.34 * (1 - night);
    this.cA.setHex(0xffc46b);
    for (const m of this.windowMats) {
      m.emissiveIntensity = night * 1.3;
      m.color.setHex(night > 0.35 ? 0xffd27a : 0x2b3a4a);
    }
    // sun & moon arc
    const ang = (phase - 0.25) * Math.PI * 2;
    const sx = Math.cos(ang);
    const sy = Math.sin(ang);
    this.sunLight.position.set(sx * 70, Math.max(4, sy * 70), -20);
    if (this.sunDisc) {
      this.sunDisc.position.set(sx * 300, sy * 300, -60);
      this.sunDisc.visible = sy > -0.06;
    }
    if (this.moonDisc) {
      this.moonDisc.position.set(-sx * 280, -sy * 280, -40);
      this.moonDisc.visible = -sy > -0.06;
    }
    if (this.fireLight) this.fireLight.intensity = 10 + 52 * night;
  }

  private frame = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;
    const t = this.elapsed;

    if (this.autoDayCycle) {
      this.phase = (this.phase + dt / DAY_CYCLE_SECONDS) % 1;
    }
    this.applyDaylight(this.phase);

    this.stepSelf(dt);
    this.updateRemotePresence(dt);
    this.updateWorldAnimations(dt, t);
    this.updateCamera(dt);

    this.interactAcc += dt;
    if (this.interactAcc >= 0.1) {
      this.interactAcc = 0;
      this.checkInteractions(performance.now());
    }

    this.moveEmitAcc += dt;
    if (this.moveEmitAcc >= 0.14) {
      this.moveEmitAcc = 0;
      const sample = this.getPlayerSnapshot();
      const key = `${sample.x.toFixed(2)},${sample.z.toFixed(2)},${sample.heading.toFixed(2)},${sample.anim}`;
      if (key !== this.lastMoveSample) {
        this.lastMoveSample = key;
        this.handlers.onMove?.(sample);
      }
    }

    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('resize', this.onResize);
    this.resizeObs?.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.onPointerDown);
    el.removeEventListener('pointermove', this.onPointerMove);
    el.removeEventListener('pointerup', this.onPointerUp);
    el.removeEventListener('pointercancel', this.onPointerUp);
    el.removeEventListener('wheel', this.onWheel);
    el.removeEventListener('contextmenu', this.onContextMenu);
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = (mesh as THREE.Mesh).material;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else if (mat) mat.dispose();
      const sp = obj as THREE.Sprite;
      if ((sp as THREE.Sprite).isSprite) {
        sp.material.map?.dispose();
        sp.material.dispose();
      }
    });
    this.selfRig.dispose();
    this.renderer.dispose();
    if (el.parentElement === this.container) this.container.removeChild(el);
  }
}

// Helper kept outside the class to satisfy strict typing on optional host flag bookkeeping.
function rig_Host(entry: RemoteRig): boolean | undefined {
  return (entry as RemoteRig & { host?: boolean }).host;
}
