// Map-building kit — a 140 x 140 m multi-zone map built from axis-aligned boxes.
// The same box list drives collision (client + server) and rendering (client).
//
//            N (-z)
//   RESIDENTIAL  |  OFFICE BLOCK
//   ----------- PLAZA -----------
//   CONSTRUCTION |  WAREHOUSE
//            S (+z)

import { GRAVITY } from './constants.ts';
import type { Terrain } from './terrain.ts';

export type Vec3 = [number, number, number];
export type BoxKind =
  | 'road' | 'tiles' | 'pavement' | 'grass' | 'dirt'
  | 'concrete' | 'brick' | 'plaster' | 'metal' | 'container' | 'wood' | 'paint'
  | 'leaves' | 'trunk' | 'roof' | 'roofsheet' | 'trim' | 'railing' | 'grate' | 'water' | 'pad' | 'snow' | 'snowpile' | 'rock' | 'clip';

export interface Box {
  min: Vec3;
  max: Vec3;
  kind: BoxKind;
  /** Optional colour tint (multiplied with the texture). */
  tint?: number;
  /** Raycast visit stamp (internal). */
  _r?: number;
}

/** Bot navigation hints: pairs of points that are walkable between (doors, stairs). */
export interface NavLink { a: Vec3; b: Vec3 }
export interface Zone { name: string; x0: number; z0: number; x1: number; z1: number }

export interface BuildCtx {
  boxes: Box[];
  links: NavLink[];
  adSlots: AdSlot[];
  pads: JumpPad[];
  pickups: Pickup[];
  barrels: Barrel[];
  decor: Decor[];
  loot: LootSpot[];
  doors: DoorWay[];
  trees: TreeDef[];
}
let ctx: BuildCtx;
/** Start building a new map: all helper calls after this add to it. */
export function beginMap(): BuildCtx {
  ctx = { boxes: [], links: [], adSlots: [], pads: [], pickups: [], barrels: [], decor: [], loot: [], doors: [], trees: [] };
  return ctx;
}
export const link = (a: Vec3, b: Vec3) => ctx.links.push({ a, b });

// ------------------------------------------------------------------ primitives

export function B(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, kind: BoxKind, tint?: number) {
  ctx.boxes.push({
    min: [Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)],
    max: [Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1)],
    kind, tint,
  });
}

/** Centre-on-ground helper: (cx, cz) centre, y = bottom, w/h/d size. */
export function C(cx: number, y: number, cz: number, w: number, h: number, d: number, kind: BoxKind, tint?: number) {
  B(cx - w / 2, y, cz - d / 2, cx + w / 2, y + h, cz + d / 2, kind, tint);
}

export interface Opening { c: number; w: number; y0: number; y1: number }
export const door = (c: number, w = 2.2, h = 2.6): Opening => ({ c, w, y0: 0, y1: h });
export const win = (c: number, w = 1.6, y0 = 1.1, y1 = 2.5): Opening => ({ c, w, y0, y1 });

export function wallRun(
  from: number, to: number, y: number, h: number, ops: Opening[],
  emit: (a: number, b: number, y0: number, y1: number) => void,
  link: (c: number) => void,
) {
  let cur = from;
  for (const o of [...ops].sort((p, q) => p.c - q.c)) {
    const a = o.c - o.w / 2, b = o.c + o.w / 2;
    if (a > cur) emit(cur, a, y, y + h);
    if (o.y0 > 0) emit(a, b, y, y + o.y0);
    if (o.y1 < h) emit(a, b, y + o.y1, y + h);
    if (o.y0 === 0 && (o.y1 >= 2.2 || o.y1 >= h)) link(o.c);
    cur = b;
  }
  if (cur < to) emit(cur, to, y, y + h);
}

