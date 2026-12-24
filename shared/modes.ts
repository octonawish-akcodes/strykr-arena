// Game modes, gun-game ladder, killstreak + cosmetic definitions (shared client/server).

export type GameMode = 'ffa' | 'tdm' | 'hardpoint' | 'gungame' | 'royale';

export const MODE_INFO: Record<GameMode, { name: string; short: string; teams: boolean; limit: number; blurb: string }> = {
  ffa: { name: 'FREE-FOR-ALL', short: 'FFA', teams: false, limit: 30, blurb: 'Every player for themselves' },
  tdm: { name: 'TEAM DEATHMATCH', short: 'TDM', teams: true, limit: 60, blurb: 'VOLT vs SURGE — team kills win' },
  hardpoint: { name: 'HARDPOINT', short: 'HP', teams: true, limit: 150, blurb: 'Hold the rotating zone to score' },
  gungame: { name: 'GUN GAME', short: 'GG', teams: false, limit: 16, blurb: 'Every 2 kills = new weapon, finish the ladder' },
  royale: { name: 'STRYKR ROYALE', short: 'BR', teams: true, limit: 0, blurb: 'Last squad standing on Ember Isle' },
};
/** Arena modes (votes, private arena rooms). */
export const MODES = (Object.keys(MODE_INFO) as GameMode[]).filter((m) => m !== 'royale');

/** Gun Game ladder (weapon ids). Two kills per tier; completing the ladder wins. */
export const GG_LADDER = [1, 0, 3, 2, 1, 0, 3, 2] as const;
export const GG_KILLS_PER_TIER = 2;
export const ggTier = (kills: number) => Math.min(GG_LADDER.length - 1, Math.floor(kills / GG_KILLS_PER_TIER));
export const ggWeapon = (kills: number) => GG_LADDER[ggTier(kills)];

export const HARDPOINT_ROTATE_MS = 60_000;
export const UAV_STREAK = 4;
export const UAV_MS = 10_000;

export interface Camo { id: number; name: string; level: number; color: number | null; glow: boolean }
export const CAMOS: readonly Camo[] = [
  { id: 0, name: 'Factory', level: 1, color: null, glow: false },
  { id: 1, name: 'Carbon', level: 2, color: 0x2b2d34, glow: false },
  { id: 2, name: 'Volt Gold', level: 4, color: 0xffc400, glow: true },
  { id: 3, name: 'Cyber Cyan', level: 6, color: 0x22d3ee, glow: true },
  { id: 4, name: 'Magma', level: 8, color: 0xff5a1a, glow: true },
  { id: 5, name: 'Neon Pink', level: 10, color: 0xff3d9a, glow: true },
  { id: 6, name: 'Emerald', level: 12, color: 0x22c55e, glow: true },
  { id: 7, name: 'Diamond', level: 15, color: 0xc7f2ff, glow: true },
];

/** Playable heroes (cosmetic). Original designs. */
export interface Hero {
  id: number;
  name: string;
  role: string;
  hairStyle: 'spiky' | 'long' | 'messy' | 'bob' | 'hood';
  hair: number;
  eyes: string;
  skin: number;
  jacket: number;
  pants: number;
  trim: number;
  scarf?: number;
  headphones?: boolean;
  clip?: number;
  mask?: boolean;
  smile?: boolean;
}
export const HEROES: readonly Hero[] = [
  { id: 0, name: 'VOLT', role: 'Speed demon', hairStyle: 'spiky', hair: 0xffd23f, eyes: '#29e3ff', skin: 0xf2c9a8, jacket: 0x23262f, pants: 0x2c3140, trim: 0xffd400, headphones: true, smile: true },
  { id: 1, name: 'KAIRA', role: 'Ice-cold sniper', hairStyle: 'long', hair: 0xe9edf7, eyes: '#a96cff', skin: 0xf6d7c3, jacket: 0xf1f3f8, pants: 0x3b3552, trim: 0x7a4cff, scarf: 0x7a4cff },
  { id: 2, name: 'RYU', role: 'Front-line brawler', hairStyle: 'messy', hair: 0x22305e, eyes: '#ff4b4b', skin: 0xe2b18e, jacket: 0x4a4f5c, pants: 0x2a2d36, trim: 0xd33a3a, scarf: 0xd33a3a },
  { id: 3, name: 'MIKA', role: 'Cheerful tactician', hairStyle: 'bob', hair: 0xff8a3d, eyes: '#3bd66b', skin: 0xf7d2b8, jacket: 0x34b866, pants: 0x2d3346, trim: 0xffffff, clip: 0xffd400, smile: true },
  { id: 4, name: 'SHADE', role: 'Silent infiltrator', hairStyle: 'hood', hair: 0x1c1d24, eyes: '#ff3d9a', skin: 0xd9b49a, jacket: 0x191a21, pants: 0x191a21, trim: 0xff3d9a, mask: true },
];
