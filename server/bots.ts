// Server-side bots. They path-find through the map with the nav graph and
// produce Inputs exactly like a human client would.

import type { MapDef, Vec3 } from '../shared/map.ts';
import { eyeOf, heightOf, type Input, type PlayerState } from '../shared/physics.ts';
import { raycastMap } from '../shared/raycast.ts';
import { WEAPONS } from '../shared/weapons.ts';
import type { Nav } from './nav.ts';

export interface BotCtx { map: MapDef; nav: Nav; teams: boolean; objective: Vec3 | null }
let MAP: MapDef['boxes'];
let nav: Nav;

export interface Bot {
  seq: number;
  tick: number;
  aimYaw: number;
  aimPitch: number;
  seen: number;
  targetId: number;
  path: number[];
  pathIdx: number;
  strafe: number;
  strafeT: number;
  stuck: number;
  skill: number; // 0.5 .. 0.9
  weapon: number;
  noiseY: number;
  noiseP: number;
}

export const BOT_NAMES = [
  'Volt', 'Rook', 'Pixel', 'Nova', 'Glitch', 'Havoc', 'Ember', 'Static',
  'Cobalt', 'Riot', 'Zephyr', 'Onyx', 'Fuse', 'Blitz',
];

const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

export function makeBot(): Bot {
  return {
    seq: 0, tick: 0, aimYaw: 0, aimPitch: 0, seen: 0, targetId: 0, path: [], pathIdx: 0,
    strafe: 0, strafeT: 0, stuck: 0, skill: 0.5 + Math.random() * 0.4, noiseY: 0, noiseP: 0, weapon: 0,
  };
}