/** Wall running along X from x0..x1, centred on z = zc. */
export function wallX(x0: number, x1: number, zc: number, t: number, y: number, h: number, kind: BoxKind, ops: Opening[] = [], tint?: number) {
  wallRun(x0, x1, y, h, ops,
    (a, b, ya, yb) => B(a, ya, zc - t / 2, b, yb, zc + t / 2, kind, tint),
    (c) => ctx.links.push({ a: [c, y, zc - t / 2 - 1], b: [c, y, zc + t / 2 + 1] }));
}

/** Wall running along Z from z0..z1, centred on x = xc. */
export function wallZ(z0: number, z1: number, xc: number, t: number, y: number, h: number, kind: BoxKind, ops: Opening[] = [], tint?: number) {
  wallRun(z0, z1, y, h, ops,
    (a, b, ya, yb) => B(xc - t / 2, ya, a, xc + t / 2, yb, b, kind, tint),
    (c) => ctx.links.push({ a: [xc - t / 2 - 1, y, c], b: [xc + t / 2 + 1, y, c] }));
}

export type Rect = [number, number, number, number]; // x0, z0, x1, z1

/** Horizontal slab with rectangular holes (stairwells). */
export function slab(x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, kind: BoxKind, holes: Rect[] = [], tint?: number) {
  const xs = [...new Set([x0, x1, ...holes.flatMap((h) => [h[0], h[2]])])].filter((v) => v >= x0 && v <= x1).sort((a, b) => a - b);
  const zs = [...new Set([z0, z1, ...holes.flatMap((h) => [h[1], h[3]])])].filter((v) => v >= z0 && v <= z1).sort((a, b) => a - b);
  for (let i = 0; i < xs.length - 1; i++) {
    let start = -1;
    for (let j = 0; j <= zs.length - 1; j++) {
      const solid = j < zs.length - 1 && !holes.some((h) => {
        const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
        return cx > h[0] && cx < h[2] && cz > h[1] && cz < h[3];
      });
      if (solid && start < 0) start = j;
      if (!solid && start >= 0) {
        B(xs[i], y0, zs[start], xs[i + 1], y1, zs[j], kind, tint);
        start = -1;
      }
    }
  }
}

export type Dir = '+x' | '-x' | '+z' | '-z';

/**
 * Solid staircase. (x, z) is the start corner: for ±x stairs the band spans z..z+width,
 * for ±z stairs it spans x..x+width. Steps climb in `dir`.
 */
export function stairs(
  x: number, z: number, dir: Dir, width: number, baseY: number, steps: number,
  rise = 0.5, depth = 0.6, kind: BoxKind = 'concrete', exit?: Vec3, tint?: number,
) {
  for (let i = 0; i < steps; i++) {
    const lo = i * depth, hi = (i + 1) * depth, top = baseY + rise * (i + 1);
    if (dir === '+x') B(x + lo, baseY, z, x + hi, top, z + width, kind, tint);
    if (dir === '-x') B(x - hi, baseY, z, x - lo, top, z + width, kind, tint);
    if (dir === '+z') B(x, baseY, z + lo, x + width, top, z + hi, kind, tint);
    if (dir === '-z') B(x, baseY, z - hi, x + width, top, z - lo, kind, tint);
  }
  const run = steps * depth, topY = baseY + steps * rise, m = width / 2;
  const P: Record<Dir, [Vec3, Vec3, Vec3]> = {
    '+x': [[x - 0.8, baseY, z + m], [x + run - depth / 2, topY, z + m], [x + run + 0.8, topY, z + m]],
    '-x': [[x + 0.8, baseY, z + m], [x - run + depth / 2, topY, z + m], [x - run - 0.8, topY, z + m]],
    '+z': [[x + m, baseY, z - 0.8], [x + m, topY, z + run - depth / 2], [x + m, topY, z + run + 0.8]],
    '-z': [[x + m, baseY, z + 0.8], [x + m, topY, z - run + depth / 2], [x + m, topY, z - run - 0.8]],
  };
  const [bottom, lastStep, beyond] = P[dir];
  if (exit) {
    ctx.links.push({ a: bottom, b: lastStep }, { a: lastStep, b: exit });
  } else {
    ctx.links.push({ a: bottom, b: beyond });
  }
}

