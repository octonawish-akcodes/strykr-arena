// Anime-style heroes: cel (toon) shading, ink outlines, painted faces with big eyes,
// signature hair + outfits. Built procedurally — no external assets.
// Pivots: root at the feet; hips -> legs / torso -> arms + head; rifle in both hands.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { HEROES, type Hero } from '../shared/modes.ts';

// 3-band toon ramp (hard light/shadow edges = anime look)
const RAMP = (() => {
  const t = new THREE.DataTexture(new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]), 3, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
})();
const toon = (color: number | THREE.Color) => new THREE.MeshToonMaterial({ color, gradientMap: RAMP });
const INK = new THREE.MeshBasicMaterial({ color: 0x14121c, side: THREE.BackSide });

const geoCache = new Map<string, THREE.BufferGeometry>();
const cached = (k: string, make: () => THREE.BufferGeometry) => {
  let g = geoCache.get(k);
  if (!g) { g = make(); g.computeBoundingSphere(); geoCache.set(k, g); }
  return g;
};
const rbox = (w: number, h: number, d: number, r = 0.04) => cached(`b${w}|${h}|${d}|${r}`, () => new RoundedBoxGeometry(w, h, d, 3, r));
const capsule = (r: number, len: number) => cached(`c${r}|${len}`, () => new THREE.CapsuleGeometry(r, len, 4, 12));
const sphere = (r: number) => cached(`s${r}`, () => new THREE.SphereGeometry(r, 20, 14));
const cone = (r: number, h: number) => cached(`k${r}|${h}`, () => new THREE.ConeGeometry(r, h, 8));

