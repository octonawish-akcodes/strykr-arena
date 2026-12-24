// "Ember Isle": 1.1 km battle-royale island. Procedural terrain (shared/terrain.ts) with
// eight named POIs, ~25 lone houses, forests, rocks, a river with two bridges and a pier.
// See design/levels/ember-isle.md for the layout. N = -z.

import {
  B, C, STORY, beginMap, bigTree, building, container, door, doorway, endMap, lootSpot, place, rock, slab, stairs,
  wallX, wallZ, win, decor, type MapDef, type Poi,
} from '../mapkit.ts';
import { buildTerrain, fbm, heightAt, type FlatPad, type River } from '../terrain.ts';

// ------------------------------------------------------------------ deterministic RNG

let seed = 1337;
const rnd = () => ((seed = (Math.imul(seed, 16807) + 11) % 2147483647) & 0x7fffffff) / 2147483647;
const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)];

// ------------------------------------------------------------------ layout

const HALF = 550;
const ISLAND_R = 470;

export const EMBER_POIS: Poi[] = [
  { name: 'FORT HALDEN', x: 300, z: -285, r: 75, tier: 2 },
  { name: 'RIVERSEND', x: 285, z: 255, r: 75, tier: 2 },
  { name: 'MILLBROOK', x: -320, z: -40, r: 65, tier: 1 },
  { name: 'AMBERFIELD', x: -95, z: 120, r: 85, tier: 0 },
  { name: 'THE QUARRY', x: 330, z: 15, r: 55, tier: 1 },
  { name: 'SALTWATER DOCKS', x: -255, z: 300, r: 60, tier: 1 },
  { name: 'LIGHTHOUSE POINT', x: -285, z: -300, r: 35, tier: 0 },
  { name: 'SUMMIT RADIO', x: 45, z: -95, r: 35, tier: 1 },
];

const RIVER: River = {
  pts: [[-230, -560], [-130, -280], [-15, -30], [110, 140], [175, 300], [215, 560]],
  width: 9, depth: 2.6,
};

/** Bridge crossings: the middle of these river segments. */
const BRIDGES = [2, 3];

export const EMBER_ROADS: [number, number][][] = [
  [[-320, -40], [-200, 20], [-95, 120], [40, 150], [150, 190], [285, 255]],
  [[-95, 120], [-180, 230], [-255, 300]],
  [[285, 255], [330, 120], [330, 15], [320, -140], [300, -285]],
  [[45, -95], [160, -160], [300, -285]],
  [[-320, -40], [-310, -180], [-285, -300]],
  [[45, -95], [-60, -60], [-200, 20]],
];

function lonePositions(n: number): [number, number][] {
  const out: [number, number][] = [];
  let guard = 0;
  while (out.length < n && guard++ < 5000) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * ISLAND_R * 0.78;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (EMBER_POIS.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + 45)) continue;
    if (out.some((o) => Math.hypot(x - o[0], z - o[1]) < 70)) continue;
    let rd = Infinity;
    for (let k = 0; k < RIVER.pts.length - 1; k++) {
      const [ax, az] = RIVER.pts[k], [bx, bz] = RIVER.pts[k + 1];
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      rd = Math.min(rd, Math.hypot(x - (ax + dx * t), z - (az + dz * t)));
    }
    if (rd < 35) continue;
    out.push([x, z]);
  }
  return out;
}

// ------------------------------------------------------------------ building kit (local coords, ground y = 0)

let TIER = 1;
const loot = (x: number, y: number, z: number) => lootSpot(x, y + 0.05, z, TIER);
const HOUSE_TINTS = [0xeadfc8, 0xe6d2b0, 0xd9e2e6, 0xf0e6d6, 0xe8c9b0, 0xd6dcc4, 0xf2dede];
const ROOF_TINTS = [0xb5523b, 0xa8462f, 0x9a5a3a, 0x6f7d8c, 0x8a3b2e];

/** Stepped gable roof on top of a w x d footprint, ridge along X. */
function gable(w: number, d: number, y: number, tint: number) {
  const steps = 4;
  for (let i = 0; i < steps; i++) {
    const dz = d / 2 + 0.4 - (i * (d / 2 + 0.4)) / steps;
    C(0, y + i * 0.55, 0, w + 0.8, 0.55, dz * 2, 'roof', tint);
  }
}

