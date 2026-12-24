// Battle-royale bots: pick a landing spot, dive, loot, heal, revive squadmates, move with the
// zone, fight, and use their hero ability. They produce Inputs exactly like a human client.

import type { Vec3 } from '../shared/map.ts';
import { armed, eyeOf, heightOf, type Input } from '../shared/physics.ts';
import { raycastMap, raycastWorld } from '../shared/raycast.ts';
import { WEAPONS } from '../shared/weapons.ts';
import { ARMOR_MAX, BANDAGE_CAP, raySphere, reserveCap } from '../shared/royale.ts';
import { heightAt } from '../shared/terrain.ts';
import type { BrPlayer, Item, RoyaleRoom } from './royale.ts';

export interface BrBot {
  seq: number;
  tick: number;
  skill: number;
  aimYaw: number;
  aimPitch: number;
  seen: number;
  targetId: number;
  strafe: number;
  strafeT: number;
  wp: Vec3[];
  goal: Vec3 | null;
  goalKind: string;
  goalUntil: number;
  land: [number, number] | null;
  bestLandDist: number;
  noiseY: number;
  noiseP: number;
  stuckT: number;
  unstickT: number;
  unstickDir: number;
  lastX: number;
  lastZ: number;
  toggle: boolean;
  zoneOff: [number, number];
  steer: number;
}