export type Side = 'n' | 's' | 'w' | 'e';
export const STORY = 3.5;
export const T = 0.4;

export interface BuildingSpec {
  x0: number; z0: number; x1: number; z1: number;
  floors: number;
  kind: BoxKind;
  tint?: number;
  open: (floor: number, side: Side) => Opening[];
  holes: (level: number) => Rect[];
  parapet?: Partial<Record<Side, Opening[]>>;
}

/** Multi-storey shell: outer walls per floor, floor slabs with stair holes, roof + parapet. */
export function building(b: BuildingSpec) {
  const { x0, z0, x1, z1, floors, kind, tint } = b;
  for (let f = 0; f < floors; f++) {
    const y = f * STORY;
    wallX(x0, x1, z0 + T / 2, T, y, STORY, kind, b.open(f, 'n'), tint);
    wallX(x0, x1, z1 - T / 2, T, y, STORY, kind, b.open(f, 's'), tint);
    wallZ(z0 + T, z1 - T, x0 + T / 2, T, y, STORY, kind, b.open(f, 'w'), tint);
    wallZ(z0 + T, z1 - T, x1 - T / 2, T, y, STORY, kind, b.open(f, 'e'), tint);
  }
  for (let k = 1; k <= floors; k++) {
    slab(x0 + T, z0 + T, x1 - T, z1 - T, k * STORY - 0.3, k * STORY, k === floors ? 'roof' : 'concrete', b.holes(k));
  }
  const ry = floors * STORY, p = b.parapet ?? {};
  wallX(x0, x1, z0 + T / 2, T, ry, 1, kind, p.n ?? [], tint);
  wallX(x0, x1, z1 - T / 2, T, ry, 1, kind, p.s ?? [], tint);
  wallZ(z0 + T, z1 - T, x0 + T / 2, T, ry, 1, kind, p.w ?? [], tint);
  wallZ(z0 + T, z1 - T, x1 - T / 2, T, ry, 1, kind, p.e ?? [], tint);
}

export const COLORS = {
  red: 0xc0452f, blue: 0x2f64b8, green: 0x3f8a4a, orange: 0xd97a1e, teal: 0x2a8f8f,
  yellow: 0xe0b020, white: 0xe8e8e8, black: 0x2a2a2e, glass: 0x24324a,
};

export function container(cx: number, y: number, cz: number, alongX: boolean, tint: number) {
  C(cx, y, cz, alongX ? 6 : 2.5, 2.6, alongX ? 2.5 : 6, 'container', tint);
}

export function car(cx: number, cz: number, alongX: boolean, tint: number) {
  C(cx, 0, cz, alongX ? 4.2 : 1.9, 1.1, alongX ? 1.9 : 4.2, 'paint', tint);
  C(cx + (alongX ? -0.3 : 0), 1.1, cz + (alongX ? 0 : -0.3), alongX ? 2.3 : 1.7, 0.75, alongX ? 1.7 : 2.3, 'paint', COLORS.glass);
}

export function bus(cx: number, cz: number, alongX: boolean, tint: number) {
  C(cx, 0, cz, alongX ? 10 : 2.6, 1.6, alongX ? 2.6 : 10, 'paint', tint);
  C(cx, 1.6, cz, alongX ? 9.6 : 2.5, 0.9, alongX ? 2.5 : 9.6, 'paint', COLORS.glass);
  C(cx, 2.5, cz, alongX ? 10 : 2.6, 0.3, alongX ? 2.6 : 10, 'paint', tint);
}

export function tree(x: number, z: number, base = 0) {
  C(x, base, z, 0.5, 3, 0.5, 'trunk');
  C(x, base + 2.6, z, 3, 2.6, 3, 'leaves');
}

