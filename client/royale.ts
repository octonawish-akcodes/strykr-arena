// STRYKR Royale rendering: island terrain, sea, instanced forests, storm wall, next-circle ring,
// the drop plane, ground loot, ability effects (walls, smoke, scans), parachutes, and the
// island map image used by the minimap and the full-screen map (M).

import * as THREE from 'three';
import type { MapDef } from '../shared/map.ts';
import { PLANE_ALT } from '../shared/physics.ts';
import { heightAt, type Terrain } from '../shared/terrain.ts';
import { EMBER_ROADS } from '../shared/maps/ember.ts';
import {
  ITEM_KINDS, RARITY_COLOR, SMOKE_MS, itemLabel, itemRarity, wallBox, type BrFx, type ItemKind, type RoyaleInfo, type SnapItem,
} from '../shared/royale.ts';
import type { SnapPlayer } from '../shared/protocol.ts';
import type { Avatar } from './world.ts';

// ------------------------------------------------------------------ helpers

function hash2(x: number, z: number) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, z: number) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function segDist(px: number, pz: number, a: [number, number], b: [number, number]) {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2));
  return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t));
}
function roadDist(x: number, z: number) {
  let d = Infinity;
  for (const r of EMBER_ROADS) for (let i = 0; i < r.length - 1; i++) d = Math.min(d, segDist(x, z, r[i], r[i + 1]));
  return d;
}
function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, n: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
const softTex = canvasTex(64, (g, n) => {
  const grd = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.5, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, n, n);
});

// ------------------------------------------------------------------ terrain colours

const C = {
  deep: new THREE.Color(0x1d5f7a), shallow: new THREE.Color(0x3fb8b0), wetSand: new THREE.Color(0xc9b483), sand: new THREE.Color(0xe6d4a2),
  grassA: new THREE.Color(0x7fae4c), grassB: new THREE.Color(0x5e9140), grassC: new THREE.Color(0x9bb85a), wheat: new THREE.Color(0xd9b85c),
  dirt: new THREE.Color(0xa3845a), road: new THREE.Color(0xb39a72), rock: new THREE.Color(0x8d9198), rockDark: new THREE.Color(0x6c727b),
  town: new THREE.Color(0xb7a98c),
};

function terrainColor(T: Terrain, map: MapDef, x: number, z: number, h: number, slope: number, out: THREE.Color) {
  if (h < -0.4) return out.copy(C.deep).lerp(C.shallow, THREE.MathUtils.smoothstep(h, -7, -0.4));
  if (h < 0.6) return out.copy(C.wetSand);
  const dCoast = Math.hypot(x, z) / T.islandR;
  if (h < 2.2 && dCoast > 0.8) return out.copy(C.sand).lerp(C.grassC, THREE.MathUtils.smoothstep(h, 1.4, 2.2));
  if (slope > 0.75) return out.copy(C.rock).lerp(C.rockDark, vnoise(x / 6, z / 6));
  const n = vnoise(x / 40, z / 40), m = vnoise(x / 9 + 50, z / 9);
  out.copy(C.grassA).lerp(C.grassB, n).lerp(C.grassC, m * 0.35);
  if (slope > 0.5) out.lerp(C.rock, (slope - 0.5) * 2.5);
  // Amberfield wheat fields: striped rectangles around the farms
  const am = map.pois?.find((p) => p.name === 'AMBERFIELD');
  if (am && Math.hypot(x - am.x, z - am.z) < am.r + 25 && vnoise(x / 28, z / 28) > 0.45 && Math.abs(Math.sin((x + z) / 3)) > 0.15) out.copy(C.wheat).lerp(C.grassC, m * 0.3);
  for (const p of map.pois ?? []) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r * 0.95 && p.name !== 'AMBERFIELD') out.lerp(C.town, 0.35 * (1 - d / p.r));
  }
  const rd = roadDist(x, z);
  if (rd < 3.2) out.copy(C.road).lerp(C.dirt, vnoise(x / 3, z / 3) * 0.4);
  else if (rd < 4.5) out.lerp(C.dirt, 0.5);
  return out;
}