export function makeBrBot(): BrBot {
  return {
    seq: 0, tick: 0, skill: 0.45 + Math.random() * 0.4, aimYaw: 0, aimPitch: 0, seen: 0, targetId: 0, strafe: 0, strafeT: 0,
    wp: [], goal: null, goalKind: '', goalUntil: 0, land: null, bestLandDist: Infinity, noiseY: 0, noiseP: 0,
    stuckT: 0, unstickT: 0, unstickDir: 1, lastX: 0, lastZ: 0, toggle: false, steer: 0,
    zoneOff: [(Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2],
  };
}

/** Horizontal distance a jumper can cover from the plane (freefall + parachute). */
const REACH = 230;

const angleDiff = (a: number, b: number) => {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};
const yawTo = (dx: number, dz: number) => Math.atan2(-dx, -dz);

function visible(room: RoyaleRoom, eye: Vec3, o: BrPlayer, range: number): number {
  const tx = o.s.x - eye[0], ty = o.s.y + heightOf(o.s) * 0.65 - eye[1], tz = o.s.z - eye[2];
  const dist = Math.hypot(tx, ty, tz);
  if (dist > range) return -1;
  const d: Vec3 = [tx / dist, ty / dist, tz / dist];
  for (const f of room.fxNow) {
    if (f.k !== 'smoke') continue;
    const t = raySphere(eye, d, [f.x, f.y, f.z], f.r ?? 7);
    if (t >= 0 && t < dist) return -1;
  }
  const wall = raycastWorld(room.map, eye, d, dist);
  return wall < dist - 0.3 ? -1 : dist;
}

/** Route through doorways: leave the buildings / compounds we're in, then enter the goal's (outer first). */
function route(room: RoyaleRoom, from: Vec3, goal: Vec3): Vec3[] {
  type D = NonNullable<typeof room.map.doors>[number];
  const inside = (p: Vec3, d: D) => p[0] > d.x0 && p[0] < d.x1 && p[2] > d.z0 && p[2] < d.z1 && p[1] >= d.y - 1 && p[1] < d.y + 12;
  const area = (d: D) => (d.x1 - d.x0) * (d.z1 - d.z0);
  const doors = room.map.doors ?? [];
  const gIn = doors.filter((d) => inside(goal, d)).sort((a, b) => area(b) - area(a)); // outer first
  const fIn = doors.filter((d) => inside(from, d)).sort((a, b) => area(a) - area(b)); // inner first
  const nearest = (d: D, p: Vec3) =>
    [...d.doors].sort((a, b) => Math.hypot(a.out[0] - p[0], a.out[2] - p[2]) - Math.hypot(b.out[0] - p[0], b.out[2] - p[2]))[0];
  const out: Vec3[] = [];
  for (const d of fIn) if (!gIn.includes(d)) { const w = nearest(d, goal); if (w) out.push(w.in, w.out); }
  for (const d of gIn) if (!fIn.includes(d)) { const w = nearest(d, out.at(-1) ?? from); if (w) out.push(w.out, w.in); }
  out.push(goal);
  return out;
}

/** Look ahead at knee and chest height; if blocked, pick the nearest clear heading. */
function feel(room: RoyaleRoom, s: { x: number; y: number; z: number }, yaw: number): number {
  for (const off of [0, 0.6, -0.6, 1.2, -1.2, 1.9, -1.9]) {
    const a = yaw + off;
    const d: Vec3 = [-Math.sin(a), 0, -Math.cos(a)];
    const knee = raycastMap(room.map.boxes, [s.x, s.y + 0.8, s.z], d, 2.6);
    const chest = raycastMap(room.map.boxes, [s.x, s.y + 1.5, s.z], d, 2.6);
    if (knee >= 2.6 && chest >= 2.6) return a;
  }
  return yaw;
}

function useful(p: BrPlayer, it: Item): boolean {
  const s = p.s, b = p.br;
  switch (it.k) {
    case 'weapon': return !s.slots.includes(it.w) && s.slots.includes(-1);
    case 'ammo': return s.slots.includes(it.w) && s.reserve[it.w] < reserveCap(it.w) * 0.6;
    case 'armor': return it.w > b.tier;
    case 'bandage': return b.bandage < 5;
    case 'medkit': return b.medkit < 2;
    case 'plate': return b.plate < 3 && b.tier > 0;
  }
}

export function royaleBotThink(p: BrPlayer, room: RoyaleRoom, views: BrPlayer[], now: number): Input {
  const bot = p.br.bot!;
  const s = p.s;
  bot.tick++;
  const inp: Input = { seq: ++bot.seq, fwd: 0, right: 0, jump: false, crouch: false, fire: false, aim: false, reload: false, weapon: s.slot, yaw: bot.aimYaw, pitch: bot.aimPitch, shotT: 0 };
  const T = room.map.terrain!;

  // ---------------------------------------------------------- the drop
  if (s.drop === 1) {
    if (!bot.land) {
      // Pick a landing spot within gliding reach of the flight path
      const pl = room.planeNow;
      const lineDist = (x: number, z: number) => Math.abs((x - pl.x0) * pl.dz - (z - pl.z0) * pl.dx);
      const pois = (room.map.pois ?? []).filter((q) => lineDist(q.x, q.z) < REACH);
      if (Math.random() < 0.8 && pois.length) {
        const weights = pois.map((q) => 1 + q.tier * 1.5);
        let k = Math.random() * weights.reduce((a, b) => a + b, 0), i = 0;
        while ((k -= weights[i]) > 0) i++;
        const q = pois[Math.min(i, pois.length - 1)];
        const a = Math.random() * Math.PI * 2, d = Math.random() * q.r * 0.7;
        bot.land = [q.x + Math.cos(a) * d, q.z + Math.sin(a) * d];
      } else {
        // Somewhere quiet near the path: a random loot spot (lone houses etc.)
        const spots = (room.map.loot ?? []).filter((l) => lineDist(l.x, l.z) < REACH);
        const l = spots[Math.floor(Math.random() * spots.length)];
        bot.land = l ? [l.x, l.z] : [s.x, s.z];
      }
    }
    const land = bot.land ?? [0, 0];
    const d = Math.hypot(land[0] - s.x, land[1] - s.z);
    // Jump once the spot is within gliding reach, or as the plane starts moving away from it
    if (d < REACH * 0.85 || d > bot.bestLandDist + 4) { inp.jump = !bot.toggle; bot.toggle = !bot.toggle; }
    bot.bestLandDist = Math.min(bot.bestLandDist, d);
    return inp;
  }
  if (s.drop === 2 || s.drop === 3) {
    const [lx, lz] = bot.land ?? [s.x, s.z];
    const dx = lx - s.x, dz = lz - s.z, d = Math.hypot(dx, dz);
    bot.aimYaw = yawTo(dx, dz);
    inp.yaw = bot.aimYaw;
    inp.fwd = d > 6 ? 1 : 0;
    // Dive when the target is below us, glide flatter when it's still far
    const agl = s.y - heightAt(T, s.x, s.z);
    inp.pitch = d < agl * 0.7 ? -1.4 : -0.4;
    return inp;
  }

  const eye: Vec3 = [s.x, s.y + eyeOf(s), s.z];
  const hasGun = armed(s);
  const w = WEAPONS[s.weapon];
  const zone = room.zoneNow;

  // ---------------------------------------------------------- target acquisition
  let target = views.find((o) => o.id === bot.targetId && room.alive(o)) ?? null;
  if (bot.tick % 6 === p.id % 6) {
    target = null;
    let best = Infinity;
    for (const o of views) {
      if (o === p || o.team === p.team || o.s.drop === 1) continue;
      if (Math.abs(o.s.x - s.x) > 130 || Math.abs(o.s.z - s.z) > 130) continue;
      const range = hasGun && w.scope ? 200 : 110;
      const d = visible(room, eye, o, range);
      // Bots prefer standing enemies over knocked ones, unless they're close
      const score = d < 0 ? Infinity : d + (o.s.downed ? 25 : 0);
      if (score < best) { best = score; target = o; }
    }
    bot.targetId = target?.id ?? 0;
  }

  // Weapon choice: shotgun / SMG up close, AR / sniper further out
  const slots = s.slots;
  if (hasGun || slots.some((x) => x >= 0)) {
    const dist = target ? Math.hypot(target.s.x - s.x, target.s.z - s.z) : 40;
    let bestSlot = s.slot, bestScore = -Infinity;
    slots.forEach((id, i) => {
      if (id < 0) return;
      if ((s.ammo[id] ?? 0) + (s.reserve[id] ?? 0) <= 0) return;
      const ww = WEAPONS[id];
      const ideal = ww.pellets > 1 ? 6 : ww.scope ? 80 : id === 1 ? 14 : 35;
      const sc = -Math.abs(Math.log((dist + 2) / (ideal + 2)));
      if (sc > bestScore) { bestScore = sc; bestSlot = i; }
    });
    inp.weapon = bestSlot;
  }

  // ---------------------------------------------------------- downed: crawl to the nearest mate
  if (s.downed) {
    const mate = room.mateList(p).find((o) => room.alive(o) && !o.s.downed);
    if (mate) {
      bot.aimYaw = yawTo(mate.s.x - s.x, mate.s.z - s.z);
      inp.fwd = Math.hypot(mate.s.x - s.x, mate.s.z - s.z) > 2 ? 1 : 0;
    }
    inp.yaw = bot.aimYaw;
    return inp;
  }

  // ---------------------------------------------------------- fight
  if (target && hasGun) {
    bot.seen++;
    const tx = target.s.x - eye[0], ty = target.s.y + heightOf(target.s) * 0.7 - eye[1], tz = target.s.z - eye[2];
    const hd = Math.hypot(tx, tz);
    bot.noiseY = (bot.noiseY + (Math.random() - 0.5) * 0.025) * 0.95;
    bot.noiseP = (bot.noiseP + (Math.random() - 0.5) * 0.025) * 0.95;
    const dy = angleDiff(yawTo(tx, tz) + bot.noiseY, bot.aimYaw);
    const dp = Math.atan2(ty, hd) + bot.noiseP - bot.aimPitch;
    bot.aimYaw += dy * 0.09 * bot.skill;
    bot.aimPitch += dp * 0.09 * bot.skill;
    const err = Math.abs(dy) + Math.abs(dp);
    inp.fire = bot.seen > 40 && err < (w.scope ? 0.03 : 0.09) && s.ammo[s.weapon] > 0 && bot.seen % 50 < 32;
    if (!w.auto) inp.fire &&= bot.tick % 2 === 0;
    inp.aim = w.scope || hd > 20;
    inp.reload = s.ammo[s.weapon] === 0;
    if (--bot.strafeT <= 0) { bot.strafe = [-1, 0, 1][Math.floor(Math.random() * 3)]; bot.strafeT = 20 + Math.random() * 40; }
    inp.right = bot.strafe;
    const ideal = w.pellets > 1 ? 5 : w.scope ? 60 : 20;
    inp.fwd = hd > ideal + 8 ? 1 : hd < ideal - 8 ? -1 : 0;
    inp.crouch = w.scope && hd > 50 && bot.seen % 200 > 120;
    // Abilities in a fight
    const ready = p.br.abilityAt <= now;
    if (ready && bot.seen > 30 && Math.random() < 0.02) {
      const hero = p.hero;
      if (hero === 0 && hd < 25) inp.ability = true; // dash
      if (hero === 1) inp.ability = true; // scan
      if (hero === 2 && hd > 15) inp.ability = true; // wall
      if (hero === 3 && p.hp < 70) inp.ability = true; // stim
      if (hero === 4 && p.hp < 50) inp.ability = true; // smoke
    }
    inp.yaw = bot.aimYaw;
    inp.pitch = bot.aimPitch;
    return inp;
  }
  bot.seen = 0;

  // ---------------------------------------------------------- utility: heal, plates, reload
  const busy = !!p.br.use;
  if (!busy && !target) {
    if (p.hp < 70 && (p.br.bandage > 0 && p.hp < BANDAGE_CAP || p.br.medkit > 0)) { inp.heal = !bot.toggle; bot.toggle = !bot.toggle; }
    else if (p.br.tier > 0 && p.br.armor < ARMOR_MAX[p.br.tier] - 20 && p.br.plate > 0) { inp.plate = !bot.toggle; bot.toggle = !bot.toggle; }
    else if (hasGun && s.ammo[s.weapon] < w.magSize * 0.5 && s.reserve[s.weapon] > 0) inp.reload = true;
    if (p.hero === 3 && p.hp < 60 && p.br.abilityAt <= now) inp.ability = true;
  }

  // ---------------------------------------------------------- choose a goal
  const distZone = Math.hypot(s.x - zone.cx, s.z - zone.cz);
  const nextSafe = Math.hypot(s.x - zone.tx, s.z - zone.tz) < zone.tr * 0.85;
  const downedMate = room.mateList(p).find((o) => room.alive(o) && o.s.downed && Math.hypot(o.s.x - s.x, o.s.z - s.z) < 45);
  const setGoal = (g: Vec3, kind: string, ms: number) => {
    bot.goal = g; bot.goalKind = kind; bot.goalUntil = now + ms;
    bot.wp = route(room, [s.x, s.y, s.z], g);
  };
  if (downedMate && !target) {
    if (bot.goalKind !== 'revive' || bot.tick % 30 === 0) setGoal([downedMate.s.x, downedMate.s.y, downedMate.s.z], 'revive', 4000);
    if (Math.hypot(downedMate.s.x - s.x, downedMate.s.z - s.z) < 2) { inp.use = true; inp.yaw = bot.aimYaw; return inp; }
  } else if (distZone > zone.cr * 0.92 || (zone.shrinking && !nextSafe && (hasGun || distZone > zone.cr * 0.75))) {
    if (bot.goalKind !== 'zone' || now > bot.goalUntil) {
      const gx = zone.tx + bot.zoneOff[0] * zone.tr * 0.6, gz = zone.tz + bot.zoneOff[1] * zone.tr * 0.6;
      setGoal([gx, heightAt(T, gx, gz), gz], 'zone', 12_000);
    }
  } else if (now > bot.goalUntil || !bot.goal || (bot.goalKind === 'zone' && nextSafe)) {
    // Only ground-floor items (bots don't path up stairs)
    const groundLevel = (it: Item) => Math.abs(it.y - heightAt(T, it.x, it.z)) < 1.2;
    const items = room.itemsAround(s.x, s.z, 45).filter((it) => useful(p, it) && groundLevel(it));
    items.sort((a, b) => Math.hypot(a.x - s.x, a.z - s.z) - Math.hypot(b.x - s.x, b.z - s.z));
    const needGear = s.slots.includes(-1) || p.br.tier < 2;
    if (items.length) setGoal([items[0].x, items[0].y, items[0].z], 'loot', 9000);
    else if (needGear) {
      // Head for the nearest building that still has something on the floor
      let best: [number, number, number] | null = null, bestD = 260;
      for (const l of room.map.loot ?? []) {
        const d = Math.hypot(l.x - s.x, l.z - s.z);
        if (d < 30 || d > bestD) continue;
        if (Math.hypot(l.x - zone.tx, l.z - zone.tz) > zone.cr) continue;
        if (!room.itemsAround(l.x, l.z, 6).some((it) => useful(p, it) && groundLevel(it))) continue;
        best = [l.x, l.y, l.z]; bestD = d;
      }
      if (best) setGoal(best, 'loot', 20_000);
    }
    if (!items.length && (!needGear || bot.goalKind !== 'loot' || now > bot.goalUntil)) {
      // Wander somewhere inside the next safe circle
      for (let k = 0; k < 10; k++) {
        const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * zone.tr * 0.8;
        const gx = zone.tx + Math.cos(a) * d, gz = zone.tz + Math.sin(a) * d;
        if (heightAt(T, gx, gz) > 1.5) { setGoal([gx, heightAt(T, gx, gz), gz], 'wander', 25_000); break; }
      }
    }
  }

  // ---------------------------------------------------------- move along waypoints
  const wp = bot.wp[0];
  if (wp) {
    const dx = wp[0] - s.x, dz = wp[2] - s.z;
    const d = Math.hypot(dx, dz);
    if (d < (bot.wp.length > 1 ? 1.1 : 0.8)) {
      bot.wp.shift();
      if (!bot.wp.length && bot.goalKind === 'loot') bot.goalUntil = 0;
    }
    let want = yawTo(dx, dz);
    if (d > 2.5 && bot.tick % 3 === 0) bot.steer = feel(room, s, want) - want;
    if (d <= 2.5) bot.steer = 0;
    want += bot.steer;
    bot.aimYaw += angleDiff(want, bot.aimYaw) * 0.3;
    inp.fwd = 1;
    bot.aimPitch *= 0.9;
  } else {
    bot.aimYaw += (Math.random() - 0.5) * 0.05;
  }
  // Stuck handling: jump + sidestep, then give up on the goal
  if (bot.tick % 30 === 0) {
    const moved = Math.hypot(s.x - bot.lastX, s.z - bot.lastZ);
    if (inp.fwd && moved < 0.6) {
      bot.stuckT++;
      bot.unstickT = 35;
      bot.unstickDir = Math.random() < 0.5 ? -1 : 1;
      if (bot.stuckT > 4) { bot.goal = null; bot.goalUntil = 0; bot.wp = []; bot.stuckT = 0; }
    } else bot.stuckT = Math.max(0, bot.stuckT - 1);
    bot.lastX = s.x; bot.lastZ = s.z;
  }
  if (bot.unstickT > 0) {
    bot.unstickT--;
    inp.right = bot.unstickDir;
    inp.jump = bot.unstickT % 12 === 0;
  }
  // Unarmed and an enemy is close: run away from it
  if (target && !hasGun) {
    bot.aimYaw = yawTo(s.x - target.s.x, s.z - target.s.z);
    inp.fwd = 1;
  }
  inp.yaw = bot.aimYaw;
  inp.pitch = bot.aimPitch;
  return inp;
}