export const ground = (x0: number, z0: number, x1: number, z1: number, kind: BoxKind) => B(x0, -1, z0, x1, 0, z1, kind);

// ================================================================== SPONSOR BILLBOARDS
// Each slot is a physical structure (collides, casts shadows) plus an ad face the
// client textures with sponsor creatives and measures for viewable impressions.

export type AdFormat = 'billboard' | 'banner'; // 16:9 and 4:1 creatives
export type Facing = '+x' | '-x' | '+z' | '-z';
export interface AdSlot {
  id: string;
  format: AdFormat;
  center: Vec3; // centre of the visible ad face
  facing: Facing; // direction the ad faces
  w: number;
  h: number;
}

/**
 * (cx, cz) = centre of the ad face, bottomY = bottom edge.
 * mount: 'posts' (free-standing on legs down to `groundY`), 'wall' (backing only), 'flush' (decal on a surface).
 */
export function adSlot(
  id: string, format: AdFormat, cx: number, bottomY: number, cz: number, facing: Facing, w: number, h: number,
  mount: 'posts' | 'wall' | 'flush' = 'posts', groundY = 0,
) {
  const t = 0.3, f = 0.15; // backing thickness, frame margin
  const alongX = facing === '+z' || facing === '-z';
  const sign = facing[0] === '+' ? 1 : -1;
  if (mount !== 'flush') {
    if (alongX) {
      const z0 = sign > 0 ? cz - t : cz, z1 = sign > 0 ? cz : cz + t;
      B(cx - w / 2 - f, bottomY - f, z0, cx + w / 2 + f, bottomY + h + f, z1, 'railing');
      B(cx - w / 2 - f, bottomY + h + f, z0, cx + w / 2 + f, bottomY + h + f + 0.12, z1, 'trim');
      if (mount === 'posts') {
        for (const px of [cx - w / 2 + 0.4, cx + w / 2 - 0.4]) B(px - 0.18, groundY, z0, px + 0.18, bottomY - f, z1, 'railing');
      }
    } else {
      const x0 = sign > 0 ? cx - t : cx, x1 = sign > 0 ? cx : cx + t;
      B(x0, bottomY - f, cz - w / 2 - f, x1, bottomY + h + f, cz + w / 2 + f, 'railing');
      B(x0, bottomY + h + f, cz - w / 2 - f, x1, bottomY + h + f + 0.12, cz + w / 2 + f, 'trim');
      if (mount === 'posts') {
        for (const pz of [cz - w / 2 + 0.4, cz + w / 2 - 0.4]) B(x0, groundY, pz - 0.18, x1, bottomY - f, pz + 0.18, 'railing');
      }
    }
  }
  const off = 0.03 * sign;
  ctx.adSlots.push({
    id, format, w, h, facing,
    center: alongX ? [cx, bottomY + h / 2, cz + off] : [cx + off, bottomY + h / 2, cz],
  });
}

// Rooftop mega-boards (seen from most of the map)
// ================================================================== INTERACTIVE: jump pads, pickups, barrels

export interface JumpPad { x: number; z: number; top: number; half: number; v: Vec3; target: Vec3 }

/**
 * Glowing launch pad at (x, y, z) that throws you ballistically onto `target`,
 * peaking `apex` metres above the higher of the two points.
 */
export function jumpPad(x: number, y: number, z: number, target: Vec3, apex = 3) {
  const half = 1.1, h = 0.15;
  B(x - half, y, z - half, x + half, y + h, z + half, 'pad');
  const top = y + h;
  const peak = Math.max(top, target[1]) + apex;
  const vy = Math.sqrt(2 * GRAVITY * (peak - top));
  const t = vy / GRAVITY + Math.sqrt((2 * (peak - target[1])) / GRAVITY);
  const dx = target[0] - x, dz = target[2] - z;
  ctx.pads.push({ x, z, top, half, v: [dx / t, vy, dz / t], target });
}