function buildTerrainMesh(T: Terrain, map: MapDef): THREE.Mesh {
  const n = T.res, half = T.size / 2;
  const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2);
  const c = new THREE.Color();
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    const x = -half + i * T.step, z = -half + j * T.step, h = T.heights[k];
    pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
    uv[k * 2] = x / 6; uv[k * 2 + 1] = z / 6;
    const hx = T.heights[j * n + Math.min(n - 1, i + 1)] - T.heights[j * n + Math.max(0, i - 1)];
    const hz = T.heights[Math.min(n - 1, j + 1) * n + i] - T.heights[Math.max(0, j - 1) * n + i];
    const slope = Math.hypot(hx, hz) / (2 * T.step);
    terrainColor(T, map, x, z, h, slope, c);
    const v = 0.94 + hash2(i, j) * 0.1;
    col[k * 3] = c.r * v; col[k * 3 + 1] = c.g * v; col[k * 3 + 2] = c.b * v;
  }
  const idx = new Uint32Array((n - 1) * (n - 1) * 6);
  let q = 0;
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, d = a + n, e = d + 1;
    idx[q++] = a; idx[q++] = d; idx[q++] = b;
    idx[q++] = b; idx[q++] = d; idx[q++] = e;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  // Grainy detail texture so close-up ground isn't flat colour
  const detail = canvasTex(256, (gg, s) => {
    const img = gg.createImageData(s, s);
    for (let i = 0; i < s * s; i++) {
      const x = i % s, y = Math.floor(i / s);
      const v = 200 + (vnoise(x / 6, y / 6) * 0.6 + hash2(x, y) * 0.4) * 55;
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    gg.putImageData(img, 0, 0);
  });
  detail.colorSpace = THREE.SRGBColorSpace;
  detail.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: detail, roughness: 0.96, metalness: 0 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function buildSea(): THREE.Mesh {
  const normal = canvasTex(256, (g, s) => {
    const img = g.createImageData(s, s);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const f = (a: number, b: number) => Math.sin(a * 0.12 + Math.cos(b * 0.07) * 2) * 0.5 + vnoise(a / 9, b / 9) * 0.5;
      const dx = f(x + 1, y) - f(x - 1, y), dy = f(x, y + 1) - f(x, y - 1);
      const i = (y * s + x) * 4;
      img.data[i] = 128 + dx * 90; img.data[i + 1] = 128 + dy * 90; img.data[i + 2] = 255; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
  });
  normal.repeat.set(160, 160);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x2a93b8, roughness: 0.08, metalness: 0.05, transparent: true, opacity: 0.82,
    normalMap: normal, normalScale: new THREE.Vector2(0.35, 0.35),
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), mat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = 0;
  sea.renderOrder = 1;
  return sea;
}

function buildTrees(map: MapDef): THREE.Group {
  const g = new THREE.Group();
  const trees = map.trees ?? [];
  const trunkGeo = new THREE.CylinderGeometry(0.2, 0.32, 4.6, 6).translate(0, 2.3, 0);
  const leafGeo = mergeGeos([
    new THREE.IcosahedronGeometry(2.2, 1).translate(0, 5.6, 0),
    new THREE.IcosahedronGeometry(1.7, 1).translate(1.1, 4.8, 0.4),
    new THREE.IcosahedronGeometry(1.6, 1).translate(-1.0, 5.0, -0.6),
  ]);
  const pineGeo = mergeGeos([
    new THREE.ConeGeometry(2.4, 3.4, 7).translate(0, 3.6, 0),
    new THREE.ConeGeometry(1.9, 3.0, 7).translate(0, 5.4, 0),
    new THREE.ConeGeometry(1.3, 2.6, 7).translate(0, 7.0, 0),
  ]);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a32, roughness: 0.9 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, flatShading: true });
  const broad = trees.filter((t) => t.kind === 0), pines = trees.filter((t) => t.kind !== 0);
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  const leaves = new THREE.InstancedMesh(leafGeo, leafMat, broad.length);
  const needles = new THREE.InstancedMesh(pineGeo, leafMat, pines.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const col = new THREE.Color();
  let bi = 0, pi = 0;
  trees.forEach((t, i) => {
    q.setFromAxisAngle(up, hash2(t.x, t.z) * Math.PI * 2);
    s.setScalar(t.s);
    p.set(t.x, t.y - 0.2, t.z);
    m.compose(p, q, s);
    trunks.setMatrixAt(i, m);
    const v = hash2(t.z, t.x);
    if (t.kind === 0) {
      leaves.setMatrixAt(bi, m);
      leaves.setColorAt(bi++, col.setHSL(0.23 + v * 0.07, 0.5 + v * 0.15, 0.27 + v * 0.1, THREE.SRGBColorSpace));
    } else {
      needles.setMatrixAt(pi, m);
      needles.setColorAt(pi++, col.setHSL(0.36 + v * 0.04, 0.42, 0.2 + v * 0.07, THREE.SRGBColorSpace));
    }
  });
  for (const im of [trunks, leaves, needles]) {
    im.castShadow = true;
    im.receiveShadow = true;
    im.frustumCulled = false;
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    g.add(im);
  }
  return g;
}

