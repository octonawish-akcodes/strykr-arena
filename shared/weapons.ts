// Weapon definitions + deterministic spread, shared by client (prediction/FX)
// and server (authoritative hits). Spread uses a seeded RNG keyed on the input
// sequence number, so client tracers line up exactly with server hit checks.

import { WALK_SPEED } from './constants.ts';
import type { Vec3 } from './map.ts';
import { dirFromAngles } from './raycast.ts';

export interface WeaponDef {
  id: number;
  name: string;
  short: string;
  magSize: number;
  fireTicks: number; // ticks between shots (60 Hz)
  reloadTicks: number;
  auto: boolean; // hold to fire vs. click per shot
  pellets: number;
  bodyDmg: number; // per pellet
  headDmg: number;
  falloffStart: number; // metres
  falloffEnd: number;
  minDmgMul: number; // damage multiplier at/after falloffEnd
  range: number;
  hipSpread: number; // radians (cone radius)
  adsSpread: number;
  moveSpread: number;
  airSpread: number;
  recoil: number; // client-side camera kick (radians)
  adsFov: number;
  speedMul: number;
  adsSpeedMul: number;
  scope: boolean;
}

export const WEAPONS: readonly WeaponDef[] = [
  {
    id: 0, name: 'VOLT AR', short: 'AR', magSize: 30, fireTicks: 6, reloadTicks: 90, auto: true, pellets: 1,
    bodyDmg: 20, headDmg: 40, falloffStart: 30, falloffEnd: 70, minDmgMul: 0.7, range: 250,
    hipSpread: 0.022, adsSpread: 0.002, moveSpread: 0.015, airSpread: 0.04, recoil: 0.011,
    adsFov: 55, speedMul: 1, adsSpeedMul: 0.7, scope: false,
  },
  {
    id: 1, name: 'HORNET SMG', short: 'SMG', magSize: 36, fireTicks: 4, reloadTicks: 75, auto: true, pellets: 1,
    bodyDmg: 14, headDmg: 24, falloffStart: 12, falloffEnd: 35, minDmgMul: 0.55, range: 200,
    hipSpread: 0.03, adsSpread: 0.012, moveSpread: 0.008, airSpread: 0.03, recoil: 0.007,
    adsFov: 65, speedMul: 1.08, adsSpeedMul: 0.85, scope: false,
  },
  {
    id: 2, name: 'LONGBOLT', short: 'SNIPER', magSize: 5, fireTicks: 60, reloadTicks: 120, auto: false, pellets: 1,
    bodyDmg: 75, headDmg: 150, falloffStart: 400, falloffEnd: 500, minDmgMul: 1, range: 400,
    hipSpread: 0.08, adsSpread: 0, moveSpread: 0.05, airSpread: 0.12, recoil: 0.06,
    adsFov: 22, speedMul: 0.92, adsSpeedMul: 0.45, scope: true,
  },
  {
    id: 3, name: 'BREACHER', short: 'SHOTGUN', magSize: 6, fireTicks: 48, reloadTicks: 100, auto: false, pellets: 8,
    bodyDmg: 13, headDmg: 18, falloffStart: 6, falloffEnd: 20, minDmgMul: 0.15, range: 60,
    hipSpread: 0.085, adsSpread: 0.065, moveSpread: 0.015, airSpread: 0.03, recoil: 0.05,
    adsFov: 72, speedMul: 1, adsSpeedMul: 0.8, scope: false,
  },
];

export const SWITCH_TICKS = 20;

export interface SpreadState {
  vx: number; vz: number; onGround: boolean; crouching: boolean; slideTicks: number;
}

export function spreadFor(w: WeaponDef, s: SpreadState, aiming: boolean): number {
  let sp = aiming ? w.adsSpread : w.hipSpread;
  const hs = Math.hypot(s.vx, s.vz);
  if (!s.onGround) sp += w.airSpread;
  else if (hs > 1) sp += w.moveSpread * Math.min(1, hs / WALK_SPEED);
  if (s.crouching && s.onGround && s.slideTicks === 0) sp *= 0.7;
  return sp;
}

/** mulberry32 — tiny deterministic PRNG. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pellet directions for one trigger pull. Same inputs => same output on client and server. */
export function shotDirs(w: WeaponDef, yaw: number, pitch: number, spread: number, seq: number): Vec3[] {
  const r = rng(Math.imul(seq, 2654435761) ^ (w.id * 97));
  const out: Vec3[] = [];
  for (let i = 0; i < w.pellets; i++) {
    const ang = r() * Math.PI * 2;
    const mag = spread * Math.sqrt(r());
    out.push(dirFromAngles(yaw + Math.cos(ang) * mag, pitch + Math.sin(ang) * mag));
  }
  return out;
}

export function damageAt(w: WeaponDef, head: boolean, dist: number): number {
  const base = head ? w.headDmg : w.bodyDmg;
  if (dist <= w.falloffStart) return base;
  const k = Math.min(1, (dist - w.falloffStart) / Math.max(1, w.falloffEnd - w.falloffStart));
  return base * (1 - k * (1 - w.minDmgMul));
}
