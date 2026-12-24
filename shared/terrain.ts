// Deterministic island heightfield, generated identically on client and server.
// Physics, raycasts, bots and the renderer all sample the same grid (bilinear).

export interface FlatPad { x: number; z: number; r: number; blend: number; h?: number }
export interface River { pts: [number, number][]; width: number; depth: number }

export interface Terrain {
  size: number; // world size of the square grid (centred on 0,0)
  res: number; // samples per side
  step: number; // metres between samples
  heights: Float32Array;
  sea: number; // sea level (y)
  islandR: number;
  pads: FlatPad[];
}

// ---------------------------------------------------------------- noise

function hash(i: number, j: number, seed: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const fade = (t: number) => t * t * (3 - 2 * t);
function vnoise(x: number, z: number, seed: number): number {
  const i = Math.floor(x), j = Math.floor(z);
  const fx = fade(x - i), fz = fade(z - j);
  const a = hash(i, j, seed), b = hash(i + 1, j, seed), c = hash(i, j + 1, seed), d = hash(i + 1, j + 1, seed);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}
export function fbm(x: number, z: number, seed: number, oct = 5): number {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) {
    sum += vnoise(x * f, z * f, seed + o * 31) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function distToSegment(px: number, pz: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2));
  return Math.hypot(px - (a[0] + dx * t), pz - (a[1] + dz * t));
}

// ---------------------------------------------------------------- generation

export interface TerrainSpec {
  seed: number;
  size: number;
  step: number;
  islandR: number;
  hills: number; // max hill height (m)
  pads: FlatPad[];
  rivers: River[];
  /** Extra height bumps (ridges / summits). */
  peaks: { x: number; z: number; r: number; h: number }[];
}

/** Natural (pre-flattening) height at a point. */
function rawHeight(spec: TerrainSpec, x: number, z: number): number {
  const s = spec.seed;
  // Coastline: radius warped by low-frequency noise
  const ang = Math.atan2(z, x);
  const warp = (fbm(Math.cos(ang) * 2 + 10, Math.sin(ang) * 2 + 10, s + 5, 3) - 0.5) * 0.28;
  const d = Math.hypot(x, z) / (spec.islandR * (1 + warp));
  const land = smooth(1.04, 0.84, d); // 0 = sea, 1 = inland
  const n = fbm(x / 260, z / 260, s, 5);
  const detail = fbm(x / 55, z / 55, s + 9, 3);
  let h = (n - 0.35) * spec.hills * 1.6 + (detail - 0.5) * 3;
  for (const p of spec.peaks) {
    const k = Math.max(0, 1 - Math.hypot(x - p.x, z - p.z) / p.r);
    h += p.h * k * k * (3 - 2 * k);
  }
  h = Math.max(h, 1.5);
  // Beach band then sea floor
  const beach = smooth(0.84, 0.95, d);
  h = h * (1 - beach) + 1.2 * beach;
  return h * land + -7 * (1 - land);
}

export function buildTerrain(spec: TerrainSpec): Terrain {
  const res = Math.floor(spec.size / spec.step) + 1;
  const heights = new Float32Array(res * res);
  const pads = spec.pads.map((p) => ({ ...p, h: p.h ?? Math.max(3, rawHeight(spec, p.x, p.z)) }));
  const half = spec.size / 2;
  for (let j = 0; j < res; j++) {
    for (let i = 0; i < res; i++) {
      const x = -half + i * spec.step, z = -half + j * spec.step;
      let h = rawHeight(spec, x, z);
      for (const r of spec.rivers) {
        let d = Infinity;
        for (let k = 0; k < r.pts.length - 1; k++) d = Math.min(d, distToSegment(x, z, r.pts[k], r.pts[k + 1]));
        const k = smooth(r.width * 1.8, r.width * 0.5, d);
        h = h * (1 - k) + -r.depth * k;
      }
      for (const p of pads) {
        const d = Math.hypot(x - p.x, z - p.z);
        const k = smooth(p.r + p.blend, p.r, d);
        h = h * (1 - k) + p.h! * k;
      }
      heights[j * res + i] = h;
    }
  }
  return { size: spec.size, res, step: spec.step, heights, sea: 0, islandR: spec.islandR, pads };
}

/** Bilinear height at (x, z). */
export function heightAt(t: Terrain, x: number, z: number): number {
  const half = t.size / 2;
  const fx = Math.max(0, Math.min(t.res - 1.001, (x + half) / t.step));
  const fz = Math.max(0, Math.min(t.res - 1.001, (z + half) / t.step));
  const i = Math.floor(fx), j = Math.floor(fz);
  const u = fx - i, v = fz - j;
  const H = t.heights, r = t.res;
  const a = H[j * r + i], b = H[j * r + i + 1], c = H[(j + 1) * r + i], d = H[(j + 1) * r + i + 1];
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

/** Lowest walkable surface: terrain, but never deeper than "swimming depth" below sea level. */
export const SWIM_DEPTH = 1.3;
export function floorAt(t: Terrain, x: number, z: number): number {
  return Math.max(heightAt(t, x, z), t.sea - SWIM_DEPTH);
}

/** Ray vs terrain (marching + bisection). Returns distance or -1. */
export function rayTerrain(t: Terrain, o: readonly number[], d: readonly number[], maxDist: number): number {
  const stepLen = 1.5;
  let prev = 0;
  if (o[1] < heightAt(t, o[0], o[2])) return 0;
  for (let s = stepLen; s <= maxDist + stepLen; s += stepLen) {
    const tt = Math.min(s, maxDist);
    const y = o[1] + d[1] * tt;
    if (y < heightAt(t, o[0] + d[0] * tt, o[2] + d[2] * tt)) {
      let lo = prev, hi = tt;
      for (let k = 0; k < 7; k++) {
        const m = (lo + hi) / 2;
        if (o[1] + d[1] * m < heightAt(t, o[0] + d[0] * m, o[2] + d[2] * m)) hi = m; else lo = m;
      }
      return hi;
    }
    prev = tt;
    if (tt >= maxDist) break;
    // Early out: ray going up and already well above the highest possible ground
    if (d[1] > 0 && y > 120) break;
  }
  return -1;
}
