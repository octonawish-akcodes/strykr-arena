// Clans: permanent player-made teams with a tag, invite code, members and stats.
// Identity is the anonymous profile key (hash of the browser token).

import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cleanChat, isBadName } from './chat.ts';
import type { BoardClan, ClanInfo } from '../shared/protocol.ts';

interface Clan {
  tag: string;
  name: string;
  owner: string;
  code: string;
  members: string[];
  kills: number;
  wins: number;
  createdAt: string;
}

export const MAX_MEMBERS = 20;
const DATA_DIR = fileURLToPath(new URL('../data/', import.meta.url));
const PATH = DATA_DIR + 'clans.json';
let db: Record<string, Clan> = {};
try { if (existsSync(PATH)) db = JSON.parse(readFileSync(PATH, 'utf8')); } catch { db = {}; }

const byMember = new Map<string, string>(); // profile key -> tag
for (const c of Object.values(db)) for (const m of c.members) byMember.set(m, c.tag);

let dirty = false;
setInterval(() => {
  if (!dirty) return;
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(PATH, JSON.stringify(db));
  dirty = false;
}, 20_000).unref();

const newCode = () => {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alike characters
  return [...randomBytes(6)].map((b) => A[b % A.length]).join('');
};
const clean = (s: string) => {
  const c = cleanChat(s);
  return c && !c.includes('*') && !c.includes('[link') && !isBadName(c) ? c : null;
};

export const tagOf = (key: string | null) => (key ? byMember.get(key) ?? '' : '');
export const clanByTag = (tag: string) => db[tag] ?? null;

export function createClan(key: string, rawTag: unknown, rawName: unknown): { tag?: string; error?: string } {
  if (byMember.has(key)) return { error: 'Leave your current clan first.' };
  const tag = String(rawTag ?? '').toUpperCase().trim();
  const name = String(rawName ?? '').replace(/\s+/g, ' ').trim();
  if (!/^[A-Z0-9]{2,5}$/.test(tag)) return { error: 'Tag must be 2–5 letters or numbers.' };
  if (!/^[\w ]{3,24}$/.test(name)) return { error: 'Name must be 3–24 letters, numbers or spaces.' };
  if (!clean(tag) || !clean(name)) return { error: 'That tag or name is not allowed.' };
  if (db[tag]) return { error: `[${tag}] is already taken.` };
  db[tag] = { tag, name, owner: key, code: newCode(), members: [key], kills: 0, wins: 0, createdAt: new Date().toISOString() };
  byMember.set(key, tag);
  dirty = true;
  return { tag };
}

export function joinClan(key: string, rawCode: unknown): { tag?: string; error?: string } {
  if (byMember.has(key)) return { error: 'Leave your current clan first.' };
  const code = String(rawCode ?? '').toUpperCase().trim();
  const clan = Object.values(db).find((c) => c.code === code);
  if (!clan) return { error: 'No clan with that invite code.' };
  if (clan.members.length >= MAX_MEMBERS) return { error: 'That clan is full.' };
  clan.members.push(key);
  byMember.set(key, clan.tag);
  dirty = true;
  return { tag: clan.tag };
}

export function leaveClan(key: string): string {
  const tag = byMember.get(key);
  if (!tag) return '';
  const clan = db[tag];
  byMember.delete(key);
  clan.members = clan.members.filter((m) => m !== key);
  if (!clan.members.length) delete db[tag];
  else if (clan.owner === key) clan.owner = clan.members[0]; // hand over ownership
  dirty = true;
  return tag;
}

export function addClanStat(tag: string, stat: 'kills' | 'wins', n = 1) {
  const c = db[tag];
  if (!c) return;
  c[stat] += n;
  dirty = true;
}

const score = (c: Clan) => c.kills + c.wins * 25;

export function clanBoard(limit = 10): BoardClan[] {
  return Object.values(db)
    .sort((a, b) => score(b) - score(a))
    .slice(0, limit)
    .map((c, i) => ({ rank: i + 1, tag: c.tag, name: c.name, members: c.members.length, kills: c.kills, wins: c.wins, score: score(c) }));
}

export function clanInfo(
  tag: string, forKey: string, who: (key: string) => { name: string; level: number }, online: Set<string>,
): ClanInfo | null {
  const c = db[tag];
  if (!c) return null;
  const rank = Object.values(db).sort((a, b) => score(b) - score(a)).findIndex((x) => x.tag === tag) + 1;
  return {
    tag: c.tag, name: c.name, code: c.members.includes(forKey) ? c.code : '', kills: c.kills, wins: c.wins, rank,
    members: c.members
      .map((m) => ({ ...who(m), online: online.has(m), owner: m === c.owner }))
      .sort((a, b) => Number(b.online) - Number(a.online) || b.level - a.level),
  };
}
