// Battle-royale rules shared by client and server: items, zone phases, abilities, tuning.
// Numbers come from design/gdd/systems-index.md and design/levels/ember-isle.md.

import { WEAPONS } from './weapons.ts';

export type TeamSize = 1 | 2 | 4;
export const BR_CAPACITY = 32; // players per match (bots fill)
export const BR_LOBBY_MS = 30_000;
export const BR_END_MS = 15_000;
export const BR_SLOTS = 2;

// ---------------------------------------------------------------- items

export type ItemKind = 'weapon' | 'ammo' | 'armor' | 'bandage' | 'medkit' | 'plate';
export const ITEM_KINDS: readonly ItemKind[] = ['weapon', 'ammo', 'armor', 'bandage', 'medkit', 'plate'];
/** Ground item on the wire: [id, kindIndex, w (weapon id / armor tier), n (amount), x, y, z]. */
export type SnapItem = [number, number, number, number, number, number, number];

export const RARITY_COLOR = ['#c9ced8', '#5dd35d', '#3ea2ff', '#b065ff', '#ffc23d'];
/** Weapon rarity (drives the glow colour): AR blue, SMG green, sniper purple, shotgun blue. */
export const WEAPON_RARITY = [2, 1, 3, 2];
export const ARMOR_MAX = [0, 25, 50, 75];
export const ARMOR_ABSORB = 0.7; // share of each hit the armor takes
export const reserveCap = (w: number) => WEAPONS[w].magSize * 4;
export const ammoPack = (w: number) => Math.max(5, Math.round(WEAPONS[w].magSize * 1.5));
export const CARRY = { bandage: 10, medkit: 3, plate: 6 } as const;

export const USE_MS = { bandage: 3000, medkit: 7000, plate: 4000, revive: 5000 } as const;
export const BANDAGE_HEAL = 20;
export const BANDAGE_CAP = 75;

export function itemLabel(kind: ItemKind, w: number, n: number): string {
  switch (kind) {
    case 'weapon': return WEAPONS[w]?.name ?? 'WEAPON';
    case 'ammo': return `${WEAPONS[w]?.short ?? ''} AMMO ×${n}`;
    case 'armor': return `ARMOR T${w}`;
    case 'bandage': return `BANDAGE${n > 1 ? ` ×${n}` : ''}`;
    case 'medkit': return 'MEDKIT';
    case 'plate': return `ARMOR PLATE${n > 1 ? ` ×${n}` : ''}`;
  }
}
export function itemRarity(kind: ItemKind, w: number): number {
  if (kind === 'weapon') return WEAPON_RARITY[w] ?? 1;
  if (kind === 'armor') return w + 1;
  if (kind === 'medkit') return 3;
  if (kind === 'plate') return 2;
  return 0;
}

// ---------------------------------------------------------------- zone

export interface ZonePhase { wait: number; shrink: number; r: number; dps: number }
/** Seconds / metres / damage per second. Phase 1 wait starts when the plane takes off. */
export const ZONE_PHASES: readonly ZonePhase[] = [
  { wait: 95, shrink: 60, r: 330, dps: 1 },
  { wait: 60, shrink: 45, r: 200, dps: 2 },
  { wait: 50, shrink: 40, r: 120, dps: 4 },
  { wait: 40, shrink: 30, r: 65, dps: 6 },
  { wait: 30, shrink: 25, r: 30, dps: 8 },
  { wait: 20, shrink: 20, r: 0, dps: 12 },
];
export const ZONE_START_R = 600;

// ---------------------------------------------------------------- knock-down

export const DOWNED_HP = 100; // "bleed" health while knocked
export const BLEED_PER_SEC = 4; // 25 s to bleed out
export const REVIVE_RANGE = 2.4;
export const REVIVE_HP = 30;

// ---------------------------------------------------------------- abilities (key E)

export interface AbilityDef { name: string; key: string; cooldown: number; blurb: string }
/** One per hero id (VOLT, KAIRA, RYU, MIKA, SHADE). Cooldowns in seconds. */
export const ABILITIES: readonly AbilityDef[] = [
  { name: 'SURGE DASH', key: 'dash', cooldown: 18, blurb: 'Burst forward ~9 m, even in mid-air' },
  { name: 'ECHO SCAN', key: 'scan', cooldown: 40, blurb: 'Reveal enemies within 45 m to your squad for 4 s' },
  { name: 'BULWARK', key: 'wall', cooldown: 35, blurb: 'Deploy a bullet-proof barrier (350 HP, 15 s)' },
  { name: 'FIELD STIM', key: 'stim', cooldown: 45, blurb: 'Heal you and squadmates within 8 m by 40 HP' },
  { name: 'SMOKE VEIL', key: 'smoke', cooldown: 30, blurb: 'Throw a 7 m smoke cloud up to 30 m away' },
];
export const SCAN_RANGE = 45;
export const SCAN_MS = 4000;
export const WALL_HP = 350;
export const WALL_MS = 15_000;
export const WALL_W = 3.2;
export const WALL_H = 2.2;
export const STIM_HEAL = 40;
export const STIM_RANGE = 8;
export const SMOKE_R = 7;
export const SMOKE_MS = 10_000;
export const SMOKE_RANGE = 30;
export const DASH_SPEED = 21;

/** Ability effects on the wire. Walls are axis-aligned boxes (for cheap ray tests). */
export interface BrFx {
  id: number;
  k: 'wall' | 'smoke' | 'scan';
  x: number; y: number; z: number;
  ax?: boolean; // wall runs along X
  r?: number; // smoke / scan radius
  tm: number; // owning team
  ms: number; // ms left
}

export function wallBox(f: BrFx): { min: [number, number, number]; max: [number, number, number] } {
  const hw = WALL_W / 2, t = 0.25;
  return f.ax
    ? { min: [f.x - hw, f.y, f.z - t], max: [f.x + hw, f.y + WALL_H, f.z + t] }
    : { min: [f.x - t, f.y, f.z - hw], max: [f.x + t, f.y + WALL_H, f.z + hw] };
}

/** Ray vs sphere entry distance, or -1. */
export function raySphere(o: readonly number[], d: readonly number[], c: readonly number[], r: number): number {
  const ox = o[0] - c[0], oy = o[1] - c[1], oz = o[2] - c[2];
  const b = ox * d[0] + oy * d[1] + oz * d[2];
  const cc = ox * ox + oy * oy + oz * oz - r * r;
  if (cc < 0) return 0;
  const disc = b * b - cc;
  if (disc < 0 || b > 0) return -1;
  return -b - Math.sqrt(disc);
}

// ---------------------------------------------------------------- wire data

export interface ZoneInfo {
  x: number; z: number; r: number; // current circle (interpolated while shrinking)
  nx: number; nz: number; nr: number; // next safe circle
  ph: number; // phase index (0-based), ZONE_PHASES.length = final
  shrinking: boolean;
  next: number; // ms until the next zone event
  dps: number;
}
export interface PlaneInfo { x: number; z: number; dx: number; dz: number; speed: number; active: boolean }

export interface RoyaleInfo {
  size: TeamSize;
  alive: number; // players alive (incl. downed)
  teams: number; // squads alive
  zone: ZoneInfo;
  plane: PlaneInfo;
  fx: BrFx[];
}

/** Your own inventory + status (sent only to you). */
export interface RoyaleMe {
  armor: number;
  tier: number;
  bandage: number;
  medkit: number;
  plate: number;
  abil: number; // ms until the ability is ready
  use: { k: string; rem: number; total: number } | null;
  kills: number;
  spectate: number; // player id to watch when out (0 = none)
  placed: number; // 0 = still in it
}
