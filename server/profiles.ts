// Lightweight persistent player profiles (no sign-up needed).
// The browser keeps a random secret token; we store only its SHA-256 hash.
// Swap this file for a real database + auth provider when you add accounts.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { xpToNext } from '../shared/constants.ts';
import type { BoardPlayer, Challenge, Profile } from '../shared/protocol.ts';
import { tagOf } from './clans.ts';

interface Stored {
  name: string;
  totalXp: number;
  kills: number;
  deaths: number;
  wins: number;
  matches: number;
  headshots: number;
  bestStreak: number;
  lastSeen: string;
  daily?: { day: string; ids: string[]; progress: number[]; done: boolean[] };
}

// ---------------------------------------------------------------- daily challenges

export type ChallengeEvent =
  | 'kills' | 'headshots' | 'wins' | 'barrel' | 'longshot' | 'sniper' | 'shotgun' | 'smg' | 'pickups' | 'matches' | 'hardpoint' | 'streak';
const POOL: { id: ChallengeEvent; text: string; goal: number; xp: number; max?: boolean }[] = [
  { id: 'kills', text: 'Get 15 kills', goal: 15, xp: 400 },
  { id: 'headshots', text: 'Get 5 headshot kills', goal: 5, xp: 400 },
  { id: 'wins', text: 'Win a match', goal: 1, xp: 500 },
  { id: 'barrel', text: 'Get 2 explosive-barrel kills', goal: 2, xp: 450 },
  { id: 'longshot', text: 'Get 3 kills from 40 m or more', goal: 3, xp: 450 },
  { id: 'sniper', text: 'Get 5 LONGBOLT kills', goal: 5, xp: 400 },
  { id: 'shotgun', text: 'Get 5 BREACHER kills', goal: 5, xp: 400 },
  { id: 'smg', text: 'Get 8 HORNET SMG kills', goal: 8, xp: 400 },
  { id: 'pickups', text: 'Collect 8 pickups', goal: 8, xp: 300 },
  { id: 'matches', text: 'Finish 3 matches', goal: 3, xp: 350 },
  { id: 'hardpoint', text: 'Hold a hardpoint for 60 seconds', goal: 60, xp: 450 },
  { id: 'streak', text: 'Get a 5 kill streak', goal: 5, xp: 500, max: true },
];
const today = () => new Date().toISOString().slice(0, 10);

function dailyFor(s: Stored, key: string) {
  const day = today();
  if (s.daily?.day !== day) {
    // Deterministic pick of 3 distinct challenges per player per day
    const h = createHash('sha256').update(key + day).digest();
    const ids: string[] = [];
    for (let i = 0; ids.length < 3; i++) {
      const c = POOL[h[i % h.length] % POOL.length];
      if (!ids.includes(c.id)) ids.push(c.id);
    }
    s.daily = { day, ids, progress: [0, 0, 0], done: [false, false, false] };
    dirty = true;
  }
  return s.daily;
}

function challengeView(s: Stored, key: string): Challenge[] {
  const d = dailyFor(s, key);
  return d.ids.map((id, i) => {
    const c = POOL.find((p) => p.id === id)!;
    return { id, text: c.text, goal: c.goal, progress: Math.min(c.goal, d.progress[i]), done: d.done[i], xp: c.xp };
  });
}

/** Record progress; returns completed challenges (their XP is awarded here). */
export function challengeEvent(key: string | null, ev: ChallengeEvent, amount = 1): { text: string; xp: number }[] {
  if (!key || !db[key]) return [];
  const s = db[key];
  const d = dailyFor(s, key);
  const done: { text: string; xp: number }[] = [];
  d.ids.forEach((id, i) => {
    if (id !== ev || d.done[i]) return;
    const c = POOL.find((p) => p.id === id)!;
    d.progress[i] = c.max ? Math.max(d.progress[i], amount) : d.progress[i] + amount;
    if (d.progress[i] >= c.goal) {
      d.done[i] = true;
      s.totalXp += c.xp;
      done.push({ text: c.text, xp: c.xp });
    }
    dirty = true;
  });
  if (done.length) ranksAt = 0;
  return done;
}

const DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));
const PATH = DATA_DIR + 'profiles.json';
let db: Record<string, Stored> = {};
try { if (existsSync(PATH)) db = JSON.parse(readFileSync(PATH, 'utf8')); } catch { db = {}; }

let dirty = false;
setInterval(() => {
  if (!dirty) return;
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(PATH, JSON.stringify(db));
  dirty = false;
}, 20_000).unref();

export const validToken = (t: unknown): t is string => typeof t === 'string' && /^[a-f0-9]{32}$/.test(t);
export const keyFor = (token: string) => createHash('sha256').update(token).digest('hex');

export function levelOf(totalXp: number) {
  let level = 1, rest = totalXp;
  while (rest >= xpToNext(level)) { rest -= xpToNext(level); level++; }
  return { level, xp: rest, next: xpToNext(level) };
}

// Global XP ranks, recomputed at most every 2 s
let ranks = new Map<string, number>();
let ranksAt = 0;
function rankOf(key: string): number {
  if (Date.now() - ranksAt > 2000) {
    ranks = new Map(Object.entries(db).filter(([, s]) => s.totalXp > 0)
      .sort((a, b) => b[1].totalXp - a[1].totalXp).map(([k], i) => [k, i + 1]));
    ranksAt = Date.now();
  }
  return ranks.get(key) ?? 0;
}

function view(s: Stored, key: string): Profile {
  const l = levelOf(s.totalXp);
  return {
    name: s.name, level: l.level, xp: l.xp, next: l.next, kills: s.kills, deaths: s.deaths,
    wins: s.wins, matches: s.matches, headshots: s.headshots, bestStreak: s.bestStreak,
    clan: tagOf(key), rank: rankOf(key), challenges: challengeView(s, key),
  };
}

export function profileView(key: string): Profile | null {
  const s = db[key];
  return s ? view(s, key) : null;
}

export function who(key: string) {
  const s = db[key];
  return { name: s?.name ?? '?', level: s ? levelOf(s.totalXp).level : 1 };
}

export function loadProfile(key: string, name: string): Profile {
  const s = (db[key] ??= {
    name, totalXp: 0, kills: 0, deaths: 0, wins: 0, matches: 0, headshots: 0, bestStreak: 0, lastSeen: '',
  });
  s.name = name;
  s.lastSeen = new Date().toISOString();
  dirty = true;
  return view(s, key);
}

export type StatKey = 'kills' | 'deaths' | 'wins' | 'matches' | 'headshots';

/** Add XP and/or stats. Returns the updated profile and whether a level was gained. */
export function award(key: string, xp: number, stats: Partial<Record<StatKey, number>> = {}, streak = 0) {
  const s = db[key];
  if (!s) return null;
  const before = levelOf(s.totalXp).level;
  s.totalXp += Math.max(0, Math.round(xp));
  for (const [k, v] of Object.entries(stats) as [StatKey, number][]) s[k] += v;
  s.bestStreak = Math.max(s.bestStreak, streak);
  dirty = true;
  ranksAt = 0; // XP changed: refresh ranks on next read
  const p = view(s, key);
  return { profile: p, levelUp: p.level > before };
}

export function leaderboard(by: 'xp' | 'kills' | 'wins', limit = 20): BoardPlayer[] {
  const score = (s: Stored) => (by === 'xp' ? s.totalXp : s[by]);
  return Object.entries(db)
    .filter(([, s]) => score(s) > 0)
    .sort((a, b) => score(b[1]) - score(a[1]))
    .slice(0, limit)
    .map(([key, s], i) => ({
      rank: i + 1, name: s.name, clan: tagOf(key), level: levelOf(s.totalXp).level, xp: s.totalXp, kills: s.kills, wins: s.wins,
    }));
}