export type PickupKind = 'health' | 'ammo' | 'overcharge' | 'speed';
export interface Pickup { id: number; kind: PickupKind; pos: Vec3 }
export const PICKUP_RESPAWN_MS: Record<PickupKind, number> = { health: 20_000, ammo: 20_000, overcharge: 45_000, speed: 35_000 };
export const pickup = (kind: PickupKind, x: number, y: number, z: number) => ctx.pickups.push({ id: ctx.pickups.length, kind, pos: [x, y, z] });


export interface Barrel { id: number; pos: Vec3 }
export const barrel = (x: number, y: number, z: number) => ctx.barrels.push({ id: ctx.barrels.length, pos: [x, y, z] });


// ================================================================== MAP DEFINITION

/** Visual-only props (colliders, if any, are separate 'clip' boxes). */
export interface Decor {
  type: 'dome' | 'mast' | 'beam' | 'rock' | 'dish' | 'searchlight';
  pos: Vec3;
  size: number; // radius / width
  h?: number; // height
  color?: number;
  seed?: number;
}
export const decor = (d: Decor) => ctx.decor.push(d);

/** Rock outcrop: a sculpted rock you see + a slightly smaller box you collide with. */
export function rock(x: number, z: number, w: number, h: number, d: number, seed = 1) {
  ctx.decor.push({ type: 'rock', pos: [x, 0, z], size: Math.max(w, d) / 2, h, seed });
  B(x - w * 0.4, 0, z - d * 0.4, x + w * 0.4, h * 0.85, z + d * 0.4, 'clip');
}

export interface MapTheme { snow?: boolean; backdrop?: 'city' | 'mountains' | 'sea' }

// ================================================================== ROYALE: loot spots, doors, trees, placement

/** Loot tier: 0 low, 1 medium, 2 high. */
export interface LootSpot { x: number; y: number; z: number; tier: number }
export const lootSpot = (x: number, y: number, z: number, tier = 1) => ctx.loot.push({ x, y, z, tier });

/** A building's footprint with its ground-floor doorways (bots use them to get inside). */
export interface DoorWay { x0: number; z0: number; x1: number; z1: number; y: number; doors: { out: Vec3; in: Vec3 }[] }
export const doorway = (d: DoorWay) => ctx.doors.push(d);

/** Instanced tree (rendered by the client; trunk collider added as a 'clip' box). */
export interface TreeDef { x: number; y: number; z: number; s: number; kind: number }
export function bigTree(x: number, y: number, z: number, s = 1, kind = 0) {
  ctx.trees.push({ x, y, z, s, kind });
  const r = 0.28 * s;
  B(x - r, y - 1, z - r, x + r, y + 4.5 * s, z + r, 'clip');
}

/**
 * Build something in local coordinates (around 0,0 with ground at y = 0), then move it to
 * (ox, oy, oz), optionally rotated by quarter turns (0..3). Everything added inside `fn`
 * (boxes, links, loot, doors, pickups, decor) is moved.
 */
