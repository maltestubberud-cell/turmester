import * as THREE from 'three';
import { outfitColors } from '../lib/customization';
import type { AccessoryId, CharacterAnim, CharacterLook } from '../lib/types';

export interface RigOptions {
  name?: string;
  isYou?: boolean;
  isHost?: boolean;
}

export interface CharacterRig {
  root: THREE.Group;
  look: CharacterLook;
  setLook(look: CharacterLook): void;
  setName(name: string, options?: RigOptions): void;
  /** Vertical offset above the ground while jumping (the blob shadow stays grounded). */
  setAirborne(y: number): void;
  update(dt: number, anim: CharacterAnim): void;
  dispose(): void;
}

const SKIN = 0xf0c39a;

/**
 * Procedural low-poly explorer. Built from primitives (no external models or textures) so the
 * whole cast loads instantly on phones, and every limb is animated procedurally.
 */
export function createExplorer(initialLook: CharacterLook, options: RigOptions = {}): CharacterRig {
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const mat = (params: THREE.MeshLambertMaterialParameters): THREE.MeshLambertMaterial => {
    const m = new THREE.MeshLambertMaterial({ flatShading: true, ...params });
    materials.push(m);
    return m;
  };

  const colors = outfitColors(initialLook.outfit);
  const skinMat = mat({ color: SKIN });
  const jacketMat = mat({ color: colors.jacket });
  const pantsMat = mat({ color: colors.pants });
  const bootMat = mat({ color: 0x2a2119 });
  const packMat = mat({ color: colors.pack });
  const strapMat = mat({ color: 0x3b2f24 });
  const hairMat = mat({ color: 0x3a2a1c });
  const eyeMat = mat({ color: 0x141414 });
  const hatMat = mat({ color: new THREE.Color(colors.jacket).offsetHSL(0, -0.05, -0.12).getHex() });
  const metalMat = mat({ color: 0x8f9aa3 });
  const glowMat = mat({ color: 0xffd166, emissive: 0xffb703, emissiveIntensity: 0.9 });
  const scarfMat = mat({ color: 0xd6453f });
  const crownMat = mat({ color: 0xf6c343, emissive: 0x6b4b00, emissiveIntensity: 0.35 });
  const stripeMat = mat({ color: new THREE.Color(colors.jacket).offsetHSL(0, 0, 0.14).getHex() });

  const root = new THREE.Group();
  const lift = new THREE.Group();
  root.add(lift);

  // Soft blob shadow keeps the character grounded (shadow maps stay off for mobile speed).
  const shadowMat = new THREE.MeshBasicMaterial({ color: 0x0a1a0f, transparent: true, opacity: 0.3, depthWrite: false });
  const shadow = new THREE.Mesh(track(new THREE.CircleGeometry(0.62, 18)), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.05;
  root.add(shadow);

  const body = new THREE.Group();
  lift.add(body);

  const addMesh = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  };

  // ---- Legs -------------------------------------------------------------
  const legGeo = track(new THREE.BoxGeometry(0.2, 0.62, 0.24));
  const bootGeo = track(new THREE.BoxGeometry(0.23, 0.17, 0.32));
  const makeLeg = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(0.155 * side, 0.86, 0);
    addMesh(pivot, legGeo, pantsMat, 0, -0.31, 0);
    addMesh(pivot, bootGeo, bootMat, 0, -0.7, 0.045);
    body.add(pivot);
    return pivot;
  };
  const legL = makeLeg(-1);
  const legR = makeLeg(1);

  // ---- Torso ------------------------------------------------------------
  addMesh(body, track(new THREE.BoxGeometry(0.56, 0.62, 0.33)), jacketMat, 0, 1.17, 0);
  addMesh(body, track(new THREE.BoxGeometry(0.575, 0.09, 0.345)), stripeMat, 0, 1.36, 0);
  addMesh(body, track(new THREE.BoxGeometry(0.4, 0.1, 0.36)), bootMat, 0, 0.87, 0);

  // ---- Arms -------------------------------------------------------------
  const armGeo = track(new THREE.BoxGeometry(0.15, 0.56, 0.17));
  const handGeo = track(new THREE.SphereGeometry(0.09, 10, 8));
  const makeArm = (side: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(0.355 * side, 1.4, 0);
    addMesh(pivot, armGeo, jacketMat, 0, -0.28, 0);
    addMesh(pivot, handGeo, skinMat, 0, -0.58, 0);
    body.add(pivot);
    return pivot;
  };
  const armL = makeArm(-1);
  const armR = makeArm(1);

  // ---- Head -------------------------------------------------------------
  const head = new THREE.Group();
  head.position.set(0, 1.58, 0);
  body.add(head);
  const headGeo = track(new THREE.SphereGeometry(0.215, 16, 12));
  const skull = addMesh(head, headGeo, skinMat, 0, 0.15, 0);
  skull.scale.set(1, 1.06, 0.97);
  // Hair cap around the back/top of the skull.
  const hairGeo = track(new THREE.SphereGeometry(0.226, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52));
  const hair = addMesh(head, hairGeo, hairMat, 0, 0.155, -0.008);
  hair.rotation.x = -0.22;
  const eyeGeo = track(new THREE.SphereGeometry(0.03, 8, 6));
  addMesh(head, eyeGeo, eyeMat, -0.075, 0.17, 0.19);
  addMesh(head, eyeGeo, eyeMat, 0.075, 0.17, 0.19);
  const noseGeo = track(new THREE.ConeGeometry(0.032, 0.07, 6));
  const nose = addMesh(head, noseGeo, skinMat, 0, 0.115, 0.21);
  nose.rotation.x = Math.PI / 2;
  addMesh(head, track(new THREE.SphereGeometry(0.055, 8, 6)), skinMat, -0.215, 0.14, 0);
  addMesh(head, track(new THREE.SphereGeometry(0.055, 8, 6)), skinMat, 0.215, 0.14, 0);

  // ---- Accessories (all built once, visibility toggled by setLook) ------
  // Explorer hat
  const hat = new THREE.Group();
  addMesh(hat, track(new THREE.CylinderGeometry(0.42, 0.44, 0.05, 18)), hatMat, 0, 0.27, 0);
  addMesh(hat, track(new THREE.CylinderGeometry(0.2, 0.25, 0.22, 16)), hatMat, 0, 0.4, 0);
  addMesh(hat, track(new THREE.CylinderGeometry(0.255, 0.255, 0.05, 16)), strapMat, 0, 0.31, 0);
  head.add(hat);

  // Backpack on the torso
  const pack = new THREE.Group();
  addMesh(pack, track(new THREE.BoxGeometry(0.46, 0.56, 0.24)), packMat, 0, 1.2, -0.29);
  const roll = addMesh(pack, track(new THREE.CylinderGeometry(0.1, 0.1, 0.5, 10)), strapMat, 0, 1.53, -0.29);
  roll.rotation.z = Math.PI / 2;
  addMesh(pack, track(new THREE.BoxGeometry(0.06, 0.6, 0.05)), strapMat, -0.24, 1.2, 0.18);
  addMesh(pack, track(new THREE.BoxGeometry(0.06, 0.6, 0.05)), strapMat, 0.24, 1.2, 0.18);
  body.add(pack);

  // Scarf
  const scarf = new THREE.Group();
  const scarfRing = addMesh(scarf, track(new THREE.TorusGeometry(0.24, 0.075, 8, 16)), scarfMat, 0, 1.47, 0);
  scarfRing.rotation.x = Math.PI / 2;
  const scarfTail = addMesh(scarf, track(new THREE.BoxGeometry(0.15, 0.52, 0.06)), scarfMat, 0.17, 1.24, -0.19);
  scarfTail.rotation.x = 0.18;
  body.add(scarf);

  // Crown
  const crown = new THREE.Group();
  addMesh(crown, track(new THREE.CylinderGeometry(0.22, 0.235, 0.12, 16, 1, true)), crownMat, 0, 0.38, 0);
  const spikeGeo = track(new THREE.ConeGeometry(0.05, 0.13, 6));
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    addMesh(crown, spikeGeo, crownMat, Math.sin(a) * 0.21, 0.5, Math.cos(a) * 0.21);
  }
  head.add(crown);

  // Lantern hanging from the right hand
  const lantern = new THREE.Group();
  lantern.position.set(0, -0.6, 0.02);
  addMesh(lantern, track(new THREE.CylinderGeometry(0.015, 0.015, 0.22, 6)), metalMat, 0, -0.11, 0);
  addMesh(lantern, track(new THREE.CylinderGeometry(0.095, 0.085, 0.05, 10)), metalMat, 0, -0.22, 0);
  addMesh(lantern, track(new THREE.SphereGeometry(0.085, 10, 8)), glowMat, 0, -0.31, 0);
  addMesh(lantern, track(new THREE.CylinderGeometry(0.07, 0.1, 0.05, 10)), metalMat, 0, -0.41, 0);
  armR.add(lantern);

  const accessories: Record<AccessoryId, THREE.Group | null> = {
    none: null,
    hat,
    pack,
    lantern,
    scarf,
    crown,
  };

  // ---- Name tag ---------------------------------------------------------
  let tagTexture: THREE.CanvasTexture | null = null;
  const tagMat = new THREE.SpriteMaterial({ transparent: true, depthWrite: false });
  const tag = new THREE.Sprite(tagMat);
  tag.scale.set(2.7, 0.68, 1);
  tag.position.set(0, 2.34, 0);
  lift.add(tag);

  function setName(name: string, opts: RigOptions = {}) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, 512, 128);
      const label = `${opts.isHost ? '👑 ' : ''}${name}${opts.isYou ? '  (you)' : ''}`;
      ctx.font = '600 54px system-ui, -apple-system, "Segoe UI", sans-serif';
      const width = Math.min(500, ctx.measureText(label).width + 56);
      const x = (512 - width) / 2;
      const r = 34;
      ctx.fillStyle = opts.isYou ? 'rgba(18, 70, 44, 0.88)' : 'rgba(10, 34, 24, 0.76)';
      ctx.beginPath();
      ctx.moveTo(x + r, 18);
      ctx.lineTo(x + width - r, 18);
      ctx.quadraticCurveTo(x + width, 18, x + width, 18 + r);
      ctx.lineTo(x + width, 110 - r);
      ctx.quadraticCurveTo(x + width, 110, x + width - r, 110);
      ctx.lineTo(x + r, 110);
      ctx.quadraticCurveTo(x, 110, x, 110 - r);
      ctx.lineTo(x, 18 + r);
      ctx.quadraticCurveTo(x, 18, x + r, 18);
      ctx.closePath();
      ctx.fill();
      ctx.lineWidth = opts.isHost ? 5 : 3;
      ctx.strokeStyle = opts.isHost ? 'rgba(246, 195, 67, 0.95)' : 'rgba(140, 235, 170, 0.7)';
      ctx.stroke();
      ctx.fillStyle = opts.isHost ? '#ffe08a' : opts.isYou ? '#c6ffd9' : '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, 256, 66, 470);
    }
    const next = new THREE.CanvasTexture(canvas);
    next.colorSpace = THREE.SRGBColorSpace;
    next.needsUpdate = true;
    const previous = tagTexture;
    tagTexture = next;
    tagMat.map = next;
    tagMat.needsUpdate = true;
    previous?.dispose();
  }

  setName(options.name ?? 'Player', options);

  function setLook(look: CharacterLook) {
    rig.look = look;
    const c = outfitColors(look.outfit);
    jacketMat.color.set(c.jacket);
    pantsMat.color.set(c.pants);
    packMat.color.set(c.pack);
    hatMat.color.set(new THREE.Color(c.jacket).offsetHSL(0, -0.05, -0.12));
    stripeMat.color.set(new THREE.Color(c.jacket).offsetHSL(0, 0, 0.14));
    for (const key of Object.keys(accessories) as AccessoryId[]) {
      const group = accessories[key];
      if (group) group.visible = key === look.accessory;
    }
  }

  // ---- Animation --------------------------------------------------------
  let t = Math.random() * 4;
  let phase = Math.random() * 6;
  const cur = {
    legL: 0,
    legR: 0,
    armL: 0,
    armR: 0,
    armLz: 0.09,
    armRz: -0.09,
    bodyY: 0,
    bodyX: 0,
    bodyZ: 0,
    headX: 0,
    headY: 0,
  };

  function update(dt: number, anim: CharacterAnim) {
    t += dt;
    const k = 1 - Math.exp(-dt * 14);
    let target = {
      legL: 0,
      legR: 0,
      armL: 0,
      armR: 0,
      armLz: 0.09,
      armRz: -0.09,
      bodyY: 0,
      bodyX: 0,
      bodyZ: 0,
      headX: 0,
      headY: 0,
    };

    if (anim === 'walk' || anim === 'run') {
      const run = anim === 'run';
      phase += dt * (run ? 12.5 : 8.2);
      const amp = run ? 1.05 : 0.62;
      const s = Math.sin(phase);
      target = {
        legL: s * amp,
        legR: -s * amp,
        armL: -s * amp * 0.85,
        armR: s * amp * 0.85,
        armLz: 0.12,
        armRz: -0.12,
        bodyY: Math.abs(Math.sin(phase)) * (run ? 0.07 : 0.045),
        bodyX: run ? 0.16 : 0.06,
        bodyZ: s * 0.03,
        headX: run ? -0.1 : -0.03,
        headY: 0,
      };
    } else if (anim === 'jump') {
      target = {
        legL: -0.7,
        legR: 0.4,
        armL: -2.3,
        armR: -2.1,
        armLz: 0.5,
        armRz: -0.5,
        bodyY: 0.03,
        bodyX: 0.04,
        bodyZ: 0,
        headX: 0.05,
        headY: 0,
      };
    } else {
      // idle: gentle breathing, small arm sway and a slow look around
      target = {
        legL: 0,
        legR: 0,
        armL: 0.05 + Math.sin(t * 1.7) * 0.06,
        armR: -0.05 - Math.sin(t * 1.7) * 0.06,
        armLz: 0.1 + Math.sin(t * 1.5) * 0.03,
        armRz: -0.1 - Math.sin(t * 1.5) * 0.03,
        bodyY: Math.sin(t * 1.9) * 0.012,
        bodyX: 0,
        bodyZ: 0,
        headX: Math.sin(t * 0.9) * 0.03,
        headY: Math.sin(t * 0.55) * 0.24,
      };
    }

    cur.legL += (target.legL - cur.legL) * k;
    cur.legR += (target.legR - cur.legR) * k;
    cur.armL += (target.armL - cur.armL) * k;
    cur.armR += (target.armR - cur.armR) * k;
    cur.armLz += (target.armLz - cur.armLz) * k;
    cur.armRz += (target.armRz - cur.armRz) * k;
    cur.bodyY += (target.bodyY - cur.bodyY) * k;
    cur.bodyX += (target.bodyX - cur.bodyX) * k;
    cur.bodyZ += (target.bodyZ - cur.bodyZ) * k;
    cur.headX += (target.headX - cur.headX) * k;
    cur.headY += (target.headY - cur.headY) * k;

    legL.rotation.x = cur.legL;
    legR.rotation.x = cur.legR;
    armL.rotation.x = cur.armL;
    armR.rotation.x = cur.armR;
    armL.rotation.z = cur.armLz;
    armR.rotation.z = cur.armRz;
    body.position.y = cur.bodyY;
    body.rotation.x = cur.bodyX;
    body.rotation.z = cur.bodyZ;
    head.rotation.x = cur.headX;
    head.rotation.y = cur.headY;

    // The lantern swings with the arm — tiny opposite rotation adds life.
    if (lantern.visible) lantern.rotation.x = -cur.armR * 0.35;
  }

  const rig: CharacterRig = {
    root,
    look: initialLook,
    setLook,
    setName,
    setAirborne(y: number) {
      lift.position.y = y;
    },
    update,
    dispose() {
      tagTexture?.dispose();
      tagMat.dispose();
      shadowMat.dispose();
      for (const m of materials) m.dispose();
      for (const g of geometries) g.dispose();
      root.removeFromParent();
    },
  };
  setLook(initialLook);
  return rig;
}