function mergeGeos(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [];
  for (const geo of list) {
    const gg = geo.index ? geo.toNonIndexed() : geo;
    pos.push(...(gg.attributes.position.array as Float32Array));
    nor.push(...(gg.attributes.normal.array as Float32Array));
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}

// ------------------------------------------------------------------ storm wall

const STORM_VERT = `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const STORM_FRAG = `
  uniform float time; uniform vec3 col; varying vec2 vUv; varying vec3 vW;
  void main(){
    float band = 0.5 + 0.5 * sin(vUv.x * 900.0 + time * 1.5 + sin(vUv.y * 20.0 + time) * 2.0);
    float rise = fract(vUv.y * 8.0 - time * 0.25);
    float a = 0.22 + 0.18 * band * smoothstep(0.0, 0.4, rise) * (1.0 - rise);
    a *= smoothstep(1.0, 0.55, vUv.y);
    float bolt = step(0.985, fract(sin(floor(vUv.x * 300.0) * 12.9898 + floor(time * 6.0)) * 43758.5453));
    vec3 c = col + bolt * vec3(0.9, 0.9, 1.0) * smoothstep(0.2, 0.0, abs(fract(vUv.y * 3.0 + time) - 0.5));
    gl_FragColor = vec4(c, clamp(a + bolt * 0.5, 0.0, 0.9));
  }`;

// ------------------------------------------------------------------ items

const ITEM_GEO: Record<ItemKind, THREE.BufferGeometry> = {
  weapon: new THREE.BoxGeometry(0.95, 0.16, 0.26),
  ammo: new THREE.BoxGeometry(0.34, 0.24, 0.22),
  armor: new THREE.BoxGeometry(0.55, 0.62, 0.2),
  bandage: new THREE.CylinderGeometry(0.12, 0.12, 0.2, 10),
  medkit: new THREE.BoxGeometry(0.46, 0.3, 0.3),
  plate: new THREE.BoxGeometry(0.42, 0.5, 0.06),
};
const BASE_COLOR: Record<ItemKind, number> = { weapon: 0x2a2e38, ammo: 0x9a8a4a, armor: 0x3a4a5e, bandage: 0xf2efe6, medkit: 0xf4f4f4, plate: 0x6d7f98 };
const rarityMats = RARITY_COLOR.map((c) => new THREE.SpriteMaterial({ map: softTex, color: new THREE.Color(c), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 }));
const itemMats = new Map<string, THREE.MeshStandardMaterial>();
function itemMat(kind: ItemKind, rarity: number) {
  const key = `${kind}|${rarity}`;
  let m = itemMats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: BASE_COLOR[kind], emissive: new THREE.Color(RARITY_COLOR[rarity]), emissiveIntensity: 0.35, roughness: 0.5, metalness: 0.3 });
    itemMats.set(key, m);
  }
  return m;
}
export interface GroundItem { id: number; kind: ItemKind; w: number; n: number; x: number; y: number; z: number }

// ------------------------------------------------------------------ the scene

export class RoyaleScene {
  group = new THREE.Group();
  private terrain: THREE.Mesh;
  private sea: THREE.Mesh;
  private seabed: THREE.Mesh;
  private storm: THREE.Mesh;
  private stormMat: THREE.ShaderMaterial;
  private ring: THREE.LineLoop;
  private ringKey = '';
  private plane: THREE.Group;
  private items = new Map<number, { g: THREE.Group; it: GroundItem }>();
  private fx = new Map<number, { obj: THREE.Object3D; f: BrFx; born: number }>();
  private chutes = new Map<number, THREE.Object3D>();
  private map: MapDef;
  private planeVel = new THREE.Vector3();

  constructor(map: MapDef) {
    this.map = map;
    const T = map.terrain!;
    this.terrain = buildTerrainMesh(T, map);
    this.sea = buildSea();
    // Seabed beyond the terrain grid, so there's no visible edge under the water
    this.seabed = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: 0x1a566e, roughness: 1 }));
    this.seabed.rotation.x = -Math.PI / 2;
    this.seabed.position.y = -7.15;
    this.group.add(this.terrain, this.seabed, this.sea, buildTrees(map));

    this.stormMat = new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, col: { value: new THREE.Color(0x6a5cff) } },
      vertexShader: STORM_VERT, fragmentShader: STORM_FRAG,
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
    });
    this.storm = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 160, 1, true), this.stormMat);
    this.storm.renderOrder = 5;
    this.storm.visible = false;
    this.group.add(this.storm);
    this.ring = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, fog: false }));
    this.ring.visible = false;
    this.group.add(this.ring);

    // Drop plane: chunky cargo plane in STRYKR colours
    this.plane = new THREE.Group();
    const white = new THREE.MeshStandardMaterial({ color: 0xe9ecf2, roughness: 0.5, metalness: 0.2 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xffd400, roughness: 0.5, emissive: 0x332a00 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x23262f, roughness: 0.6 });
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = false; this.plane.add(m); return m;
    };
    add(new THREE.CylinderGeometry(2.2, 1.6, 22, 12).rotateX(Math.PI / 2), white, 0, 0, 0);
    add(new THREE.ConeGeometry(2.2, 4, 12).rotateX(-Math.PI / 2), white, 0, 0, -13);
    add(new THREE.BoxGeometry(30, 0.5, 4), white, 0, 0.6, -1);
    add(new THREE.BoxGeometry(30.2, 0.52, 0.8), yellow, 0, 0.62, -3);
    add(new THREE.BoxGeometry(10, 0.4, 2.4), white, 0, 1, 10);
    add(new THREE.BoxGeometry(0.4, 4.5, 3), yellow, 0, 3, 10);
    for (const x of [-7, 7]) add(new THREE.CylinderGeometry(0.9, 0.9, 3.4, 10).rotateX(Math.PI / 2), dark, x, 0, -2.5);
    add(new THREE.BoxGeometry(4.6, 1.2, 0.2), dark, 0, 0.6, -14.5); // cockpit glass
    this.plane.visible = false;
    this.group.add(this.plane);
  }

  dispose(parent: THREE.Object3D) {
    parent.remove(this.group);
    this.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }

  // ---------------------------------------------------------------- loot

  setItems(list: SnapItem[]) {
    const seen = new Set<number>();
    for (const [id, ki, w, n, x, y, z] of list) {
      seen.add(id);
      const kind = ITEM_KINDS[ki];
      const cur = this.items.get(id);
      if (cur) { cur.it.n = n; continue; }
      const it: GroundItem = { id, kind, w, n, x, y, z };
      const g = new THREE.Group();
      const rarity = itemRarity(kind, w);
      const mesh = new THREE.Mesh(ITEM_GEO[kind], itemMat(kind, rarity));
      mesh.position.y = 0.35;
      mesh.castShadow = true;
      g.add(mesh);
      const glow = new THREE.Sprite(rarityMats[rarity]);
      glow.scale.setScalar(rarity >= 2 ? 1.5 : 1);
      glow.position.y = 0.3;
      g.add(glow);
      if (rarity >= 3) {
        const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6, 6, 1, true), new THREE.MeshBasicMaterial({ color: RARITY_COLOR[rarity], transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
        beam.position.y = 3;
        g.add(beam);
      }
      g.position.set(x, y, z);
      g.userData.phase = Math.random() * 6;
      this.group.add(g);
      this.items.set(id, { g, it });
    }
    for (const [id, v] of this.items) if (!seen.has(id)) { this.group.remove(v.g); this.items.delete(id); }
  }

  clearItems() { for (const v of this.items.values()) this.group.remove(v.g); this.items.clear(); }

  /** The item a player would grab: nearest within reach, favouring the crosshair. */
  focusItem(x: number, y: number, z: number, yaw: number): GroundItem | null {
    let best: GroundItem | null = null, bestScore = Infinity;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    for (const { it } of this.items.values()) {
      const dx = it.x - x, dz = it.z - z, d = Math.hypot(dx, dz);
      if (d > 2.6 || Math.abs(it.y - y) > 1.8) continue;
      const score = d - ((dx * fx + dz * fz) / (d || 1)) * 1.5;
      if (score < bestScore) { bestScore = score; best = it; }
    }
    return best;
  }

  // ---------------------------------------------------------------- per frame

  update(dt: number, info: RoyaleInfo | undefined, cam: THREE.Camera, t: number) {
    this.stormMat.uniforms.time.value = t;
    const sea = this.sea.material as THREE.MeshStandardMaterial;
    if (sea.normalMap) { sea.normalMap.offset.x = t * 0.004; sea.normalMap.offset.y = t * 0.003; }
    this.sea.position.x = Math.round(cam.position.x / 40) * 40; // keep the huge sea plane centred
    this.sea.position.z = Math.round(cam.position.z / 40) * 40;
    this.seabed.position.x = this.sea.position.x;
    this.seabed.position.z = this.sea.position.z;
    for (const { g } of this.items.values()) {
      g.children[0].rotation.y += dt * 0.8;
      g.children[0].position.y = 0.35 + Math.sin(t * 2 + g.userData.phase) * 0.05;
    }
    if (!info) { this.storm.visible = this.ring.visible = this.plane.visible = false; return; }
    const z = info.zone;
    this.storm.visible = z.r < 590;
    this.storm.position.set(z.x, 150, z.z);
    this.storm.scale.set(Math.max(0.5, z.r), 420, Math.max(0.5, z.r));
    // Next circle on the ground
    const key = `${z.nx}|${z.nz}|${z.nr}`;
    if (key !== this.ringKey) {
      this.ringKey = key;
      const pts: number[] = [];
      const T = this.map.terrain!;
      for (let i = 0; i < 180; i++) {
        const a = (i / 180) * Math.PI * 2;
        const x = z.nx + Math.cos(a) * z.nr, zz = z.nz + Math.sin(a) * z.nr;
        pts.push(x, Math.max(0.3, heightAt(T, x, zz)) + 0.6, zz);
      }
      this.ring.geometry.dispose();
      this.ring.geometry = new THREE.BufferGeometry();
      this.ring.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    }
    this.ring.visible = z.nr > 0 && z.ph < 6;
    // Plane (extrapolated between snapshots)
    const pl = info.plane;
    this.plane.visible = pl.active;
    if (pl.active) {
      this.planeVel.set(pl.dx * pl.speed, 0, pl.dz * pl.speed);
      const target = new THREE.Vector3(pl.x, PLANE_ALT + 3, pl.z);
      if (this.plane.position.distanceTo(target) > 30) this.plane.position.copy(target);
      else this.plane.position.addScaledVector(this.planeVel, dt).lerp(target, Math.min(1, dt * 2));
      this.plane.rotation.y = Math.atan2(-pl.dx, -pl.dz);
    }
    this.updateFx(info.fx, dt, t);
  }

  private updateFx(list: BrFx[], dt: number, t: number) {
    const seen = new Set<number>();
    for (const f of list) {
      seen.add(f.id);
      let e = this.fx.get(f.id);
      if (!e) {
        e = { obj: this.makeFx(f), f, born: t };
        this.group.add(e.obj);
        this.fx.set(f.id, e);
      }
      e.f = f;
      if (f.k === 'smoke') {
        const fade = Math.min(1, (t - e.born) * 1.5) * Math.min(1, f.ms / 1500);
        e.obj.children.forEach((c, i) => {
          const sp = c as THREE.Sprite;
          sp.material.opacity = 0.9 * fade;
          sp.position.y += dt * 0.15 * ((i % 3) + 1) * 0.3;
        });
      } else if (f.k === 'scan') {
        const age = t - e.born;
        const k = Math.min(1, age / 1.2);
        e.obj.scale.setScalar(Math.max(0.01, k * (f.r ?? 45)));
        ((e.obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.6 * (1 - k);
      } else if (f.k === 'wall') {
        ((e.obj as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = 0.32 + Math.sin(t * 6) * 0.05;
      }
    }
    for (const [id, e] of this.fx) if (!seen.has(id)) { this.group.remove(e.obj); this.fx.delete(id); }
  }

  private makeFx(f: BrFx): THREE.Object3D {
    if (f.k === 'wall') {
      const b = wallBox(f);
      const geo = new THREE.BoxGeometry(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x29e3ff, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }));
      m.position.set((b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0xbff8ff }));
      m.add(edges);
      return m;
    }
    if (f.k === 'smoke') {
      const g = new THREE.Group();
      const r = f.r ?? 7;
      for (let i = 0; i < 26; i++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xb8bcc8, transparent: true, opacity: 0, depthWrite: false }));
        const a = Math.random() * Math.PI * 2, b = Math.acos(Math.random() * 2 - 1), d = Math.cbrt(Math.random()) * r * 0.75;
        sp.position.set(Math.sin(b) * Math.cos(a) * d, Math.abs(Math.cos(b)) * d * 0.7, Math.sin(b) * Math.sin(a) * d);
        sp.scale.setScalar(r * (0.9 + Math.random() * 0.6));
        g.add(sp);
      }
      g.position.set(f.x, f.y - 1, f.z);
      return g;
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 96), new THREE.MeshBasicMaterial({ color: 0xb065ff, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(f.x, f.y + 0.5, f.z);
    return ring;
  }

  /** Walls block bullets client-side too (tracers stop on them). */
  wallsHit(o: number[], d: number[], maxT: number, rayAabb: (o: [number, number, number], d: [number, number, number], mn: [number, number, number], mx: [number, number, number]) => number): number {
    let best = maxT;
    for (const { f } of this.fx.values()) {
      if (f.k !== 'wall') continue;
      const b = wallBox(f);
      const t = rayAabb(o as [number, number, number], d as [number, number, number], b.min, b.max);
      if (t >= 0 && t < best) best = t;
    }
    return best;
  }

  // ---------------------------------------------------------------- avatars: parachutes, freefall, knocked

  decorate(a: Avatar, p: SnapPlayer) {
    let chute = this.chutes.get(p.id);
    if (p.dp === 3) {
      if (!chute) {
        chute = makeChute(p.id);
        this.chutes.set(p.id, chute);
      }
      if (chute.parent !== a.group) a.group.add(chute);
      chute.visible = true;
    } else if (chute) chute.visible = false;
    if (p.dp === 2) a.group.rotation.x = -1.25; // skydiving, belly down
    else if (p.dn && p.a) { a.group.rotation.x = 1.2; a.group.position.y += 0.25; }
  }
}

const CHUTE_COLORS = [0xffd400, 0x29e3ff, 0xff3d9a, 0x5dff6e, 0xff7a1a];
function makeChute(id: number): THREE.Object3D {
  const g = new THREE.Group();
  const canopy = new THREE.Mesh(
    new THREE.SphereGeometry(2.6, 18, 8, 0, Math.PI * 2, 0, Math.PI * 0.32),
    new THREE.MeshStandardMaterial({ color: CHUTE_COLORS[id % CHUTE_COLORS.length], side: THREE.DoubleSide, roughness: 0.7 }),
  );
  canopy.scale.set(1.25, 0.8, 0.9);
  canopy.position.y = 2.6;
  g.add(canopy);
  const lineMat = new THREE.LineBasicMaterial({ color: 0x222222 });
  const pts: THREE.Vector3[] = [];
  for (const [x, z] of [[-2.4, -1], [2.4, -1], [-2.4, 1], [2.4, 1]]) pts.push(new THREE.Vector3(0, 1.3, 0), new THREE.Vector3(x, 4.1, z));
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
  return g;
}

// ------------------------------------------------------------------ island map (minimap + full map)

export class IslandMap {
  img = document.createElement('canvas');
  readonly half: number;
  private map: MapDef;
  static readonly RES = 1024;

  constructor(map: MapDef) {
    this.map = map;
    this.half = map.half;
    const N = IslandMap.RES, T = map.terrain!;
    this.img.width = this.img.height = N;
    const g = this.img.getContext('2d')!;
    const data = g.createImageData(N, N);
    const c = new THREE.Color();
    const mpp = (this.half * 2) / N;
    for (let py = 0; py < N; py++) for (let px = 0; px < N; px++) {
      const x = -this.half + px * mpp, z = -this.half + py * mpp;
      const h = heightAt(T, x, z);
      const hx = heightAt(T, x + 2, z) - heightAt(T, x - 2, z), hz = heightAt(T, x, z + 2) - heightAt(T, x, z - 2);
      terrainColor(T, map, x, z, h, Math.hypot(hx, hz) / 4, c);
      const shade = h > 0 ? THREE.MathUtils.clamp(1 + (-hx - hz) * 0.18, 0.7, 1.25) : 1;
      const i = (py * N + px) * 4;
      data.data[i] = Math.min(255, c.r * 255 * shade); data.data[i + 1] = Math.min(255, c.g * 255 * shade); data.data[i + 2] = Math.min(255, c.b * 255 * shade); data.data[i + 3] = 255;
    }
    g.putImageData(data, 0, 0);
    // Buildings (tall boxes) as footprints
    const k = N / (this.half * 2);
    for (const b of map.boxes) {
      if (b.kind === 'clip' || b.max[1] - b.min[1] < 2.2) continue;
      g.fillStyle = b.kind === 'roof' ? 'rgba(150,70,50,0.9)' : b.kind === 'metal' || b.kind === 'roofsheet' ? 'rgba(120,130,145,0.9)' : 'rgba(190,180,165,0.9)';
      g.fillRect((b.min[0] + this.half) * k, (b.min[2] + this.half) * k, Math.max(1, (b.max[0] - b.min[0]) * k), Math.max(1, (b.max[2] - b.min[2]) * k));
    }
  }

  /** World -> pixel on the static image. */
  px(x: number) { return ((x + this.half) / (this.half * 2)) * IslandMap.RES; }

  /** Rotating minimap centred on the player. */
  drawMini(cv: HTMLCanvasElement, x: number, z: number, yaw: number, info: RoyaleInfo | undefined, mates: { x: number; z: number; dn?: boolean }[], pings: { x: number; z: number }[]) {
    const c = cv.getContext('2d')!, w = cv.width, h = cv.height;
    const VIEW = 0.75; // screen px per metre
    const k = VIEW / (IslandMap.RES / (this.half * 2));
    c.clearRect(0, 0, w, h);
    c.save();
    c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2); c.clip();
    c.fillStyle = '#1d5f7a'; c.fillRect(0, 0, w, h);
    c.translate(w / 2, h / 2);
    c.rotate(yaw);
    c.save();
    c.scale(k, k);
    c.drawImage(this.img, -this.px(x), -this.px(z));
    c.restore();
    const W = (wx: number) => (wx - x) * VIEW, Z = (wz: number) => (wz - z) * VIEW;
    if (info) this.zoneShapes(c, info, W, Z, VIEW);
    for (const m of mates) {
      c.fillStyle = m.dn ? '#ff4d5e' : '#4da3ff';
      c.beginPath(); c.arc(W(m.x), Z(m.z), 5, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = '#b065ff';
    for (const e of pings) { c.beginPath(); c.arc(W(e.x), Z(e.z), 5, 0, Math.PI * 2); c.fill(); }
    c.restore();
    c.fillStyle = '#ffd400';
    c.beginPath(); c.moveTo(w / 2, h / 2 - 8); c.lineTo(w / 2 + 6, h / 2 + 6); c.lineTo(w / 2, h / 2 + 3); c.lineTo(w / 2 - 6, h / 2 + 6); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.3)'; c.lineWidth = 2;
    c.beginPath(); c.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2); c.stroke();
    const nx = w / 2 + Math.sin(-yaw) * -(w / 2 - 12), ny = h / 2 - Math.cos(-yaw) * (w / 2 - 12);
    c.fillStyle = '#29e3ff'; c.font = '700 12px "Chakra Petch", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('N', nx, ny);
  }

  /** Full island map (north up). */
  drawFull(cv: HTMLCanvasElement, me: { x: number; z: number; yaw: number } | null, info: RoyaleInfo | undefined, mates: { x: number; z: number; n: string; dn?: boolean }[], marker: { x: number; z: number } | null) {
    const c = cv.getContext('2d')!, S = Math.min(cv.width, cv.height);
    const scale = S / (this.half * 2);
    c.clearRect(0, 0, cv.width, cv.height);
    c.save();
    c.translate((cv.width - S) / 2, (cv.height - S) / 2);
    c.fillStyle = '#1d5f7a'; c.fillRect(0, 0, S, S);
    c.drawImage(this.img, 0, 0, S, S);
    const W = (x: number) => (x + this.half) * scale, Z = (z: number) => (z + this.half) * scale;
    // grid
    c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 1;
    c.font = '600 11px "Chakra Petch", sans-serif'; c.fillStyle = 'rgba(255,255,255,0.5)';
    for (let i = 1; i < 8; i++) {
      const v = (S / 8) * i;
      c.beginPath(); c.moveTo(v, 0); c.lineTo(v, S); c.stroke();
      c.beginPath(); c.moveTo(0, v); c.lineTo(S, v); c.stroke();
    }
    for (let i = 0; i < 8; i++) { c.fillText('ABCDEFGH'[i], (S / 8) * i + 6, 14); c.fillText(String(i + 1), 4, (S / 8) * i + 28); }
    if (info) {
      this.zoneShapes(c, info, W, Z, scale);
      if (info.plane.active) {
        c.strokeStyle = 'rgba(255,212,0,0.8)'; c.setLineDash([8, 6]); c.lineWidth = 2;
        c.beginPath(); c.moveTo(W(info.plane.x), Z(info.plane.z)); c.lineTo(W(info.plane.x + info.plane.dx * 1300), Z(info.plane.z + info.plane.dz * 1300)); c.stroke();
        c.setLineDash([]);
        c.fillStyle = '#ffd400'; c.beginPath(); c.arc(W(info.plane.x), Z(info.plane.z), 6, 0, Math.PI * 2); c.fill();
      }
    }
    // POI names
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const p of this.map.pois ?? []) {
      c.font = `700 ${p.tier === 2 ? 15 : 13}px "Chakra Petch", sans-serif`;
      c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,0.7)'; c.strokeText(p.name, W(p.x), Z(p.z) - 14);
      c.fillStyle = p.tier === 2 ? '#ffd27a' : '#ffffff'; c.fillText(p.name, W(p.x), Z(p.z) - 14);
    }
    if (marker) {
      c.fillStyle = '#ffd400'; c.strokeStyle = '#000'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(W(marker.x), Z(marker.z)); c.lineTo(W(marker.x) - 7, Z(marker.z) - 16); c.lineTo(W(marker.x) + 7, Z(marker.z) - 16); c.closePath(); c.fill(); c.stroke();
    }
    for (const m of mates) {
      c.fillStyle = m.dn ? '#ff4d5e' : '#4da3ff';
      c.beginPath(); c.arc(W(m.x), Z(m.z), 6, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#fff'; c.font = '600 11px "Chakra Petch", sans-serif'; c.fillText(m.n, W(m.x), Z(m.z) + 14);
    }
    if (me) {
      c.save();
      c.translate(W(me.x), Z(me.z)); c.rotate(-me.yaw);
      c.fillStyle = '#ffd400'; c.strokeStyle = '#000'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(0, -11); c.lineTo(8, 8); c.lineTo(0, 4); c.lineTo(-8, 8); c.closePath(); c.fill(); c.stroke();
      c.restore();
    }
    c.restore();
  }

  /** Pixel -> world (full map), for placing a marker. */
  fullToWorld(cv: HTMLCanvasElement, px: number, py: number): { x: number; z: number } | null {
    const S = Math.min(cv.width, cv.height);
    const x = px - (cv.width - S) / 2, y = py - (cv.height - S) / 2;
    if (x < 0 || y < 0 || x > S || y > S) return null;
    return { x: (x / S) * this.half * 2 - this.half, z: (y / S) * this.half * 2 - this.half };
  }

  private zoneShapes(c: CanvasRenderingContext2D, info: RoyaleInfo, W: (x: number) => number, Z: (z: number) => number, k: number) {
    const z = info.zone;
    // storm outside the current circle
    c.save();
    c.fillStyle = 'rgba(106,92,255,0.32)';
    c.beginPath();
    c.rect(W(-5000), Z(-5000), 10000 * k, 10000 * k);
    c.arc(W(z.x), Z(z.z), Math.max(0, z.r * k), 0, Math.PI * 2, true);
    c.fill('evenodd');
    c.restore();
    c.strokeStyle = '#8f7bff'; c.lineWidth = 2;
    c.beginPath(); c.arc(W(z.x), Z(z.z), Math.max(0, z.r * k), 0, Math.PI * 2); c.stroke();
    if (z.nr > 0 && z.ph < 6) {
      c.strokeStyle = '#ffffff'; c.lineWidth = 2;
      c.beginPath(); c.arc(W(z.nx), Z(z.nz), z.nr * k, 0, Math.PI * 2); c.stroke();
    }
  }
}

export const SMOKE_LIFETIME = SMOKE_MS;
export { itemLabel, itemRarity, RARITY_COLOR };