/** Two-storey 12 x 12 house with stairs, an inner wall and 5 loot spots. */
function house2() {
  const x0 = -6, z0 = -6, x1 = 6, z1 = 6, tint = pick(HOUSE_TINTS);
  building({
    x0, z0, x1, z1, floors: 2, kind: 'plaster', tint,
    open: (f, side) => {
      switch (side) {
        case 's': return f === 0 ? [door(-2, 2), win(3)] : [win(-3), win(3)];
        case 'n': return [win(3), win(-3)];
        case 'w': return [win(-0.5), win(3)];
        case 'e': return f === 0 ? [win(-3), door(2.5, 2)] : [win(-3), win(2.5)];
      }
    },
    holes: (k) => (k === 1 ? [[x0 + 2.4, z0 + 0.4, x0 + 6.6, z0 + 2.2]] : []),
    parapet: {},
  });
  stairs(x0 + 2.4, z0 + 0.4, '+x', 1.8, 0, 7, 0.5, 0.6, 'wood');
  wallZ(z0 + 5, z1 - 0.4, x0 + 6.5, 0.25, 0, 3.2, 'plaster', [door(z0 + 8.5, 1.8)], 0xf4f1ea);
  gable(12, 12, STORY * 2 + 1, pick(ROOF_TINTS));
  loot(3, 0, -3); loot(-3, 0, 3); loot(3.5, 0, 3.5); loot(3, STORY, -3); loot(-3, STORY, 3);
  doorway({ x0, z0, x1, z1, y: 0, doors: [{ out: [-2, 0, 7.6], in: [-2, 0, 4.4] }, { out: [7.6, 0, 2.5], in: [4.4, 0, 2.5] }] });
}

/** Single-storey 10 x 8 cottage. */
function house1() {
  building({
    x0: -5, z0: -4, x1: 5, z1: 4, floors: 1, kind: 'plaster', tint: pick(HOUSE_TINTS),
    open: (_f, side) => (side === 's' ? [door(-1.5, 2), win(2.5)] : side === 'n' ? [win(-2), win(2)] : [win(0)]),
    holes: () => [],
    parapet: {},
  });
  gable(10, 8, STORY + 1, pick(ROOF_TINTS));
  loot(2.5, 0, -2); loot(-3, 0, 1.5);
  doorway({ x0: -5, z0: -4, x1: 5, z1: 4, y: 0, doors: [{ out: [-1.5, 0, 5.6], in: [-1.5, 0, 2.4] }] });
}

/** Big red barn, open both ends, hay bales inside. */
function barn() {
  const t = 0xa8402e, H = 6.5;
  wallX(-7, 7, -10 + 0.2, 0.4, 0, H, 'wood', [door(0, 4.2, 4.2)], t);
  wallX(-7, 7, 10 - 0.2, 0.4, 0, H, 'wood', [door(0, 4.2, 4.2)], t);
  wallZ(-9.6, 9.6, -7 + 0.2, 0.4, 0, H, 'wood', [win(-4), win(4)], t);
  wallZ(-9.6, 9.6, 7 - 0.2, 0.4, 0, H, 'wood', [win(-4), win(4)], t);
  slab(-7, -10, 7, 10, H, H + 0.3, 'roof');
  for (let i = 0; i < 5; i++) {
    const dz = 10.4 - i * 2.1;
    C(0, H + 0.3 + i * 0.6, 0, 15, 0.6, dz * 2, 'roof', 0x6b4a3a);
  }
  const hay = 0xd8b45a;
  C(-4.5, 0, -5, 2.4, 1.2, 1.6, 'wood', hay); C(-4.5, 1.2, -5, 2.4, 1.2, 1.6, 'wood', hay);
  C(4.5, 0, 4, 2.4, 1.2, 1.6, 'wood', hay); C(4.5, 0, 6, 2.4, 1.2, 1.6, 'wood', hay);
  loot(-4, 0, 2); loot(4, 0, -4); loot(0, 0, 0);
  doorway({ x0: -7, z0: -10, x1: 7, z1: 10, y: 0, doors: [{ out: [0, 0, -11.5], in: [0, 0, -8] }, { out: [0, 0, 11.5], in: [0, 0, 8] }] });
}

function silo() {
  C(0, 0, 0, 4.6, 13, 4.6, 'metal', 0xc9ccd1);
  C(0, 13, 0, 3.4, 1.4, 3.4, 'metal', 0xb0b4ba);
}

