// Uniform XZ grid over a box list, built lazily per box array (shared by collision and raycasts).
import type { Box } from './mapkit.ts';

export const CELL = 4;
export const cellKey = (i: number, j: number) => (i + 4096) * 8192 + (j + 4096);
const grids = new WeakMap<readonly Box[], Map<number, Box[]>>();

export function gridFor(map: readonly Box[]): Map<number, Box[]> {
  let g = grids.get(map);
  if (g) return g;
  g = new Map();
  for (const b of map) {
    for (let i = Math.floor(b.min[0] / CELL); i <= Math.floor(b.max[0] / CELL); i++) {
      for (let j = Math.floor(b.min[2] / CELL); j <= Math.floor(b.max[2] / CELL); j++) {
        const k = cellKey(i, j);
        const list = g.get(k);
        if (list) list.push(b); else g.set(k, [b]);
      }
    }
  }
  grids.set(map, g);
  return g;
}