/** Painted anime face: big glossy eyes, brows, mouth, blush. */
function faceTexture(h: Hero): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 192;
  const g = c.getContext('2d')!;
  const eye = (cx: number, flip: number) => {
    if (h.mask) {
      g.fillStyle = h.eyes;
      g.shadowColor = h.eyes; g.shadowBlur = 16;
      g.beginPath(); g.ellipse(cx, 92, 26, 8, flip * 0.12, 0, Math.PI * 2); g.fill();
      g.shadowBlur = 0;
      return;
    }
    g.fillStyle = '#ffffff';
    g.beginPath(); g.ellipse(cx, 92, 26, 32, 0, 0, Math.PI * 2); g.fill();
    const grd = g.createLinearGradient(0, 64, 0, 124);
    grd.addColorStop(0, '#11131c'); grd.addColorStop(0.35, h.eyes); grd.addColorStop(1, '#ffffff');
    g.fillStyle = grd;
    g.beginPath(); g.ellipse(cx + flip * 2, 96, 19, 26, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#0b0c12';
    g.beginPath(); g.ellipse(cx + flip * 2, 96, 8, 12, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#ffffff';
    g.beginPath(); g.ellipse(cx - 7 + flip * 2, 84, 7, 9, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(cx + 8 + flip * 2, 108, 3.5, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#14121c'; g.lineWidth = 7; g.lineCap = 'round';
    g.beginPath(); g.ellipse(cx, 92, 28, 33, 0, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
    g.lineWidth = 5;
    g.beginPath(); g.moveTo(cx + flip * 26, 74); g.lineTo(cx + flip * 36, 66); g.stroke();
    g.lineWidth = 6;
    g.beginPath(); g.moveTo(cx - 20, 48 - flip * 2); g.quadraticCurveTo(cx, 40, cx + 22, 50 + flip * 2); g.stroke();
  };
  eye(78, -1);
  eye(178, 1);
  if (!h.mask) {
    g.fillStyle = 'rgba(255,120,140,0.35)';
    g.beginPath(); g.ellipse(52, 138, 22, 9, 0, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.ellipse(204, 138, 22, 9, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#7a3a3a'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(116, 160); g.quadraticCurveTo(128, h.smile ? 170 : 164, 140, 160); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Limb { pivot: THREE.Group; lower: THREE.Group }
type AddFn = (p: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ink?: number) => THREE.Mesh;

export class Character {
  root = new THREE.Group();
  /** Team / player colour (armband). */
  accent: THREE.MeshToonMaterial;
  visor: THREE.MeshStandardMaterial;
  gunMat: THREE.MeshStandardMaterial;
  muzzle: THREE.Object3D;
  hero: number;
  private hips = new THREE.Group();
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private armR = new THREE.Group();
  private armL = new THREE.Group();
  private legL: Limb;
  private legR: Limb;
  private hairBits: THREE.Object3D[] = [];
  private phase = Math.random() * 10;
  private crouchT = 0;
  private deathT = 0;
  private landT = 0;
  private wasGround = true;
  private lastPos = new THREE.Vector3();

  constructor(color: THREE.Color, heroId = 0) {
    this.hero = heroId;
    const h = HEROES[heroId] ?? HEROES[0];
    this.accent = toon(color);
    this.visor = new THREE.MeshStandardMaterial({ color: 0x0b1020, emissive: new THREE.Color(h.eyes), emissiveIntensity: 2 });
    this.gunMat = new THREE.MeshStandardMaterial({ color: 0x1a1d26, roughness: 0.45, metalness: 0.5 });
    const skin = toon(h.skin), jacket = toon(h.jacket), pants = toon(h.pants), boots = toon(0x1d1c24), hair = toon(h.hair), acc = toon(h.trim);

    const add: AddFn = (parent, geo, mat, x, y, z, ink = 0.03) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      if (ink > 0) {
        const o = new THREE.Mesh(geo, INK);
        o.scale.setScalar(1 + ink / Math.max(0.06, geo.boundingSphere?.radius ?? 0.2));
        m.add(o);
      }
      parent.add(m);
      return m;
    };

    // ---- hips + legs
    this.hips.position.y = 0.9;
    this.root.add(this.hips);
    add(this.hips, rbox(0.38, 0.18, 0.24, 0.06), pants, 0, 0, 0);
    add(this.hips, rbox(0.4, 0.05, 0.26, 0.02), boots, 0, 0.08, 0, 0);
    const leg = (x: number): Limb => {
      const pivot = new THREE.Group();
      pivot.position.set(x, -0.04, 0);
      this.hips.add(pivot);
      add(pivot, capsule(0.08, 0.26), pants, 0, -0.2, 0);
      const lower = new THREE.Group();
      lower.position.y = -0.42;
      pivot.add(lower);
      add(lower, capsule(0.07, 0.24), pants, 0, -0.16, 0);
      add(lower, rbox(0.15, 0.14, 0.26, 0.05), boots, 0, -0.4, -0.04);
      add(lower, rbox(0.155, 0.04, 0.2, 0.015), acc, 0, -0.32, -0.02, 0);
      return { pivot, lower };
    };
    this.legL = leg(-0.1);
    this.legR = leg(0.1);

    // ---- torso
    this.hips.add(this.torso);
    add(this.torso, rbox(0.42, 0.48, 0.25, 0.09), jacket, 0, 0.33, 0);
    add(this.torso, rbox(0.06, 0.42, 0.02, 0.01), acc, 0.07, 0.33, -0.13, 0);
    add(this.torso, rbox(0.32, 0.08, 0.26, 0.04), acc, 0, 0.6, 0, 0.02);
    if (h.scarf) {
      const ring = add(this.torso, cached('scarf', () => new THREE.TorusGeometry(0.16, 0.06, 8, 16)), toon(h.scarf), 0, 0.6, 0);
      ring.rotation.x = Math.PI / 2;
      const tail = add(this.torso, rbox(0.1, 0.32, 0.04, 0.02), toon(h.scarf), 0.08, 0.42, 0.16);
      tail.rotation.set(0.25, 0, 0.2);
      this.hairBits.push(tail);
    }

    // ---- head
    this.head.position.y = 0.64;
    this.torso.add(this.head);
    add(this.head, rbox(0.14, 0.1, 0.14, 0.04), skin, 0, 0.02, 0, 0);
    add(this.head, rbox(0.3, 0.32, 0.28, 0.12), skin, 0, 0.21, 0, 0.025);
    const face = new THREE.Mesh(cached('face', () => new THREE.PlaneGeometry(0.28, 0.21)),
      new THREE.MeshBasicMaterial({ map: faceTexture(h), transparent: true, toneMapped: false }));
    face.position.set(0, 0.2, -0.142);
    face.rotation.y = Math.PI;
    this.head.add(face);
    if (h.mask) add(this.head, rbox(0.3, 0.13, 0.05, 0.03), toon(0x15161c), 0, 0.12, -0.13, 0.02);
    this.buildHair(h, hair, add);
    if (h.headphones) {
      const band = add(this.head, cached('band', () => new THREE.TorusGeometry(0.18, 0.025, 6, 20, Math.PI)), toon(0x1a1a22), 0, 0.24, 0, 0);
      band.rotation.y = Math.PI / 2;
      for (const x of [0.165, -0.165]) add(this.head, cached('cup', () => new THREE.CylinderGeometry(0.07, 0.07, 0.05, 16)), acc, x, 0.2, 0).rotation.z = Math.PI / 2;
    }
    if (h.clip) add(this.head, rbox(0.08, 0.025, 0.02, 0.008), toon(h.clip), 0.09, 0.33, -0.12, 0);

    // ---- arms (armband = team / player colour)
    const arm = (g: THREE.Group, x: number, band: boolean) => {
      g.position.set(x, 0.5, 0);
      this.torso.add(g);
      add(g, capsule(0.065, 0.16), jacket, 0, -0.13, 0);
      if (band) add(g, cached('armband', () => new THREE.CylinderGeometry(0.075, 0.075, 0.07, 14)), this.accent, 0, -0.1, 0, 0);
      add(g, capsule(0.055, 0.16), jacket, 0, -0.27, -0.13).rotation.x = Math.PI / 2;
      add(g, sphere(0.06), skin, 0, -0.27, -0.29);
    };
    arm(this.armR, 0.25, true);
    arm(this.armL, -0.25, false);
    // (-z swings the right arm in toward the body, +z the left)
    this.armR.rotation.set(0.35, 0, -0.38);
    this.armL.rotation.set(0.5, 0, 0.62);

    // ---- rifle
    const gun = new THREE.Group();
    gun.position.set(0.06, 0.3, -0.36);
    this.torso.add(gun);
    add(gun, rbox(0.08, 0.12, 0.62, 0.02), this.gunMat, 0, 0, 0, 0.02);
    add(gun, rbox(0.035, 0.035, 0.3, 0.01), this.gunMat, 0, 0.02, -0.44, 0);
    add(gun, rbox(0.05, 0.14, 0.07, 0.015), this.gunMat, 0, -0.12, -0.05, 0);
    add(gun, rbox(0.012, 0.012, 0.4, 0.004), this.visor, 0.045, 0.02, 0, 0);
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0.02, -0.62);
    gun.add(this.muzzle);
  }

  private buildHair(h: Hero, mat: THREE.Material, add: AddFn) {
    const H = this.head;
    const spike = (x: number, y: number, z: number, rx: number, rz: number, len = 0.2, r = 0.07) => {
      const m = add(H, cone(r, len), mat, x, y, z, 0.018);
      m.rotation.set(rx, 0, rz);
      return m;
    };
    if (h.hairStyle === 'hood') {
      add(H, rbox(0.38, 0.4, 0.36, 0.14), mat, 0, 0.24, 0.03, 0.03);
      const inner = new THREE.Mesh(cached('hoodin', () => new THREE.PlaneGeometry(0.3, 0.28)), new THREE.MeshBasicMaterial({ color: 0x08080c }));
      inner.position.set(0, 0.2, -0.149);
      inner.rotation.y = Math.PI;
      H.add(inner);
      return;
    }
    const cap = add(H, sphere(0.175), mat, 0, 0.29, 0.02, 0.022);
    cap.scale.set(1.05, 0.82, 1.08);
    for (const [x, rz] of [[-0.09, 0.35], [0, 0], [0.09, -0.35]] as const) spike(x, 0.31, -0.13, -2.6, rz, 0.17, 0.06);
    if (h.hairStyle === 'spiky') {
      const dirs: [number, number, number, number, number][] = [
        [0, 0.44, 0.02, 0, 0], [-0.12, 0.42, 0.04, 0, 0.7], [0.12, 0.42, 0.04, 0, -0.7], [-0.17, 0.34, 0.05, 0, 1.3],
        [0.17, 0.34, 0.05, 0, -1.3], [0, 0.4, 0.12, 0.8, 0], [-0.1, 0.35, 0.14, 0.9, 0.5], [0.1, 0.35, 0.14, 0.9, -0.5], [0, 0.3, 0.17, 1.6, 0],
      ];
      for (const [x, y, z, rx, rz] of dirs) this.hairBits.push(spike(x, y, z, rx, rz, 0.24, 0.075));
    } else if (h.hairStyle === 'long') {
      const back = add(H, rbox(0.32, 0.5, 0.1, 0.05), mat, 0, 0.08, 0.14, 0.02);
      back.rotation.x = 0.12;
      this.hairBits.push(back);
      for (const x of [-0.16, 0.16]) add(H, rbox(0.06, 0.32, 0.08, 0.03), mat, x, 0.12, -0.06, 0.015);
      const tail = add(H, cone(0.07, 0.42), mat, 0, 0.12, 0.26, 0.02);
      tail.rotation.x = 2.7;
      this.hairBits.push(tail);
    } else if (h.hairStyle === 'messy') {
      const dirs = [[-0.1, 0.4, 0.06, -0.3, 0.9], [0.12, 0.41, 0.0, 0.2, -0.8], [0.02, 0.45, 0.1, 0.5, 0.2], [-0.16, 0.3, 0.1, 0.7, 1.4], [0.16, 0.3, 0.12, 0.6, -1.4], [0, 0.34, 0.17, 1.4, 0.1]];
      for (const [x, y, z, rx, rz] of dirs) this.hairBits.push(spike(x, y, z, rx, rz, 0.18, 0.07));
    } else if (h.hairStyle === 'bob') {
      for (const x of [-0.15, 0.15]) this.hairBits.push(add(H, rbox(0.09, 0.26, 0.24, 0.045), mat, x, 0.17, 0.02, 0.02));
      add(H, rbox(0.3, 0.2, 0.08, 0.04), mat, 0, 0.18, 0.15, 0.02);
    }
  }

  update(dt: number, s: { x: number; y: number; z: number; yaw: number; pitch: number; crouch: boolean; ground: boolean; alive: boolean }) {
    const pos = new THREE.Vector3(s.x, s.y, s.z);
    const speed = dt > 0 ? Math.min(14, Math.hypot(pos.x - this.lastPos.x, pos.z - this.lastPos.z) / dt) : 0;
    this.lastPos.copy(pos);

    if (!s.alive) {
      this.deathT = Math.min(1, this.deathT + dt * 2.5);
      const k = 1 - Math.pow(1 - this.deathT, 3);
      this.root.rotation.x = k * 1.45;
      this.torso.rotation.x = -0.4 * k;
      return;
    }
    this.deathT = 0;
    this.root.rotation.x = 0;
    this.root.position.copy(pos);
    this.root.rotation.y = s.yaw;

    this.crouchT += ((s.crouch ? 1 : 0) - this.crouchT) * Math.min(1, dt * 12);
    const c = this.crouchT;
    this.hips.position.y = 0.9 - c * 0.4;

    const move = s.ground ? Math.min(1, speed / 8) : 0;
    this.phase += dt * (4 + speed * 1.15);
    const swing = Math.sin(this.phase) * 0.75 * move;
    // (+x rotation swings the foot forward; -x bends the shin back)
    this.legL.pivot.rotation.x = swing + c * 1.1;
    this.legR.pivot.rotation.x = -swing + c * 1.1;
    this.legL.lower.rotation.x = -Math.max(0, -Math.sin(this.phase - 1.2)) * move - c * 1.9;
    this.legR.lower.rotation.x = -Math.max(0, Math.sin(this.phase - 1.2)) * move - c * 1.9;
    if (!s.ground) {
      this.legL.pivot.rotation.x = 0.6; this.legR.pivot.rotation.x = -0.15;
      this.legL.lower.rotation.x = -0.9; this.legR.lower.rotation.x = -0.5;
    }
    if (s.ground && !this.wasGround) this.landT = 1;
    this.wasGround = s.ground;
    this.landT = Math.max(0, this.landT - dt * 5);
    this.hips.position.y -= Math.abs(Math.sin(this.phase)) * 0.05 * move + this.landT * 0.08;

    this.torso.rotation.x = s.pitch * 0.45 - move * 0.08 - c * 0.2;
    this.head.rotation.x = s.pitch * 0.55;
    this.torso.rotation.y = Math.sin(this.phase) * 0.06 * move;
    // secondary motion: hair / scarf sway
    const sway = Math.sin(this.phase * 0.5) * 0.08 * (0.3 + move) + (s.ground ? 0 : 0.15);
    for (const b of this.hairBits) {
      b.rotation.z += sway - (b.userData.sw ?? 0);
      b.userData.sw = sway;
    }
  }

  resetDeath() { this.deathT = 0; this.root.rotation.x = 0; }
}