/** 20 x 30 metal warehouse with a catwalk. */
function warehouse(tint: number) {
  const H = 7.5;
  wallX(-10, 10, -15 + 0.2, 0.4, 0, H, 'metal', [door(0, 2.2), win(-6, 1.6, 4, 5.5), win(6, 1.6, 4, 5.5)], tint);
  wallX(-10, 10, 15 - 0.2, 0.4, 0, H, 'metal', [door(0, 5.5, 5)], tint);
  wallZ(-14.6, 14.6, -10 + 0.2, 0.4, 0, H, 'metal', [win(-6, 2, 4.5, 6), win(6, 2, 4.5, 6)], tint);
  wallZ(-14.6, 14.6, 10 - 0.2, 0.4, 0, H, 'metal', [door(5, 2.2)], tint);
  slab(-10, -15, 10, 15, H, H + 0.3, 'roofsheet');
  B(-9.6, 3.2, -14.6, -7.6, 3.5, 10.2, 'grate'); // catwalk
  B(-7.6, 3.5, -14.6, -7.4, 4.5, 9, 'railing');
  stairs(-9.6, 14.4, '-z', 2, 0, 7, 0.46, 0.6, 'metal');
  container(4, 0, -7, false, 0x2f64b8); container(4, 0, 0, false, 0xd97a1e); container(4, 2.6, -3.5, false, 0x3f8a4a);
  C(-3, 0, 8, 2, 1.2, 2, 'wood'); C(-3, 1.2, 8, 1.4, 1, 1.4, 'wood');
  loot(-2, 0, -10); loot(7, 0, 10); loot(-8.6, 3.5, -10); loot(-8.6, 3.5, 4); loot(0, 0, 2);
  doorway({ x0: -10, z0: -15, x1: 10, z1: 15, y: 0, doors: [{ out: [0, 0, -16.6], in: [0, 0, -13] }, { out: [0, 0, 16.6], in: [0, 0, 13] }, { out: [11.6, 0, 5], in: [8, 0, 5] }] });
}

/** Military hangar, open south face. */
function hangar() {
  const H = 9, t = 0x7d8a6a;
  wallX(-12, 12, -17 + 0.2, 0.4, 0, H, 'metal', [door(0, 2.2)], t);
  wallX(-12, 12, 17 - 0.2, 0.4, 0, H, 'metal', [door(0, 18, 7.5)], t);
  wallZ(-16.6, 16.6, -12 + 0.2, 0.4, 0, H, 'metal', [door(-8, 2.2)], t);
  wallZ(-16.6, 16.6, 12 - 0.2, 0.4, 0, H, 'metal', [], t);
  slab(-12, -17, 12, 17, H, H + 0.3, 'roofsheet');
  for (const z of [-11, -3, 5]) C(0, H + 0.3, z, 24.6, 0.8, 1.2, 'metal', 0x6a755a);
  C(-6, 0, -6, 3, 1.5, 3, 'wood'); C(6, 0, 2, 2, 2, 4, 'metal', 0x4d5a3c); C(-7, 0, 8, 1.6, 1, 1.6, 'wood');
  loot(-4, 0, -12); loot(6, 0, -10); loot(0, 0, 0); loot(-8, 0, 12);
  doorway({ x0: -12, z0: -17, x1: 12, z1: 17, y: 0, doors: [{ out: [0, 0, 19], in: [0, 0, 14] }, { out: [0, 0, -18.6], in: [0, 0, -15] }] });
}

/** Long single-storey barracks. */
function barracks() {
  building({
    x0: -5, z0: -12, x1: 5, z1: 12, floors: 1, kind: 'concrete', tint: 0xb9b8a6,
    open: (_f, side) => (side === 's' || side === 'n' ? [door(0, 2.2)] : [win(-8), win(-3), door(2, 2), win(8)]),
    holes: () => [],
  });
  loot(-3, 0, -9); loot(3, 0, -4); loot(-3, 0, 4); loot(3, 0, 9);
  doorway({ x0: -5, z0: -12, x1: 5, z1: 12, y: 0, doors: [{ out: [0, 0, -13.6], in: [0, 0, -10] }, { out: [0, 0, 13.6], in: [0, 0, 10] }, { out: [-6.6, 0, 2], in: [-3, 0, 2] }, { out: [6.6, 0, 2], in: [3, 0, 2] }] });
}

