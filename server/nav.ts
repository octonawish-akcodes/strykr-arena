// Navigation graph for bots, generated from the map at server start.
// Grid samples every walkable surface (ground, floors, roofs, catwalks...) and links
// neighbours that are walkable in a straight line; doors and stairs come from NAV_LINKS.

import { getMap, type MapDef, type Vec3 } from '../shared/map.ts';
import { collides } from '../shared/physics.ts';
import { raycastMap } from '../shared/raycast.ts';
import { STAND_HEIGHT } from '../shared/constants.ts';

export interface NavNode { id: number; x: number; y: number; z: number; nb: number[]; comp: number }
export type Nav = ReturnType<typeof buildNav>;

const SPACING = 2;

function buildNav(mapDef: MapDef) {

  let mainComp = 0;
  const nodes: NavNode[] = [];
  const cells = new Map<string, number[]>();
  const MAP = mapDef.boxes, MAP_HALF = mapDef.half, NAV_LINKS = mapDef.links, JUMP_PADS = mapDef.pads;
  const _cellKey = (x: number, z: number) => `${Math.floor(x / SPACING)},${Math.floor(z / SPACING)}`;

  // Bots should never wander onto a jump pad by accident
  const onPad = (x: number, z: number) => JUMP_PADS.some((p) => Math.abs(x - p.x) < p.half + 0.6 && Math.abs(z - p.z) < p.half + 0.6);
  const free = (x: number, y: number, z: number) => !collides(MAP, x, y + 0.02, z, STAND_HEIGHT) && !onPad(x, z);
  const supported = (x: number, y: number, z: number) => collides(MAP, x, y - 0.15, z, 0.1);

  function walkable(a: NavNode, b: NavNode): boolean {
    if (Math.abs(a.y - b.y) > 0.05) return false;
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const n = Math.max(1, Math.ceil(d / 0.4));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      if (!free(x, a.y, z) || !supported(x, a.y, z)) return false;
    }
    return true;
  }

  function addNode(x: number, y: number, z: number): NavNode {
    const n: NavNode = { id: nodes.length, x, y, z, nb: [], comp: -1 };
    nodes.push(n);
    const k = _cellKey(x, z);
    const list = cells.get(k);
    if (list) list.push(n.id); else cells.set(k, [n.id]);
    return n;
  }

  function connect(a: NavNode, b: NavNode) {
    if (a === b || a.nb.includes(b.id)) return;
    a.nb.push(b.id);
    b.nb.push(a.id);
  }

  function nearby(x: number, z: number, r: number): NavNode[] {
    const out: NavNode[] = [];
    const c = Math.ceil(r / SPACING);
    const cx = Math.floor(x / SPACING), cz = Math.floor(z / SPACING);
    for (let i = -c; i <= c; i++) {
      for (let j = -c; j <= c; j++) {
        for (const id of cells.get(`${cx + i},${cz + j}`) ?? []) {
          const n = nodes[id];
          if (Math.hypot(n.x - x, n.z - z) <= r) out.push(n);
        }
      }
    }
    return out;
  }

  function build() {
    const t0 = performance.now();
    // 1. Grid samples on every surface top
    const grid = new Map<string, NavNode[]>();
    for (let x = -MAP_HALF + SPACING / 2; x < MAP_HALF; x += SPACING) {
      for (let z = -MAP_HALF + SPACING / 2; z < MAP_HALF; z += SPACING) {
        const tops = new Set<number>();
        for (const b of MAP) {
          if (x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2]) tops.add(b.max[1]);
        }
        const list: NavNode[] = [];
        for (const y of tops) if (free(x, y, z)) list.push(addNode(x, y, z));
        grid.set(`${Math.round(x * 10)},${Math.round(z * 10)}`, list);
      }
    }
    // 2. Link grid neighbours
    const at = (x: number, z: number) => grid.get(`${Math.round(x * 10)},${Math.round(z * 10)}`) ?? [];
    for (const n of [...nodes]) {
      for (const [dx, dz] of [[SPACING, 0], [0, SPACING], [SPACING, SPACING], [SPACING, -SPACING]]) {
        for (const m of at(n.x + dx, n.z + dz)) if (walkable(n, m)) connect(n, m);
      }
    }
    // 3. Doors + stairs
    const special: NavNode[] = [];
    const nodeFor = (p: Vec3): NavNode | null => {
      if (!free(p[0], p[1], p[2]) || !supported(p[0], p[1], p[2])) return null;
      const existing = special.find((s) => Math.hypot(s.x - p[0], s.y - p[1], s.z - p[2]) < 0.3);
      if (existing) return existing;
      const n = addNode(p[0], p[1], p[2]);
      special.push(n);
      return n;
    };
    for (const l of NAV_LINKS) {
      const a = nodeFor(l.a), b = nodeFor(l.b);
      if (a && b) connect(a, b);
    }
    for (const s of special) {
      for (const m of nearby(s.x, s.z, 4.5)) if (m !== s && walkable(s, m)) connect(s, m);
    }
    // 4. Connected components (so bots only pick reachable goals)
    let comp = 0;
    for (const n of nodes) {
      if (n.comp >= 0) continue;
      const stack = [n];
      n.comp = comp;
      while (stack.length) {
        const cur = stack.pop()!;
        for (const id of cur.nb) {
          const m = nodes[id];
          if (m.comp < 0) { m.comp = comp; stack.push(m); }
        }
      }
      comp++;
    }
    const sizes = new Map<number, number>();
    for (const n of nodes) sizes.set(n.comp, (sizes.get(n.comp) ?? 0) + 1);
    const main = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0];
    mainComp = main?.[0] ?? 0;
    console.log(
      `nav[${mapDef.id}]: ${nodes.length} nodes, ${special.length} door/stair nodes, ${comp} islands, ` +
      `main island ${main?.[1]} nodes (${Math.round(performance.now() - t0)} ms)`,
    );
  }

  build();

  const byComp = new Map<number, NavNode[]>();
  for (const n of nodes) {
    const l = byComp.get(n.comp);
    if (l) l.push(n); else byComp.set(n.comp, [n]);
  }

  return {
    nodes: nodes as readonly NavNode[],

    /** Closest node the bot can see from where it stands. */
    nearest(x: number, y: number, z: number): NavNode | null {
      const cands = nearby(x, z, 7).filter((n) => Math.abs(n.y - y) < 1.2 && n.nb.length > 0);
      // Prefer the main island, then distance
      cands.sort((a, b) => (a.comp === mainComp ? 0 : 1000) + Math.hypot(a.x - x, a.z - z)
        - ((b.comp === mainComp ? 0 : 1000) + Math.hypot(b.x - x, b.z - z)));
      for (const n of cands.slice(0, 8)) {
        const dx = n.x - x, dy = n.y - y, dz = n.z - z;
        const d = Math.hypot(dx, dy, dz);
        if (d < 0.01) return n;
        const o: Vec3 = [x, y + 1, z];
        if (raycastMap(MAP, o, [dx / d, dy / d, dz / d], d) >= d - 0.05) return n;
      }
      return cands[0] ?? null;
    },

    randomInIsland(from: NavNode): NavNode {
      const l = byComp.get(from.comp)!;
      return l[Math.floor(Math.random() * l.length)];
    },

    /** BFS path of node ids from a to b (inclusive), or [] if unreachable. */
    path(a: NavNode, b: NavNode): number[] {
      if (a.comp !== b.comp) return [];
      const prev = new Int32Array(nodes.length).fill(-1);
      prev[a.id] = a.id;
      const queue = [a.id];
      for (let qi = 0; qi < queue.length; qi++) {
        const cur = queue[qi];
        if (cur === b.id) break;
        for (const nb of nodes[cur].nb) {
          if (prev[nb] < 0) { prev[nb] = cur; queue.push(nb); }
        }
      }
      if (prev[b.id] < 0) return [];
      const out: number[] = [];
      for (let c = b.id; c !== a.id; c = prev[c]) out.push(c);
      out.push(a.id);
      return out.reverse();
    },
  };
}

const cache = new Map<string, Nav>();
/** Navigation graph for a map (built on first use, then cached). */
export function navFor(mapId: string): Nav {
  let n = cache.get(mapId);
  if (!n) { n = buildNav(getMap(mapId)); cache.set(mapId, n); }
  return n;
}
