import { HEAD_SIZE, PLAYER_RADIUS as R } from './constants.ts';
import type { Box, MapDef, Vec3 } from './mapkit.ts';
import { CELL, cellKey, gridFor } from './grid.ts';
import { rayTerrain } from './terrain.ts';

/** Slab test. Returns distance along the (unit) ray, or -1 on miss. */
export function rayAabb(o: Vec3, d: Vec3, min: Vec3, max: Vec3): number {
  let tmin = 0;
  let tmax = Infinity;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < min[i] || o[i] > max[i]) return -1;
      continue;
    }
    const inv = 1 / d[i];
    let t1 = (min[i] - o[i]) * inv;
    let t2 = (max[i] - o[i]) * inv;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return -1;
  }
  return tmin;
}

let stamp = 1;
/** Distance to the first wall hit, or maxDist if nothing is hit. Walks the XZ grid (DDA). */
export function raycastMap(map: readonly Box[], o: Vec3, d: Vec3, maxDist: number): number {
  const g = gridFor(map);
  let best = maxDist;
  const mark = ++stamp;
  let i = Math.floor(o[0] / CELL), j = Math.floor(o[2] / CELL);
  const sx = d[0] > 0 ? 1 : -1, sz = d[2] > 0 ? 1 : -1;
  const ax = Math.abs(d[0]), az = Math.abs(d[2]);
  const dtx = ax < 1e-9 ? Infinity : CELL / ax, dtz = az < 1e-9 ? Infinity : CELL / az;
  let tx = ax < 1e-9 ? Infinity : ((sx > 0 ? (i + 1) * CELL - o[0] : o[0] - i * CELL) / ax);
  let tz = az < 1e-9 ? Infinity : ((sz > 0 ? (j + 1) * CELL - o[2] : o[2] - j * CELL) / az);
  let tEnter = 0;
  for (let n = 0; n < 4096 && tEnter <= best; n++) {
    const list = g.get(cellKey(i, j));
    if (list) {
      for (const b of list) {
        if (b._r === mark) continue;
        b._r = mark;
        const t = rayAabb(o, d, b.min, b.max);
        if (t >= 0 && t < best) best = t;
      }
    }
    if (tx < tz) { tEnter = tx; tx += dtx; i += sx; } else { tEnter = tz; tz += dtz; j += sz; }
  }
  return best;
}

/** Boxes + terrain. */
export function raycastWorld(map: MapDef, o: Vec3, d: Vec3, maxDist: number): number {
  let best = raycastMap(map.boxes, o, d, maxDist);
  if (map.terrain) {
    const t = rayTerrain(map.terrain, o, d, best);
    if (t >= 0 && t < best) best = t;
  }
  return best;
}

export function dirFromAngles(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}

/** Ray vs a player's head + body hitboxes. */
export function rayPlayer(
  o: Vec3, d: Vec3, px: number, py: number, pz: number, h: number,
): { t: number; head: boolean } | null {
  const hr = HEAD_SIZE / 2;
  const th = rayAabb(o, d, [px - hr, py + h - HEAD_SIZE, pz - hr], [px + hr, py + h, pz + hr]);
  const tb = rayAabb(o, d, [px - R, py, pz - R], [px + R, py + h - HEAD_SIZE, pz + R]);
  if (th < 0 && tb < 0) return null;
  if (th >= 0 && (tb < 0 || th <= tb)) return { t: th, head: true };
  return { t: tb, head: false };
}
