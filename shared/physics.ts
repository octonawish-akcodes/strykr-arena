// Deterministic player simulation, run identically by client (prediction)
// and server (authority). Pure functions over plain objects.

import {
  AIR_ACCEL, AIR_WISH_CAP, CROUCH_EYE, CROUCH_HEIGHT, CROUCH_SPEED, DT, FRICTION,
  GRAVITY, GROUND_ACCEL, JUMP_SPEED, MAX_HSPEED, PLAYER_RADIUS as R, SLIDE_BOOST,
  SLIDE_COOLDOWN_TICKS, SLIDE_FRICTION, SLIDE_MIN_SPEED, SLIDE_TICKS, STAND_EYE,
  SPEED_BOOST_MUL, STAND_HEIGHT, STEP_HEIGHT, STOP_SPEED, WALK_SPEED,
} from './constants.ts';
import type { Box, MapDef } from './mapkit.ts';
import { CELL, cellKey, gridFor } from './grid.ts';
import { floorAt, heightAt } from './terrain.ts';
import { SWITCH_TICKS, WEAPONS, spreadFor } from './weapons.ts';

export interface PlayerState {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  yaw: number; pitch: number;
  onGround: boolean;
  crouching: boolean;
  slideTicks: number;
  slideCd: number;
  weapon: number;
  ammo: number[]; // per weapon
  fireCd: number;
  reloadTicks: number;
  switchTicks: number;
  trigger: boolean; // fire held last tick (semi-auto needs a release)
  boost: number; // speed power-up ticks remaining
  padded: boolean; // launched by a jump pad this tick (client FX)
  alive: boolean;
  // ---- Royale (unused in arena modes) ----
  /** 0 on foot, 1 in the plane, 2 freefall, 3 parachute. */
  drop: number;
  downed: boolean;
  /** Weapon id per inventory slot (-1 = empty). Empty array = arena (all weapons). */
  slots: number[];
  slot: number;
  /** Reserve ammo per weapon id. Empty array = unlimited (arena). */
  reserve: number[];
  jumpHeld: boolean;
}

export interface Input {
  seq: number;
  fwd: number; // -1..1
  right: number; // -1..1
  jump: boolean;
  crouch: boolean;
  fire: boolean;
  aim: boolean;
  reload: boolean;
  weapon: number;
  yaw: number;
  pitch: number;
  /** Server-time the client was rendering enemies at (for lag compensation). */
  shotT: number;
  // Royale actions
  use?: boolean; // F: pick up / swap / revive (hold)
  ability?: boolean; // E: hero ability
  heal?: boolean; // H: bandage / medkit
  plate?: boolean; // B: armor plate
}

export function createState(x: number, y: number, z: number, yaw = 0): PlayerState {
  return {
    x, y, z, vx: 0, vy: 0, vz: 0, yaw, pitch: 0,
    onGround: false, crouching: false, slideTicks: 0, slideCd: 0,
    weapon: 0, ammo: WEAPONS.map((w) => w.magSize), fireCd: 0, reloadTicks: 0, switchTicks: 0,
    trigger: false, boost: 0, padded: false, alive: true,
    drop: 0, downed: false, slots: [], slot: 0, reserve: [], jumpHeld: false,
  };
}

export const cloneState = (s: PlayerState): PlayerState => ({ ...s, ammo: [...s.ammo], slots: [...s.slots], reserve: [...s.reserve] });
/** Royale: is a weapon in hand? (Arena: always.) */
export const armed = (s: PlayerState) => !s.slots.length || (s.slots[s.slot] ?? -1) >= 0;
/** Ground height directly below (terrain only; boxes handled by collision). */
export const groundBelow = (m: MapDef, x: number, z: number) => (m.terrain ? floorAt(m.terrain, x, z) : -Infinity);
export const heightOf = (s: PlayerState) => (s.crouching || s.downed ? CROUCH_HEIGHT : STAND_HEIGHT);
export const eyeOf = (s: PlayerState) => (s.downed ? 0.55 : s.crouching ? CROUCH_EYE : STAND_EYE);

const EPS = 1e-4;

function overlaps(x: number, y: number, z: number, h: number, b: Box): boolean {
  return (
    x + R > b.min[0] && x - R < b.max[0] &&
    y + h > b.min[1] && y < b.max[1] &&
    z + R > b.min[2] && z - R < b.max[2]
  );
}

/** Boxes whose cells touch the player footprint at (x, z) (may contain duplicates). */
function near(map: readonly Box[], x: number, z: number): Box[] {
  const g = gridFor(map);
  const i0 = Math.floor((x - R) / CELL), i1 = Math.floor((x + R) / CELL);
  const j0 = Math.floor((z - R) / CELL), j1 = Math.floor((z + R) / CELL);
  if (i0 === i1 && j0 === j1) return g.get(cellKey(i0, j0)) ?? [];
  const out: Box[] = [];
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const l = g.get(cellKey(i, j));
    if (l) for (const b of l) out.push(b);
  }
  return out;
}