/** 7 m wooden watchtower with a stair run. */
function watchtower() {
  const H = 7;
  for (const [x, z] of [[-1.8, -1.8], [1.8, -1.8], [-1.8, 1.8], [1.8, 1.8]]) C(x, 0, z, 0.4, H, 0.4, 'wood');
  slab(-2.2, -2.2, 2.2, 2.2, H, H + 0.3, 'wood');
  wallX(-2.2, 2.2, -2.1, 0.2, H + 0.3, 1.1, 'railing');
  wallZ(-1.9, 2.2, -2.1, 0.2, H + 0.3, 1.1, 'railing');
  wallZ(-1.9, 1.0, 2.1, 0.2, H + 0.3, 1.1, 'railing');
  C(0, H + 2.4, 0, 4.8, 0.3, 4.8, 'roofsheet');
  for (const [x, z] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]]) C(x, H + 0.3, z, 0.2, 2.1, 0.2, 'wood');
  stairs(-2.2, 2.2 + 6.3, '-z', 1.4, 0, 14, 0.5, 0.45, 'wood');
  loot(1, H + 0.3, -1);
}

/** Three-storey stone tower (church / lighthouse) with switchback stairs to the roof. */
function tower(floors: number, kind: 'brick' | 'plaster', tint: number, beacon: boolean) {
  building({
    x0: -3.5, z0: -3.5, x1: 3.5, z1: 3.5, floors, kind, tint,
    open: (f, side) => (side === 's' && f === 0 ? [door(2, 1.8)] : side === 'n' || side === 'e' ? [win(0, 1.2, 1.4, 2.6)] : []),
    holes: (k) => (k % 2 === 0 ? [[-3.1, -1.3, 1.1, 0.5]] : [[-3.1, -3.1, 1.1, -1.3]]),
  });
  for (let f = 0; f < floors; f++) {
    if (f % 2 === 0) stairs(-3.1, -3.1, '+x', 1.8, f * STORY, 7);
    else stairs(1.1, -1.3, '-x', 1.8, f * STORY, 7);
    loot(2, f * STORY, 2);
  }
  if (beacon) {
    C(0, floors * STORY + 1, 0, 2.2, 1.8, 2.2, 'trim');
    C(0, floors * STORY + 2.8, 0, 3, 0.5, 3, 'roof', 0xb5523b);
  }
  doorway({ x0: -3.5, z0: -3.5, x1: 3.5, z1: 3.5, y: 0, doors: [{ out: [2, 0, 5], in: [2, 0, 2.2] }] });
}

/** Low concrete bunker. */
function bunker() {
  building({
    x0: -4, z0: -3, x1: 4, z1: 3, floors: 1, kind: 'concrete', tint: 0x9a9c94,
    open: (_f, side) => (side === 's' ? [door(0, 2)] : side === 'e' ? [win(0, 1.6, 1.6, 2.2)] : []),
    holes: () => [],
  });
  loot(-2, 0, -1); loot(2, 0, -1);
  doorway({ x0: -4, z0: -3, x1: 4, z1: 3, y: 0, doors: [{ out: [0, 0, 4.6], in: [0, 0, 1.4] }] });
}

function shed() {
  building({
    x0: -2.5, z0: -2, x1: 2.5, z1: 2, floors: 1, kind: 'wood', tint: 0x9a7b55,
    open: (_f, side) => (side === 's' ? [door(0, 1.6)] : []),
    holes: () => [],
    parapet: {},
  });
  gable(5, 4, STORY + 0.2, 0x6b4a3a);
  loot(0, 0, -0.8);
  doorway({ x0: -2.5, z0: -2, x1: 2.5, z1: 2, y: 0, doors: [{ out: [0, 0, 3.6], in: [0, 0, 0.6] }] });
}

function fenceRun(x0: number, z0: number, x1: number, z1: number) {
  if (Math.abs(z1 - z0) < 0.01) C((x0 + x1) / 2, 0, z0, Math.abs(x1 - x0), 1.1, 0.15, 'wood', 0x8b6a45);
  else C(x0, 0, (z0 + z1) / 2, 0.15, 1.1, Math.abs(z1 - z0), 'wood', 0x8b6a45);
}

// ------------------------------------------------------------------ POIs (local coords around each POI centre)

