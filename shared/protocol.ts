// Wire messages. JSON for the prototype; swap to a binary format
// (msgpack / hand-packed ArrayBuffers) + delta compression before launch.

import type { PickupKind, Vec3 } from './map.ts';
import type { Input, PlayerState } from './physics.ts';

import type { GameMode } from './modes.ts';
import type { RoyaleInfo, RoyaleMe, SnapItem, TeamSize } from './royale.ts';
export type { GameMode };
export type TimeOfDay = 'day' | 'sunset' | 'night';
export const TEAM_NAMES = ['VOLT', 'SURGE'] as const;

export interface SnapPlayer {
  id: number;
  n: string; // name
  x: number; y: number; z: number;
  yw: number; pt: number; // yaw, pitch
  c: boolean; // crouching
  g: boolean; // on ground (footsteps)
  hp: number;
  a: boolean; // alive
  k: number; d: number; // kills, deaths
  b: boolean; // is bot
  w: number; // weapon
  sp: boolean; // spawn protected
  tm: number; // team (0/1), -1 in FFA
  oc: number; // overcharge seconds left
  bs: number; // speed boost seconds left
  lv: number; // account level (0 for bots)
  cl: string; // clan tag ('' if none)
  uv: number; // UAV seconds left
  cm: number; // weapon camo id
  hr: number; // hero id
  // Royale
  ar?: number; // armor points
  at?: number; // armor tier
  dn?: boolean; // knocked down
  dp?: number; // drop state (1 plane, 2 freefall, 3 parachute)
  rv?: boolean; // revealed by an enemy scan (for you)
}

export interface MatchInfo {
  ph: 'lobby' | 'play' | 'end';
  rem: number; // ms remaining in this phase
  w: string; // winner name / team (end phase)
  mode: GameMode;
  tod: TimeOfDay;
  ts: [number, number]; // team scores (TDM / Hardpoint)
  limit: number;
  map: string;
  hp: { i: number; owner: number; contested: boolean; next: number } | null; // hardpoint state
  vote: { opts: { map: string; mode: GameMode }[]; tally: number[] } | null; // end-of-match vote
  br?: RoyaleInfo;
}

export interface RoomInfo { id: string; code: string; name: string; private: boolean; map: string; mode: GameMode; players: number; max: number; size?: TeamSize }

export interface Challenge { id: string; text: string; goal: number; progress: number; done: boolean; xp: number }

export interface PlayerSummary {
  id: number;
  n: string;
  tm: number;
  k: number;
  d: number;
  acc: number; // 0..1
  hs: number; // headshot kills
  long: number; // longest kill (m)
  dmg: number;
}

export interface Profile {
  name: string;
  level: number;
  xp: number; // progress into the current level
  next: number; // xp needed for next level
  kills: number;
  deaths: number;
  wins: number;
  matches: number;
  headshots: number;
  bestStreak: number;
  clan: string; // clan tag ('' if none)
  rank: number; // global XP rank (0 = unranked)
  challenges: Challenge[];
}

export interface ClanMember { name: string; level: number; online: boolean; owner: boolean }
export interface ClanInfo {
  tag: string;
  name: string;
  code: string; // invite code (members only)
  members: ClanMember[];
  kills: number;
  wins: number;
  rank: number;
}
export interface BoardPlayer { rank: number; name: string; clan: string; level: number; xp: number; kills: number; wins: number }
export interface BoardClan { rank: number; tag: string; name: string; members: number; kills: number; wins: number; score: number }

export type ServerMsg =
  | { t: 'welcome'; id: number; profile: Profile | null; room: RoomInfo }
  | { t: 'challenge'; text: string; xp: number }
  | { t: 's'; st: number; ack: number; me: PlayerState | null; p: SnapPlayer[]; m: MatchInfo; pk: number[]; bx: number[]; rv?: RoyaleMe; it?: SnapItem[] }
  | { t: 'placed'; place: number; of: number; kills: number; win: boolean; squad: { n: string; k: number; dmg: number }[] }
  | { t: 'knock'; by: string; victim: string; vid: number; vtm: number; ktm: number; w: number }
  | { t: 'notice'; text: string; color?: string }
  | { t: 'kill'; killer: number; victim: number; kn: string; vn: string; hs: boolean; w: number; dist: number; ktm: number; vtm: number }
  | { t: 'hit'; hs: boolean; kill: boolean; dmg: number; at: Vec3 }
  | { t: 'dmg'; hp: number; fx: number; fz: number }
  | { t: 'shot'; id: number; w: number; o: Vec3; e: Vec3[] }
  | { t: 'pickup'; id: number; by: number; kind: PickupKind }
  | { t: 'boom'; id: number; at: Vec3 }
  | { t: 'chat'; id: number; n: string; text: string; tm: number; sys?: boolean; team?: boolean; cl?: string }
  | { t: 'clan'; clan: ClanInfo | null; error?: string; notice?: string }
  | { t: 'board'; players: BoardPlayer[]; clans: BoardClan[]; online: number }
  | { t: 'xp'; amount: number; reason: string; profile: Profile; levelUp: boolean }
  | { t: 'summary'; mvp: string; players: PlayerSummary[]; mode: GameMode; ts: [number, number] }
  | { t: 'pong'; c: number };

export type ClientMsg =
  | { t: 'join'; name: string; token: string; camo?: number; hero?: number; room?: string; create?: { map: string; mode: GameMode; bots: boolean; size?: TeamSize }; royale?: TeamSize }
  | { t: 'vote'; i: number }
  | { t: 'camo'; id: number }
  | { t: 'hero'; id: number }
  | { t: 'in'; l: Input[] }
  | { t: 'chat'; text: string; team?: boolean }
  | { t: 'clan'; action: 'get' | 'create' | 'join' | 'leave'; token: string; name?: string; tag?: string; clanName?: string; code?: string }
  | { t: 'ping'; c: number };