export function collides(map: readonly Box[], x: number, y: number, z: number, h: number): boolean {
  for (const b of near(map, x, z)) if (overlaps(x, y, z, h, b)) return true;
  return false;
}

function moveHorizontal(s: PlayerState, axis: 0 | 2, d: number, map: readonly Box[], h: number) {
  if (d === 0) return;
  const nx = axis === 0 ? s.x + d : s.x;
  const nz = axis === 2 ? s.z + d : s.z;
  if (!collides(map, nx, s.y, nz, h)) {
    s.x = nx; s.z = nz;
    return;
  }
  // Step up onto low obstacles (stairs, curbs)
  if (s.onGround) {
    const upY = s.y + STEP_HEIGHT;
    if (!collides(map, nx, upY, nz, h)) {
      let top = s.y;
      for (const b of near(map, nx, nz)) if (overlaps(nx, s.y, nz, STEP_HEIGHT, b)) top = Math.max(top, b.max[1]);
      s.y = top; s.x = nx; s.z = nz;
      return;
    }
  }
  // Blocked: slide flush against the nearest face
  const cur = axis === 0 ? s.x : s.z;
  let lim = axis === 0 ? nx : nz;
  for (const b of near(map, nx, nz)) {
    if (!overlaps(nx, s.y, nz, h, b)) continue;
    lim = d > 0 ? Math.min(lim, b.min[axis] - R - EPS) : Math.max(lim, b.max[axis] + R + EPS);
  }
  lim = d > 0 ? Math.max(lim, cur) : Math.min(lim, cur);
  if (axis === 0) { s.x = lim; s.vx = 0; } else { s.z = lim; s.vz = 0; }
}

function moveVertical(s: PlayerState, mapDef: MapDef, h: number) {
  const map = mapDef.boxes;
  const ny = s.y + s.vy * DT;
  s.onGround = false;
  if (mapDef.terrain) {
    const g = floorAt(mapDef.terrain, s.x, s.z);
    if (ny <= g && s.vy <= 0 && !collides(map, s.x, g, s.z, h)) {
      s.y = g; s.vy = 0; s.onGround = true;
      return;
    }
  }
  if (!collides(map, s.x, ny, s.z, h)) {
    s.y = ny;
    return;
  }
  if (s.vy <= 0) {
    let top = -Infinity;
    for (const b of near(map, s.x, s.z)) if (overlaps(s.x, ny, s.z, h, b)) top = Math.max(top, b.max[1]);
    s.y = top;
    s.onGround = true;
  } else {
    let bottom = Infinity;
    for (const b of near(map, s.x, s.z)) if (overlaps(s.x, ny, s.z, h, b)) bottom = Math.min(bottom, b.min[1]);
    s.y = bottom - h - EPS;
  }
  s.vy = 0;
}

function accelerate(s: PlayerState, wx: number, wz: number, capSpeed: number, accel: number, fullSpeed: number) {
  const cur = s.vx * wx + s.vz * wz;
  const add = capSpeed - cur;
  if (add <= 0) return;
  const a = Math.min(accel * DT * fullSpeed, add);
  s.vx += a * wx;
  s.vz += a * wz;
}

export interface SimResult {
  fired: boolean;
  weapon: number;
  spread: number;
}