function riversend() {
  // Town grid: 3 x 4 blocks of houses around a square with the church tower
  const xs = [-48, -24, 24, 48], zs = [-45, -20, 20, 45];
  for (const x of xs) for (const z of zs) {
    if (Math.abs(x) === 48 && Math.abs(z) === 45 && rnd() < 0.5) continue;
    place(x, 0, z, Math.floor(rnd() * 4), rnd() < 0.7 ? house2 : house1);
  }
  place(0, 0, -6, 0, () => tower(3, 'brick', 0xb8a898, false));
  C(0, 0, 14, 6, 0.6, 6, 'concrete'); C(0, 0.6, 14, 1.2, 2.4, 1.2, 'concrete'); // square fountain
  place(-10, 0, 0, 1, shed); place(12, 0, 2, 3, shed);
}

function millbrook() {
  const spots: [number, number][] = [[-40, -30], [-15, -38], [12, -32], [38, -36], [-38, 10], [-12, 16], [14, 12], [40, 18], [-20, 44], [22, 44]];
  for (const [x, z] of spots) place(x, 0, z, Math.floor(rnd() * 4), rnd() < 0.55 ? house2 : house1);
  // School: long two-storey building
  place(0, 0, -6, 0, () => {
    building({
      x0: -14, z0: -5, x1: 14, z1: 5, floors: 2, kind: 'brick', tint: 0xc98f6a,
      open: (f, side) => (side === 's' ? (f === 0 ? [door(-8, 2.2), door(8, 2.2), win(0), win(-12), win(12)] : [-12, -6, 0, 6, 12].map((c) => win(c))) : side === 'n' ? [-10, -4, 4, 10].map((c) => win(c)) : [win(0)]),
      holes: (k) => (k === 1 ? [[-13.6, -4.6, -9.4, -2.8]] : []),
    });
    stairs(-13.6, -4.6, '+x', 1.8, 0, 7);
    loot(-6, 0, 0); loot(6, 0, 0); loot(-6, STORY, 0); loot(6, STORY, 2); loot(11, STORY, -2);
    doorway({ x0: -14, z0: -5, x1: 14, z1: 5, y: 0, doors: [{ out: [-8, 0, 6.6], in: [-8, 0, 3] }, { out: [8, 0, 6.6], in: [8, 0, 3] }] });
  });
  // Petrol station
  place(46, 0, -8, 0, () => {
    C(0, 4.5, 0, 12, 0.4, 8, 'paint', 0xd33a3a);
    for (const [x, z] of [[-5, -3], [5, -3], [-5, 3], [5, 3]]) C(x, 0, z, 0.4, 4.5, 0.4, 'metal');
    C(-2, 0, 0, 1, 1.6, 0.6, 'metal', 0xe8e8e8); C(2, 0, 0, 1, 1.6, 0.6, 'metal', 0xe8e8e8);
    loot(0, 0, 2);
  });
}

function farmstead() {
  place(0, 0, 0, 0, house2);
  place(22, 0, -4, 0, barn);
  place(14, 0, 14, 0, silo);
  place(-14, 0, 12, 0, shed);
  fenceRun(-20, -18, 34, -18); fenceRun(-20, 24, 34, 24); fenceRun(-20, -18, -20, 24);
  C(30, 0, 14, 1.6, 1.2, 1.2, 'wood', 0xd8b45a); C(32, 0, 16, 1.6, 1.2, 1.2, 'wood', 0xd8b45a);
}

function amberfield() {
  place(-40, 0, -30, 0, farmstead);
  place(35, 0, -40, 1, farmstead);
  place(10, 0, 40, 2, farmstead);
  // Hay bales scattered in the fields = soft cover
  for (let i = 0; i < 18; i++) {
    const a = rnd() * Math.PI * 2, d = 30 + rnd() * 45;
    C(Math.cos(a) * d, 0, Math.sin(a) * d, 1.6, 1.3, 1.6, 'wood', 0xd8b45a);
  }
}