export function place(ox: number, oy: number, oz: number, quarter: number, fn: () => void) {
  const n0 = { b: ctx.boxes.length, l: ctx.links.length, lo: ctx.loot.length, d: ctx.doors.length, p: ctx.pickups.length, de: ctx.decor.length, t: ctx.trees.length, br: ctx.barrels.length };
  fn();
  const q = ((quarter % 4) + 4) % 4;
  const rot = (x: number, z: number): [number, number] =>
    q === 0 ? [x, z] : q === 1 ? [-z, x] : q === 2 ? [-x, -z] : [z, -x];
  const pt = (p: Vec3): Vec3 => { const [x, z] = rot(p[0], p[2]); return [x + ox, p[1] + oy, z + oz]; };
  for (let i = n0.b; i < ctx.boxes.length; i++) {
    const b = ctx.boxes[i];
    const a = pt(b.min), c = pt(b.max);
    b.min = [Math.min(a[0], c[0]), a[1], Math.min(a[2], c[2])];
    b.max = [Math.max(a[0], c[0]), c[1], Math.max(a[2], c[2])];
  }
  for (let i = n0.l; i < ctx.links.length; i++) { const l = ctx.links[i]; l.a = pt(l.a); l.b = pt(l.b); }
  for (let i = n0.lo; i < ctx.loot.length; i++) { const l = ctx.loot[i]; [l.x, l.y, l.z] = pt([l.x, l.y, l.z]); }
  for (let i = n0.p; i < ctx.pickups.length; i++) { const p = ctx.pickups[i]; p.pos = pt(p.pos); }
  for (let i = n0.br; i < ctx.barrels.length; i++) { const p = ctx.barrels[i]; p.pos = pt(p.pos); }
  for (let i = n0.de; i < ctx.decor.length; i++) { const p = ctx.decor[i]; p.pos = pt(p.pos); }
  for (let i = n0.t; i < ctx.trees.length; i++) { const t = ctx.trees[i]; [t.x, t.y, t.z] = pt([t.x, t.y, t.z]); }
  for (let i = n0.d; i < ctx.doors.length; i++) {
    const d = ctx.doors[i];
    const a = pt([d.x0, d.y, d.z0]), c = pt([d.x1, d.y, d.z1]);
    d.x0 = Math.min(a[0], c[0]); d.x1 = Math.max(a[0], c[0]); d.z0 = Math.min(a[2], c[2]); d.z1 = Math.max(a[2], c[2]);
    d.y = a[1];
    d.doors = d.doors.map((w) => ({ out: pt(w.out), in: pt(w.in) }));
  }
}

/** Named area on the island (for the HUD "zone" label, map and bots). */
export interface Poi { name: string; x: number; z: number; r: number; tier: number }

export interface Hardpoint { name: string; x: number; y: number; z: number; r: number }

export interface MapDef {
  id: string;
  name: string;
  half: number; // half-size of the playable square
  boxes: readonly Box[];
  links: readonly NavLink[];
  adSlots: readonly AdSlot[];
  pads: readonly JumpPad[];
  pickups: readonly Pickup[];
  barrels: readonly Barrel[];
  spawns: readonly [number, number][];
  zones: readonly Zone[];
  hardpoints: readonly Hardpoint[];
  /** Skyline / backdrop distance around the map. */
  skyline: { inner: number; outer: number };
  theme?: MapTheme;
  decor?: readonly Decor[];
  // Royale maps
  terrain?: Terrain;
  loot?: readonly LootSpot[];
  doors?: readonly DoorWay[];
  trees?: readonly TreeDef[];
  pois?: readonly Poi[];
  /** Arena-style navigation graph (skipped for big open maps). */
  noNav?: boolean;
}

export function endMap(meta: Omit<MapDef, 'boxes' | 'links' | 'adSlots' | 'pads' | 'pickups' | 'barrels' | 'decor' | 'loot' | 'doors' | 'trees'>): MapDef {
  return { ...meta, boxes: ctx.boxes, links: ctx.links, adSlots: ctx.adSlots, pads: ctx.pads, pickups: ctx.pickups, barrels: ctx.barrels, decor: ctx.decor, loot: ctx.loot, doors: ctx.doors, trees: ctx.trees };
}

export function zoneAt(map: MapDef, x: number, z: number): string {
  if (map.pois) {
    for (const p of map.pois) if (Math.hypot(x - p.x, z - p.z) <= p.r) return p.name;
    return map.terrain && Math.hypot(x, z) > map.terrain.islandR * 0.97 ? 'COAST' : 'WILDERNESS';
  }
  for (const zn of map.zones) if (x >= zn.x0 && x <= zn.x1 && z >= zn.z0 && z <= zn.z1) return zn.name;
  return map.id === 'downtown' ? 'STREETS' : 'OPEN GROUND';
}