/** Advance one fixed tick. Mutates `s`. */
export function simulate(s: PlayerState, inp: Input, mapDef: MapDef): SimResult {
  const map = mapDef.boxes;
  if (!s.alive) return { fired: false, weapon: s.weapon, spread: 0 };

  s.yaw = inp.yaw;
  s.pitch = Math.max(-1.55, Math.min(1.55, inp.pitch));
  const jumpEdge = inp.jump && !s.jumpHeld;
  s.jumpHeld = inp.jump;
  if (s.drop > 0) return simulateDrop(s, inp, mapDef, jumpEdge);

  // --- Crouch / slide ---
  if (s.slideCd > 0) s.slideCd--;
  if (s.downed) { s.crouching = true; s.slideTicks = 0; } else if (inp.crouch && !s.crouching) {
    s.crouching = true;
    const sp = Math.hypot(s.vx, s.vz);
    if (s.onGround && sp > SLIDE_MIN_SPEED && s.slideCd === 0) {
      s.slideTicks = SLIDE_TICKS;
      s.slideCd = SLIDE_COOLDOWN_TICKS;
      const k = (sp + SLIDE_BOOST) / sp;
      s.vx *= k; s.vz *= k;
    }
  } else if (!inp.crouch && s.crouching && !collides(map, s.x, s.y, s.z, STAND_HEIGHT)) {
    s.crouching = false;
  }
  if (!s.crouching) s.slideTicks = 0;
  else if (s.slideTicks > 0) s.slideTicks--;
  const sliding = s.slideTicks > 0;

  // --- Wish direction ---
  const fwd = Math.max(-1, Math.min(1, inp.fwd));
  const right = Math.max(-1, Math.min(1, inp.right));
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  let wx = -sin * fwd + cos * right;
  let wz = -cos * fwd - sin * right;
  const wl = Math.hypot(wx, wz);
  if (wl > 0) { wx /= wl; wz /= wl; }
  const wdef = WEAPONS[s.weapon] ?? WEAPONS[0];
  if (s.boost > 0) s.boost--;
  let maxSpeed = (s.crouching && !sliding ? CROUCH_SPEED : WALK_SPEED) * wdef.speedMul
    * (inp.aim ? wdef.adsSpeedMul : 1) * (s.boost > 0 ? SPEED_BOOST_MUL : 1);
  if (s.downed) maxSpeed = DOWNED_SPEED;
  if (mapDef.terrain && s.y < mapDef.terrain.sea - 0.4) maxSpeed *= 0.55; // wading / swimming

  if (s.onGround) {
    if (inp.jump && !s.downed) {
      s.vy = JUMP_SPEED;
      s.onGround = false; // skip friction this tick -> bunny hopping keeps speed
    } else {
      const sp = Math.hypot(s.vx, s.vz);
      if (sp > 0) {
        const control = Math.max(sp, STOP_SPEED);
        const drop = control * (sliding ? SLIDE_FRICTION : FRICTION) * DT;
        const k = Math.max(sp - drop, 0) / sp;
        s.vx *= k; s.vz *= k;
      }
    }
    if (wl > 0) {
      if (sliding) accelerate(s, wx, wz, maxSpeed, 2, maxSpeed);
      else accelerate(s, wx, wz, maxSpeed, GROUND_ACCEL, maxSpeed);
    }
  } else if (wl > 0) {
    accelerate(s, wx, wz, Math.min(maxSpeed, AIR_WISH_CAP), AIR_ACCEL, maxSpeed);
  }

  const hs = Math.hypot(s.vx, s.vz);
  if (hs > MAX_HSPEED) { s.vx *= MAX_HSPEED / hs; s.vz *= MAX_HSPEED / hs; }

  // --- Integrate + collide ---
  s.vy -= GRAVITY * DT;
  const h = heightOf(s);
  const wasGround = s.onGround;
  moveHorizontal(s, 0, s.vx * DT, map, h);
  moveHorizontal(s, 2, s.vz * DT, map, h);
  moveVertical(s, mapDef, h);
  if (mapDef.terrain) settleOnTerrain(s, mapDef, h, wasGround && !inp.jump);

  // Jump pads: standing on one launches you along its precomputed arc
  s.padded = false;
  if (s.onGround) {
    for (const p of mapDef.pads) {
      if (Math.abs(s.x - p.x) < p.half && Math.abs(s.z - p.z) < p.half && Math.abs(s.y - p.top) < 0.05) {
        s.x = p.x; s.z = p.z;
        s.vx = p.v[0]; s.vy = p.v[1]; s.vz = p.v[2];
        s.onGround = false;
        s.padded = true;
        break;
      }
    }
  }

  // --- Weapons ---
  let fired = false;
  if (s.slots.length) {
    // Royale: input.weapon picks an inventory slot
    const want = Math.max(0, Math.min(s.slots.length - 1, inp.weapon | 0));
    const id = s.slots[want] ?? -1;
    if (want !== s.slot || (id >= 0 && id !== s.weapon)) {
      s.slot = want;
      if (id >= 0) s.weapon = id;
      s.switchTicks = SWITCH_TICKS;
      s.reloadTicks = 0;
    }
  } else {
    const want = Math.max(0, Math.min(WEAPONS.length - 1, inp.weapon | 0));
    if (want !== s.weapon) {
      s.weapon = want;
      s.switchTicks = SWITCH_TICKS;
      s.reloadTicks = 0;
    }
  }
  const w = WEAPONS[s.weapon];
  const hasGun = armed(s) && !s.downed;
  const limited = s.reserve.length > 0;
  if (s.switchTicks > 0) s.switchTicks--;
  if (s.fireCd > 0) s.fireCd--;
  if (s.reloadTicks > 0) {
    s.reloadTicks--;
    if (s.reloadTicks === 0) {
      if (limited) {
        const take = Math.min(w.magSize - s.ammo[s.weapon], s.reserve[s.weapon] ?? 0);
        s.ammo[s.weapon] += take;
        s.reserve[s.weapon] -= take;
      } else s.ammo[s.weapon] = w.magSize;
    }
  }
  const canReload = !limited || (s.reserve[s.weapon] ?? 0) > 0;
  if (hasGun && inp.reload && canReload && s.reloadTicks === 0 && s.switchTicks === 0 && s.ammo[s.weapon] < w.magSize) {
    s.reloadTicks = w.reloadTicks;
  }
  const pull = inp.fire && (w.auto || !s.trigger);
  s.trigger = inp.fire;
  let spread = 0;
  if (hasGun && pull && s.fireCd === 0 && s.reloadTicks === 0 && s.switchTicks === 0 && s.ammo[s.weapon] > 0) {
    s.ammo[s.weapon]--;
    s.fireCd = w.fireTicks;
    fired = true;
    spread = spreadFor(w, s, inp.aim);
    if (s.ammo[s.weapon] === 0 && canReload) s.reloadTicks = w.reloadTicks;
  }
  return { fired, weapon: s.weapon, spread };
}