function fortHalden() {
  const W = 62, D = 52, gate = [door(0, 9, 3.2)];
  wallX(-W, W, -D, 0.6, 0, 3.2, 'concrete', gate, 0xa9aba0);
  wallX(-W, W, D, 0.6, 0, 3.2, 'concrete', [door(-30, 9, 3.2)], 0xa9aba0);
  wallZ(-D, D, -W, 0.6, 0, 3.2, 'concrete', [door(10, 9, 3.2)], 0xa9aba0);
  wallZ(-D, D, W, 0.6, 0, 3.2, 'concrete', [], 0xa9aba0);
  doorway({
    x0: -W, z0: -D, x1: W, z1: D, y: 0, doors: [
      { out: [0, 0, -D - 3], in: [0, 0, -D + 3] }, { out: [-30, 0, D + 3], in: [-30, 0, D - 3] }, { out: [-W - 3, 0, 10], in: [-W + 3, 0, 10] },
    ],
  });
  place(-28, 0, -18, 0, hangar);
  place(26, 0, -20, 0, hangar);
  place(-35, 0, 30, 1, barracks);
  place(5, 0, 32, 1, barracks);
  place(40, 0, 30, 0, bunker);
  place(-56, 0, -46, 0, watchtower);
  place(56, 0, 46, 2, watchtower);
  place(50, 0, -6, 0, () => { container(0, 0, 0, false, 0x4d5a3c); container(3, 0, 0, false, 0x5a6a46); container(1.5, 2.6, 0, false, 0x4d5a3c); });
  for (const [x, z] of [[-6, 10], [10, 10], [0, -40]]) C(x, 0, z, 2.6, 1.1, 1.2, 'concrete', 0x8f918a); // jersey barriers
}

function quarry() {
  place(-18, 0, -14, 0, () => warehouse(0x8a96a8));
  place(20, 0, 16, 1, () => warehouse(0xa8907a));
  for (let i = 0; i < 7; i++) place(-30 + rnd() * 60, 0, 30 + rnd() * 14, 0, () => container(0, 0, 0, rnd() < 0.5, pick([0x2f64b8, 0xd97a1e, 0x3f8a4a, 0xc0452f])));
  place(10, 0, -30, 0, () => { // crane
    C(0, 0, 0, 1.2, 22, 1.2, 'metal', 0xe0b020);
    C(6, 22, 0, 20, 1, 1, 'metal', 0xe0b020);
  });
  for (let i = 0; i < 6; i++) place(-40 + rnd() * 80, 0, -40 + rnd() * 20, 0, () => rock(0, 0, 4 + rnd() * 4, 2 + rnd() * 3, 4 + rnd() * 4, Math.floor(rnd() * 100)));
}

function docks() {
  place(-14, 0, -8, 0, () => warehouse(0x6f8aa0));
  place(22, 0, -18, 1, () => warehouse(0x9a8a7a));
  for (let i = 0; i < 8; i++) place(-20 + (i % 4) * 9, 0, 24 + Math.floor(i / 4) * 7, 0, () => container(0, 0, 0, true, pick([0x2f64b8, 0xd97a1e, 0x3f8a4a, 0xc0452f, 0x2a8f8f])));
  B(30, -12, 20, 38, 0.3, 95, 'wood', 0x7a5a3a); // pier towards the sea (south)
  place(34, 0, 60, 0, shed);
}

function lighthouse() {
  place(0, 0, 0, 0, () => tower(5, 'plaster', 0xf2f2ee, true));
  place(14, 0, 8, 0, house1);
}

function summit() {
  decor({ type: 'mast', pos: [0, 0, 0], size: 1.2, h: 34 });
  C(0, 0, 0, 3, 1, 3, 'concrete');
  place(10, 0, 8, 0, bunker);
  place(-12, 0, 6, 1, shed);
  place(-6, 0, -12, 0, shed);
}

const POI_BUILD: Record<string, () => void> = {
  'FORT HALDEN': fortHalden, RIVERSEND: riversend, MILLBROOK: millbrook, AMBERFIELD: amberfield,
  'THE QUARRY': quarry, 'SALTWATER DOCKS': docks, 'LIGHTHOUSE POINT': lighthouse, 'SUMMIT RADIO': summit,
};

// ------------------------------------------------------------------ map