function angleDiff(a: number, b: number) {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

interface View { id: number; s: PlayerState; tm: number }

function canSee(eye: Vec3, o: PlayerState): number {
  const tx = o.x - eye[0], ty = o.y + heightOf(o) * 0.65 - eye[1], tz = o.z - eye[2];
  const dist = Math.hypot(tx, ty, tz);
  if (dist > 80) return -1;
  const wall = raycastMap(MAP, eye, [tx / dist, ty / dist, tz / dist], dist);
  return wall < dist - 0.3 ? -1 : dist;
}

function plan(bot: Bot, s: PlayerState, others: View[], objective: Vec3 | null) {
  bot.path = [];
  bot.pathIdx = 0;
  const start = nav.nearest(s.x, s.y, s.z);
  if (!start) return;
  // Half the time hunt the nearest enemy, otherwise roam somewhere random.
  let goal = nav.randomInIsland(start);
  // Objective modes: most bots head for the hardpoint
  if (objective && Math.random() < 0.75) {
    const n = nav.nearest(objective[0] + (Math.random() - 0.5) * 4, objective[1], objective[2] + (Math.random() - 0.5) * 4);
    if (n && n.comp === start.comp) { bot.path = nav.path(start, n); return; }
  }
  if (Math.random() < 0.5) {
    let best = Infinity;
    for (const o of others) {
      const d = Math.hypot(o.s.x - s.x, o.s.z - s.z);
      if (d < best) {
        const n = nav.nearest(o.s.x, o.s.y, o.s.z);
        if (n && n.comp === start.comp) { best = d; goal = n; }
      }
    }
  }
  bot.path = nav.path(start, goal);
}

export function botThink(self: View, bot: Bot, all: View[], ctx: BotCtx): Input {
  MAP = ctx.map.boxes;
  nav = ctx.nav;
  const s = self.s;
  bot.tick++;
  const eye: Vec3 = [s.x, s.y + eyeOf(s), s.z];
  const others = all.filter((o) => o.id !== self.id && o.s.alive && (!ctx.teams || o.tm !== self.tm));

  // Target acquisition (every 4 ticks — line-of-sight raycasts are the expensive bit)
  let target = others.find((o) => o.id === bot.targetId) ?? null;
  if (bot.tick % 4 === 0) {
    target = null;
    let best = Infinity;
    for (const o of others) {
      const d = canSee(eye, o.s);
      if (d >= 0 && d < best) { best = d; target = o; }
    }
    bot.targetId = target?.id ?? 0;
  }

  let fwd = 0, right = 0, jump = false, fire = false, aim = false;
  const w = WEAPONS[s.weapon];
  const reload = s.ammo[s.weapon] < w.magSize * 0.3 && !target;

  if (target) {
    bot.seen++;
    const tx = target.s.x - eye[0];
    const ty = target.s.y + heightOf(target.s) * 0.7 - eye[1];
    const tz = target.s.z - eye[2];
    const hd = Math.hypot(tx, tz);
    bot.noiseY = (bot.noiseY + (Math.random() - 0.5) * 0.02) * 0.95;
    bot.noiseP = (bot.noiseP + (Math.random() - 0.5) * 0.02) * 0.95;
    const dy = angleDiff(Math.atan2(-tx, -tz) + bot.noiseY, bot.aimYaw);
    const dp = Math.atan2(ty, hd) + bot.noiseP - bot.aimPitch;
    bot.aimYaw += dy * 0.1 * bot.skill;
    bot.aimPitch += dp * 0.1 * bot.skill;
    const err = Math.abs(dy) + Math.abs(dp);
    // ~0.6 s reaction time, then fire in bursts
    fire = bot.seen > 36 && err < (w.scope ? 0.03 : 0.08) && s.ammo[s.weapon] > 0 && bot.seen % 50 < 30;
    if (!w.auto) fire &&= bot.tick % 2 === 0; // semi-auto: release between shots
    aim = w.scope || hd > 18;

    if (--bot.strafeT <= 0) {
      bot.strafe = pick([-1, 0, 1]);
      bot.strafeT = 20 + Math.random() * 40;
    }
    right = bot.strafe;
    const ideal = w.pellets > 1 ? 6 : w.scope ? 35 : 18;
    fwd = hd > ideal + 7 ? 1 : hd < ideal - 8 ? -1 : 0;
    jump = Math.random() < 0.01;
    if (ctx.objective) {
      // Objective modes: keep pushing toward the zone while shooting (move along the path,
      // expressed relative to where we're aiming)
      if (bot.pathIdx >= bot.path.length) plan(bot, s, others, ctx.objective);
      const node = bot.path.length ? nav.nodes[bot.path[bot.pathIdx]] : null;
      if (node) {
        const dx = node.x - s.x, dz = node.z - s.z;
        if (Math.hypot(dx, dz) < 1.0 && Math.abs(node.y - s.y) < 1.2) bot.pathIdx++;
        const sin = Math.sin(bot.aimYaw), cos = Math.cos(bot.aimYaw);
        const f = dx * -sin + dz * -cos, r = dx * cos + dz * -sin;
        const len = Math.hypot(f, r) || 1;
        fwd = f / len > 0.38 ? 1 : f / len < -0.38 ? -1 : 0;
        right = r / len > 0.38 ? 1 : r / len < -0.38 ? -1 : 0;
      }
    } else {
      bot.path = []; // re-plan after the fight
    }
  } else {
    bot.seen = 0;
    if (bot.pathIdx >= bot.path.length || bot.stuck > 90) {
      plan(bot, s, others, ctx.objective);
      bot.stuck = 0;
    }
    const node = bot.path.length ? nav.nodes[bot.path[bot.pathIdx]] : null;
    if (node) {
      const dx = node.x - s.x, dz = node.z - s.z;
      if (Math.hypot(dx, dz) < 1.0 && Math.abs(node.y - s.y) < 1.2) bot.pathIdx++;
      bot.aimYaw += angleDiff(Math.atan2(-dx, -dz), bot.aimYaw) * 0.25;
      fwd = 1;
    } else {
      fwd = 1;
      bot.aimYaw += (Math.random() - 0.5) * 0.1;
    }
    bot.aimPitch *= 0.9;
    if (Math.hypot(s.vx, s.vz) < 1.5) {
      if (++bot.stuck > 25 && bot.stuck % 20 === 0) jump = true;
    } else if (bot.stuck > 0) bot.stuck--;
  }

  return {
    seq: ++bot.seq, fwd, right, jump, crouch: false, fire, aim, weapon: bot.weapon,
    reload, yaw: bot.aimYaw, pitch: bot.aimPitch, shotT: 0,
  };
}