// ---------------------------------------------------------------- terrain + royale drop

const DOWNED_SPEED = 1.6;
export const PLANE_ALT = 180;
export const FREEFALL_SPEED = 20; // horizontal
export const FREEFALL_FALL = 32; // terminal fall speed (m/s)
export const DIVE_FALL = 52; // looking straight down
export const CHUTE_SPEED = 11;
export const CHUTE_FALL = 6.5;
export const AUTO_CHUTE_AGL = 90; // parachute opens by itself this high above the ground

/** Keep walkers glued to slopes and inside the island bounds. */
function settleOnTerrain(s: PlayerState, m: MapDef, h: number, stick: boolean) {
  const t = m.terrain!;
  const lim = m.half - 1;
  if (Math.abs(s.x) > lim) { s.x = Math.sign(s.x) * lim; s.vx = 0; }
  if (Math.abs(s.z) > lim) { s.z = Math.sign(s.z) * lim; s.vz = 0; }
  const g = floorAt(t, s.x, s.z);
  if (s.y < g && !collides(m.boxes, s.x, g, s.z, h)) {
    s.y = g; if (s.vy < 0) s.vy = 0; s.onGround = true;
  } else if (stick && !s.onGround && s.vy <= 0 && s.y - g < 0.7 && s.y - g > 0 && !collides(m.boxes, s.x, g, s.z, h)) {
    s.y = g; s.vy = 0; s.onGround = true; // walking downhill
  }
}

function steer(s: PlayerState, inp: Input, speed: number, accel: number) {
  const fwd = Math.max(-1, Math.min(1, inp.fwd)), right = Math.max(-1, Math.min(1, inp.right));
  const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
  let wx = -sin * fwd + cos * right, wz = -cos * fwd - sin * right;
  const wl = Math.hypot(wx, wz);
  if (wl > 0) { wx /= wl; wz /= wl; }
  const tx = wx * speed, tz = wz * speed;
  const k = Math.min(1, accel * DT);
  s.vx += (tx - s.vx) * k;
  s.vz += (tz - s.vz) * k;
}

function simulateDrop(s: PlayerState, inp: Input, m: MapDef, jumpEdge: boolean): SimResult {
  const res = { fired: false, weapon: s.weapon, spread: 0 };
  s.crouching = false;
  if (s.drop === 1) {
    // In the plane: fly along the plane's velocity until you jump
    s.x += s.vx * DT; s.z += s.vz * DT; s.y = PLANE_ALT; s.vy = 0;
    if (jumpEdge) { s.drop = 2; s.vx *= 0.35; s.vz *= 0.35; s.vy = -4; }
    return res;
  }
  const g = Math.max(groundBelow(m, s.x, s.z), 0);
  if (s.drop === 2) {
    steer(s, inp, FREEFALL_SPEED, 1.2);
    const term = -(FREEFALL_FALL + (DIVE_FALL - FREEFALL_FALL) * Math.max(0, Math.min(1, (-s.pitch - 0.3) / 0.9)));
    s.vy = Math.max(term, s.vy - GRAVITY * DT);
    if (s.y - g < AUTO_CHUTE_AGL || (jumpEdge && s.y - g < PLANE_ALT - 30)) { s.drop = 3; s.vy = Math.max(s.vy, -14); }
  } else {
    steer(s, inp, CHUTE_SPEED * (inp.fwd > 0 ? 1 : 0.7), 1.6);
    s.vy += (-CHUTE_FALL - s.vy) * Math.min(1, 2 * DT);
  }
  const h = STAND_HEIGHT;
  moveHorizontal(s, 0, s.vx * DT, m.boxes, h);
  moveHorizontal(s, 2, s.vz * DT, m.boxes, h);
  moveVertical(s, m, h);
  if (m.terrain) settleOnTerrain(s, m, h, false);
  if (s.onGround) { s.drop = 0; s.vx *= 0.3; s.vz *= 0.3; }
  return res;
}

export { heightAt };