export function buildEmber(): MapDef {
  seed = 1337;
  const lone = lonePositions(26);
  const pads: FlatPad[] = [
    ...EMBER_POIS.map((p) => ({ x: p.x, z: p.z, r: p.r, blend: 40 })),
    ...lone.map(([x, z]) => ({ x, z, r: 14, blend: 16 })),
  ];
  const terrain = buildTerrain({
    seed: 7, size: HALF * 2, step: 4, islandR: ISLAND_R, hills: 26, pads, rivers: [RIVER],
    peaks: [
      { x: 45, z: -95, r: 150, h: 28 }, { x: 170, z: -200, r: 130, h: 16 }, { x: -200, z: 160, r: 110, h: 10 },
      { x: -120, z: -200, r: 120, h: 14 }, { x: 200, z: 100, r: 100, h: 10 },
    ],
  });
  const H = (x: number, z: number) => heightAt(terrain, x, z);
  const padH = (i: number) => terrain.pads[i].h!;

  beginMap();
  EMBER_POIS.forEach((p, i) => {
    TIER = p.tier;
    place(p.x, padH(i), p.z, 0, POI_BUILD[p.name]);
  });
  TIER = 0;
  lone.forEach(([x, z], i) => {
    const r = rnd();
    place(x, padH(EMBER_POIS.length + i), z, Math.floor(rnd() * 4), r < 0.45 ? house2 : r < 0.85 ? house1 : () => { house1(); place(9, 0, 6, 0, shed); });
  });

  // Bridges across the river where the main roads cross
  for (const seg of BRIDGES) {
    const [ax, az] = RIVER.pts[seg], [bx, bz] = RIVER.pts[seg + 1];
    const cx = (ax + bx) / 2, cz = (az + bz) / 2;
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
    const nx = -dz / len, nz = dx / len; // across the river
    const top = Math.max(H(cx + nx * 22, cz + nz * 22), H(cx - nx * 22, cz - nz * 22), 1.5);
    const alongX = Math.abs(nx) > Math.abs(nz);
    const L = 48;
    if (alongX) B(cx - L / 2, top - 0.6, cz - 3, cx + L / 2, top, cz + 3, 'concrete', 0xb0aca2);
    else B(cx - 3, top - 0.6, cz - L / 2, cx + 3, top, cz + L / 2, 'concrete', 0xb0aca2);
    if (alongX) { B(cx - L / 2, top, cz - 3, cx + L / 2, top + 1, cz - 2.7, 'railing'); B(cx - L / 2, top, cz + 2.7, cx + L / 2, top + 1, cz + 3, 'railing'); }
    else { B(cx - 3, top, cz - L / 2, cx - 2.7, top + 1, cz + L / 2, 'railing'); B(cx + 2.7, top, cz - L / 2, cx + 3, top + 1, cz + L / 2, 'railing'); }
    for (const k of [-0.25, 0.25]) {
      const px = cx + (alongX ? L * k : 0), pz = cz + (alongX ? 0 : L * k);
      B(px - 0.8, -4, pz - 0.8, px + 0.8, top - 0.6, pz + 0.8, 'concrete', 0x9c988e);
    }
  }

  // Rocks across open ground (cover every ~70 m)
  const clear = (x: number, z: number, m: number) =>
    !terrain.pads.some((p) => Math.hypot(x - p.x, z - p.z) < p.r + m);
  for (let i = 0; i < 110; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * ISLAND_R * 0.85;
    const x = Math.cos(a) * d, z = Math.sin(a) * d, y = H(x, z);
    if (y < 1.5 || !clear(x, z, 6)) continue;
    place(x, y - 0.4, z, 0, () => rock(0, 0, 2.5 + rnd() * 4, 1.6 + rnd() * 2.6, 2.5 + rnd() * 4, Math.floor(rnd() * 1000)));
  }

  // Forests: noise-driven clusters of trees + scattered singles
  let trees = 0;
  for (let i = 0; i < 9000 && trees < 1500; i++) {
    const x = (rnd() * 2 - 1) * ISLAND_R, z = (rnd() * 2 - 1) * ISLAND_R;
    const y = H(x, z);
    if (y < 2.2 || !clear(x, z, 4)) continue;
    const dense = fbm(x / 140 + 40, z / 140 - 20, 3, 3);
    if (dense < 0.56 && rnd() > 0.04) continue;
    // slope check
    if (Math.abs(H(x + 2, z) - H(x - 2, z)) > 2.4 || Math.abs(H(x, z + 2) - H(x, z - 2)) > 2.4) continue;
    bigTree(x, y, z, 0.8 + rnd() * 0.7, rnd() < 0.55 ? 0 : 1);
    trees++;
  }

  // Lobby / warm-up spawns: the beach + docks of Saltwater
  const spawns: [number, number][] = [];
  for (let i = 0; i < 40; i++) spawns.push([-255 + (rnd() - 0.5) * 70, 300 + (rnd() - 0.5) * 40]);

  return endMap({
    id: 'ember',
    name: 'Ember Isle',
    half: HALF,
    spawns,
    zones: [],
    hardpoints: [],
    skyline: { inner: HALF, outer: HALF + 200 },
    theme: { backdrop: 'sea' },
    terrain,
    pois: EMBER_POIS,
    noNav: true,
  });
}
