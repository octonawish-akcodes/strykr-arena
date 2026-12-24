// One game room: its own map, mode, players, bots, pickups, barrels, hardpoint,
// match flow and end-of-match vote. The server runs many rooms side by side.

import type { WebSocket } from 'ws';
import {
  BARREL_DAMAGE, BARREL_HP, BARREL_RADIUS, BARREL_RESPAWN_MS, MATCH_END_MS, MATCH_MS, MAX_HP, MAX_PLAYERS,
  MAX_REWIND_MS, MIN_PLAYERS_WITH_BOTS, OVERCHARGE_MUL, REGEN_DELAY_MS, REGEN_PER_SEC, RESPAWN_MS, SPAWN_PROTECT_MS,
  TICK_MS, TICK_RATE, XP,
} from '../shared/constants.ts';
import { MAP_IDS, PICKUP_RESPAWN_MS, getMap, type MapDef, type Vec3 } from '../shared/map.ts';
import { createState, eyeOf, heightOf, simulate, type Input, type PlayerState, type SimResult } from '../shared/physics.ts';
import { rayAabb, raycastMap, rayPlayer } from '../shared/raycast.ts';
import { WEAPONS, damageAt, shotDirs } from '../shared/weapons.ts';
import { HEROES, HARDPOINT_ROTATE_MS, MODES, MODE_INFO, UAV_MS, UAV_STREAK, ggTier, ggWeapon, type GameMode } from '../shared/modes.ts';
import { TEAM_NAMES, type MatchInfo, type PlayerSummary, type RoomInfo, type ServerMsg, type SnapPlayer, type TimeOfDay } from '../shared/protocol.ts';
import { BOT_NAMES, botThink, makeBot, type Bot } from './bots.ts';
import { navFor } from './nav.ts';
import { award, challengeEvent, type ChallengeEvent, type StatKey } from './profiles.ts';
import { addClanStat } from './clans.ts';
import { ChatLimiter } from './chat.ts';

const MAX_BURST = 8;
const BARREL_ID_WEAPON = 99;
const MATCH_DURATION = Number(process.env.MATCH_MS ?? MATCH_MS);
const TODS: TimeOfDay[] = ['day', 'sunset', 'night'];

interface Hist { t: number; x: number; y: number; z: number; h: number }
interface Stats { shots: number; hits: number; hsKills: number; longest: number; dmg: number }

export interface Player {
  id: number;
  name: string;
  ws: WebSocket | null;
  bot: Bot | null;
  profileKey: string | null;
  profileLevel: number;
  clan: string;
  camo: number;
  hero: number;
  team: number;
  s: PlayerState;
  hp: number;
  kills: number;
  deaths: number;
  streak: number;
  inputs: Input[];
  credits: number;
  lastSeq: number;
  respawnAt: number;
  lastHurt: number;
  protectUntil: number;
  overchargeUntil: number;
  uavUntil: number;
  hpSeconds: number;
  damagers: Map<number, number>;
  history: Hist[];
  stats: Stats;
  chat: ChatLimiter;
}

const newStats = (): Stats => ({ shots: 0, hits: 0, hsKills: 0, longest: 0, dmg: 0 });
let nextPlayerId = 1;

export class Room {
  id: string;
  code: string;
  name: string;
  isPrivate: boolean;
  botsEnabled: boolean;
  players = new Map<number, Player>();
  map: MapDef;
  mode: GameMode;
  tod: TimeOfDay;
  phase: 'play' | 'end' = 'play';
  endsAt = 0;
  winner = '';
  teamScores: [number, number] = [0, 0];
  emptySince = performance.now();
  private matchNo = 0;
  private pickupReadyAt: number[] = [];
  private barrelHp: number[] = [];
  private barrelBackAt: number[] = [];
  private hpIndex = 0;
  private hpNextAt = 0;
  private hpOwner = -1;
  private hpContested = false;
  private hpAcc = 0;
  private voteOpts: { map: string; mode: GameMode }[] = [];
  private votes = new Map<number, number>();
  private lastTick = performance.now();
  private tickCount = 0;

  constructor(opts: { id: string; code: string; name: string; isPrivate: boolean; map: string; mode: GameMode; bots: boolean }) {
    this.id = opts.id;
    this.code = opts.code;
    this.name = opts.name;
    this.isPrivate = opts.isPrivate;
    this.botsEnabled = opts.bots;
    this.map = getMap(opts.map);
    this.mode = opts.mode;
    this.tod = 'sunset';
    this.startMatch(performance.now(), opts.map, opts.mode);
  }

  // ---------------------------------------------------------------- info / helpers

  get humans() { return [...this.players.values()].filter((p) => !p.bot).length; }
  get teams() { return MODE_INFO[this.mode].teams; }
  limit() { return MODE_INFO[this.mode].limit; }

  info(): RoomInfo {
    return { id: this.id, code: this.code, name: this.name, private: this.isPrivate, map: this.map.id, mode: this.mode, players: this.humans, max: MAX_PLAYERS };
  }

  send(p: Player, m: ServerMsg) {
    if (p.ws && p.ws.readyState === p.ws.OPEN) p.ws.send(JSON.stringify(m));
  }
  broadcast(m: ServerMsg) {
    const data = JSON.stringify(m);
    for (const p of this.players.values()) if (p.ws && p.ws.readyState === p.ws.OPEN) p.ws.send(data);
  }
  system(text: string, to?: (p: Player) => boolean) {
    const data = JSON.stringify({ t: 'chat', id: 0, n: '', text, tm: -1, sys: true });
    for (const p of this.players.values()) if ((!to || to(p)) && p.ws && p.ws.readyState === p.ws.OPEN) p.ws.send(data);
  }
  enemies(a: Player, b: Player) { return a !== b && (!this.teams || a.team !== b.team); }

  giveXp(p: Player, amount: number, reason: string, stats: Partial<Record<StatKey, number>> = {}) {
    if (!p.profileKey) return;
    const r = award(p.profileKey, amount, stats, p.streak);
    if (r) p.profileLevel = r.profile.level;
    if (r && amount > 0) this.send(p, { t: 'xp', amount, reason, profile: r.profile, levelUp: r.levelUp });
  }

  challenge(p: Player, ev: ChallengeEvent, amount = 1) {
    if (!p.profileKey) return;
    for (const c of challengeEvent(p.profileKey, ev, amount)) this.send(p, { t: 'challenge', text: c.text, xp: c.xp });
  }

  // ---------------------------------------------------------------- players

  addPlayer(name: string, ws: WebSocket | null, bot: Bot | null, profileKey: string | null = null, clan = '', camo = 0, level = 0, hero = -1): Player {
    const p: Player = {
      id: nextPlayerId++, name, ws, bot, profileKey, profileLevel: level, clan, camo,
      hero: hero >= 0 && hero < HEROES.length ? hero : Math.floor(Math.random() * HEROES.length), team: this.teamForNewPlayer(),
      s: createState(0, 0, 0), hp: MAX_HP, kills: 0, deaths: 0, streak: 0, inputs: [], credits: 0, lastSeq: 0, respawnAt: 0,
      lastHurt: 0, protectUntil: 0, overchargeUntil: 0, uavUntil: 0, hpSeconds: 0, damagers: new Map(), history: [],
      stats: newStats(), chat: new ChatLimiter(),
    };
    this.players.set(p.id, p);
    this.respawn(p, performance.now());
    if (this.phase === 'end') p.s.alive = false;
    return p;
  }

  removePlayer(p: Player) {
    this.players.delete(p.id);
    this.votes.delete(p.id);
    if (!this.humans) this.emptySince = performance.now();
  }

  private teamForNewPlayer(): number {
    if (!this.teams) return -1;
    let a = 0, b = 0;
    for (const p of this.players.values()) { if (p.team === 0) a++; else if (p.team === 1) b++; }
    return a <= b ? 0 : 1;
  }

  private pickSpawn(p: Player): [number, number] {
    let best = this.map.spawns[0];
    let bestScore = -Infinity;
    for (const sp of this.map.spawns) {
      let nearest = 999, mates = 0;
      for (const o of this.players.values()) {
        if (!o.s.alive || o === p) continue;
        const d = Math.hypot(o.s.x - sp[0], o.s.z - sp[1]);
        if (this.enemies(p, o)) nearest = Math.min(nearest, d);
        else if (d < 25) mates++;
      }
      const score = Math.min(nearest, 60) + mates * 6 + Math.random() * 20;
      if (score > bestScore) { bestScore = score; best = sp; }
    }
    return [best[0], best[1]];
  }

  private respawn(p: Player, now: number) {
    const [x, z] = this.pickSpawn(p);
    const yaw = Math.atan2(x, z);
    const weapon = this.mode === 'gungame' ? ggWeapon(p.kills) : p.s.weapon ?? 0;
    p.s = createState(x, 0, z, yaw);
    p.s.weapon = weapon;
    p.hp = MAX_HP;
    p.history = [];
    p.streak = 0;
    p.damagers.clear();
    p.overchargeUntil = 0;
    p.protectUntil = now + SPAWN_PROTECT_MS;
    if (p.bot) {
      p.bot.aimYaw = yaw;
      p.bot.aimPitch = 0;
      p.bot.path = [];
      p.bot.pathIdx = 0;
      p.bot.stuck = 0;
      p.bot.weapon = this.mode === 'gungame' ? weapon : Math.random() < 0.55 ? 0 : Math.floor(Math.random() * WEAPONS.length);
      p.s.weapon = p.bot.weapon;
    }
  }

  // ---------------------------------------------------------------- combat

  private kill(victim: Player, killer: Player | null, head: boolean, weapon: number, now: number) {
    victim.s.alive = false;
    victim.hp = 0;
    victim.deaths++;
    victim.respawnAt = now + RESPAWN_MS;
    victim.inputs = [];
    this.giveXp(victim, 0, '', { deaths: 1 });
    let dist = 0;
    const credited = killer && killer !== victim ? killer : null;
    if (credited) {
      const tierBefore = ggTier(credited.kills);
      credited.kills++;
      credited.streak++;
      if (this.mode === 'tdm' && credited.team >= 0) this.teamScores[credited.team]++;
      dist = Math.round(Math.hypot(credited.s.x - victim.s.x, credited.s.y - victim.s.y, credited.s.z - victim.s.z));
      credited.stats.longest = Math.max(credited.stats.longest, dist);
      if (head) credited.stats.hsKills++;
      this.giveXp(credited, XP.kill + (head ? XP.headshot : 0), head ? 'Headshot kill' : 'Kill', { kills: 1, headshots: head ? 1 : 0 });
      if (credited.clan) addClanStat(credited.clan, 'kills');
      this.challenge(credited, 'kills');
      if (head) this.challenge(credited, 'headshots');
      if (dist >= 40) this.challenge(credited, 'longshot');
      if (weapon === BARREL_ID_WEAPON) this.challenge(credited, 'barrel');
      if (weapon === 2) this.challenge(credited, 'sniper');
      if (weapon === 3) this.challenge(credited, 'shotgun');
      if (weapon === 1) this.challenge(credited, 'smg');
      this.challenge(credited, 'streak', credited.streak);
      if (credited.streak === 5) {
        this.giveXp(credited, XP.streak5, '5 kill streak');
        this.system(`${credited.name} is on a 5 kill streak!`);
      }
      if (credited.streak === UAV_STREAK) {
        credited.uavUntil = now + UAV_MS;
        this.system('UAV online — enemies revealed on your minimap', (p) => p === credited);
        this.system('Enemy UAV overhead!', (p) => this.enemies(credited, p));
      }
      if (this.mode === 'gungame') {
        const tier = ggTier(credited.kills);
        if (tier !== tierBefore && credited.s.alive) {
          credited.s.weapon = ggWeapon(credited.kills);
          credited.s.ammo[credited.s.weapon] = WEAPONS[credited.s.weapon].magSize;
        }
      }
    }
    for (const [id, t] of victim.damagers) {
      const a = this.players.get(id);
      if (a && a !== credited && a !== victim && now - t < 8000) this.giveXp(a, XP.assist, 'Assist');
    }
    victim.damagers.clear();
    victim.streak = 0;
    this.broadcast({
      t: 'kill', killer: credited?.id ?? 0, victim: victim.id,
      kn: credited?.name ?? (killer === victim ? victim.name : 'the void'), vn: victim.name, hs: head, w: weapon, dist,
      ktm: credited?.team ?? -1, vtm: victim.team,
    });
    if (!credited) return;
    const won = this.mode === 'tdm' ? this.teamScores[credited.team] >= this.limit()
      : (this.mode === 'ffa' || this.mode === 'gungame') ? credited.kills >= this.limit() : false;
    if (won) this.endMatch(now);
  }

  private damage(victim: Player, attacker: Player | null, amount: number, head: boolean, weapon: number, at: Vec3, now: number) {
    if (!victim.s.alive || now < victim.protectUntil) return;
    if (attacker && attacker !== victim && !this.enemies(attacker, victim)) return;
    const dmg = Math.round(amount);
    if (dmg <= 0) return;
    victim.hp -= dmg;
    victim.lastHurt = now;
    if (attacker && attacker !== victim) {
      victim.damagers.set(attacker.id, now);
      attacker.stats.dmg += dmg;
    }
    const dead = victim.hp <= 0;
    if (attacker && attacker !== victim) this.send(attacker, { t: 'hit', hs: head, kill: dead, dmg, at: at.map((v) => +v.toFixed(2)) as Vec3 });
    this.send(victim, { t: 'dmg', hp: Math.max(0, victim.hp), fx: attacker?.s.x ?? at[0], fz: attacker?.s.z ?? at[2] });
    if (dead) this.kill(victim, attacker, head, weapon, now);
  }

  private sampleHistory(p: Player, t: number): Hist {
    const h = p.history;
    if (!h.length) return { t, x: p.s.x, y: p.s.y, z: p.s.z, h: heightOf(p.s) };
    if (t <= h[0].t) return h[0];
    for (let i = h.length - 1; i > 0; i--) {
      const a = h[i - 1], b = h[i];
      if (a.t <= t && t <= b.t) {
        const k = (t - a.t) / (b.t - a.t || 1);
        return { t, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, h: k < 0.5 ? a.h : b.h };
      }
    }
    return h[h.length - 1];
  }

  private barrelBox(i: number): [Vec3, Vec3] {
    const [x, y, z] = this.map.barrels[i].pos;
    return [[x - 0.4, y, z - 0.4], [x + 0.4, y + 1.1, z + 0.4]];
  }

  private explode(i: number, by: Player | null, now: number, depth = 0) {
    if (this.barrelHp[i] <= -1000) return;
    this.barrelHp[i] = -1000;
    this.barrelBackAt[i] = now + BARREL_RESPAWN_MS;
    const [bx, by0, bz] = this.map.barrels[i].pos;
    const c: Vec3 = [bx, by0 + 0.6, bz];
    this.broadcast({ t: 'boom', id: i, at: c });
    for (const p of this.players.values()) {
      if (!p.s.alive) continue;
      const tx = p.s.x - c[0], ty = p.s.y + 0.9 - c[1], tz = p.s.z - c[2];
      const d = Math.hypot(tx, ty, tz);
      if (d > BARREL_RADIUS) continue;
      if (raycastMap(this.map.boxes, c, [tx / d, ty / d, tz / d], d) < d - 0.4) continue;
      const k = 1 - d / BARREL_RADIUS;
      const push = 14 * k;
      p.s.vx += (tx / (d || 1)) * push;
      p.s.vz += (tz / (d || 1)) * push;
      p.s.vy = Math.max(p.s.vy, 5 + 6 * k);
      p.s.onGround = false;
      this.damage(p, by, BARREL_DAMAGE * k, false, BARREL_ID_WEAPON, c, now);
    }
    if (depth < 6) {
      this.map.barrels.forEach((b, j) => {
        if (j === i || this.barrelHp[j] <= 0) return;
        if (Math.hypot(b.pos[0] - bx, b.pos[2] - bz) < BARREL_RADIUS * 0.8) setTimeout(() => this.explode(j, by, performance.now(), depth + 1), 120);
      });
    }
  }

  private fire(p: Player, inp: Input, r: SimResult, now: number) {
    const w = WEAPONS[r.weapon];
    p.protectUntil = 0;
    p.stats.shots++;
    const t = p.bot ? now : Math.max(now - MAX_REWIND_MS, Math.min(now, inp.shotT));
    const eye: Vec3 = [p.s.x, p.s.y + eyeOf(p.s), p.s.z];
    const extra = p.bot ? 0.05 * (1.3 - p.bot.skill) : 0;
    const dirs = shotDirs(w, p.s.yaw, p.s.pitch, r.spread + extra, inp.seq);
    const rewound = new Map<Player, Hist>();
    for (const o of this.players.values()) if (o !== p && o.s.alive) rewound.set(o, this.sampleHistory(o, t));
    const mul = now < p.overchargeUntil ? OVERCHARGE_MUL : 1;

    const ends: Vec3[] = [];
    const hits = new Map<Player, { dmg: number; head: boolean; at: Vec3 }>();
    for (const dir of dirs) {
      let bestT = raycastMap(this.map.boxes, eye, dir, w.range);
      let victim: Player | null = null;
      let head = false;
      let barrel = -1;
      for (const [o, pos] of rewound) {
        const hit = rayPlayer(eye, dir, pos.x, pos.y, pos.z, pos.h);
        if (hit && hit.t < bestT) { bestT = hit.t; victim = o; head = hit.head; }
      }
      for (let i = 0; i < this.map.barrels.length; i++) {
        if (this.barrelHp[i] <= 0) continue;
        const [mn, mx] = this.barrelBox(i);
        const bt = rayAabb(eye, dir, mn, mx);
        if (bt >= 0 && bt < bestT) { bestT = bt; barrel = i; victim = null; }
      }
      const end: Vec3 = [eye[0] + dir[0] * bestT, eye[1] + dir[1] * bestT, eye[2] + dir[2] * bestT];
      ends.push(end.map((v) => +v.toFixed(2)) as Vec3);
      if (barrel >= 0) {
        this.barrelHp[barrel] -= damageAt(w, false, bestT);
        if (this.barrelHp[barrel] <= 0) this.explode(barrel, p, now);
        continue;
      }
      if (!victim) continue;
      const h = hits.get(victim) ?? { dmg: 0, head: false, at: end };
      h.dmg += damageAt(w, head, bestT) * mul;
      h.head ||= head;
      hits.set(victim, h);
    }
    this.broadcast({ t: 'shot', id: p.id, w: w.id, o: eye.map((v) => +v.toFixed(2)) as Vec3, e: ends });
    if ([...hits.keys()].some((v) => this.enemies(p, v))) p.stats.hits++;
    for (const [victim, h] of hits) this.damage(victim, p, h.dmg, h.head, w.id, h.at, now);
  }

  private tickPickups(now: number) {
    for (const pk of this.map.pickups) {
      if (now < this.pickupReadyAt[pk.id]) continue;
      for (const p of this.players.values()) {
        if (!p.s.alive || Math.hypot(p.s.x - pk.pos[0], p.s.z - pk.pos[2]) > 1.1 || Math.abs(p.s.y - pk.pos[1]) > 1.2) continue;
        let used = false;
        if (pk.kind === 'health' && p.hp < MAX_HP) { p.hp = Math.min(MAX_HP, p.hp + 50); used = true; }
        if (pk.kind === 'ammo' && p.s.ammo.some((a, i) => a < WEAPONS[i].magSize)) {
          p.s.ammo = WEAPONS.map((w) => w.magSize);
          p.s.reloadTicks = 0;
          used = true;
        }
        if (pk.kind === 'overcharge') { p.overchargeUntil = now + 12_000; used = true; }
        if (pk.kind === 'speed') { p.s.boost = 10 * TICK_RATE; used = true; }
        if (!used) continue;
        this.pickupReadyAt[pk.id] = now + PICKUP_RESPAWN_MS[pk.kind];
        this.broadcast({ t: 'pickup', id: pk.id, by: p.id, kind: pk.kind });
        this.challenge(p, 'pickups');
        if (pk.kind === 'overcharge') this.system(`${p.name} picked up OVERCHARGE`);
        break;
      }
    }
    for (let i = 0; i < this.map.barrels.length; i++) {
      if (this.barrelHp[i] <= 0 && now >= this.barrelBackAt[i]) this.barrelHp[i] = BARREL_HP;
    }
  }

  // ---------------------------------------------------------------- hardpoint

  private tickHardpoint(now: number, elapsed: number) {
    if (this.mode !== 'hardpoint' || !this.map.hardpoints.length) return;
    if (now >= this.hpNextAt) {
      this.hpIndex = (this.hpIndex + 1) % this.map.hardpoints.length;
      this.hpNextAt = now + HARDPOINT_ROTATE_MS;
      this.system(`Hardpoint moved: ${this.map.hardpoints[this.hpIndex].name}`);
    }
    const hp = this.map.hardpoints[this.hpIndex];
    const inside = [0, 0];
    const holders: Player[] = [];
    for (const p of this.players.values()) {
      if (!p.s.alive || p.team < 0) continue;
      if (Math.hypot(p.s.x - hp.x, p.s.z - hp.z) <= hp.r && Math.abs(p.s.y - hp.y) < 2.5) { inside[p.team]++; holders.push(p); }
    }
    this.hpContested = inside[0] > 0 && inside[1] > 0;
    this.hpOwner = this.hpContested ? -1 : inside[0] > 0 ? 0 : inside[1] > 0 ? 1 : -1;
    this.hpAcc += elapsed;
    if (this.hpAcc < 1000) return;
    this.hpAcc -= 1000;
    if (this.hpOwner < 0) return;
    this.teamScores[this.hpOwner]++;
    for (const p of holders) {
      p.hpSeconds++;
      this.challenge(p, 'hardpoint');
      if (p.hpSeconds % 5 === 0) this.giveXp(p, 25, 'Holding hardpoint');
    }
    if (this.teamScores[this.hpOwner] >= this.limit()) this.endMatch(now);
  }

  // ---------------------------------------------------------------- match flow

  private endMatch(now: number) {
    if (this.phase === 'end') return;
    const list = [...this.players.values()].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    this.phase = 'end';
    this.endsAt = now + MATCH_END_MS;
    let winningTeam = -1;
    if (this.teams) {
      winningTeam = this.teamScores[0] === this.teamScores[1] ? -1 : this.teamScores[0] > this.teamScores[1] ? 0 : 1;
      this.winner = winningTeam < 0 ? 'DRAW' : `TEAM ${TEAM_NAMES[winningTeam]}`;
    } else {
      this.winner = list[0]?.name ?? '';
    }
    const winningClans = new Set<string>();
    for (const p of this.players.values()) {
      p.s.alive = false;
      p.inputs = [];
      const won = this.teams ? p.team === winningTeam : p === list[0];
      if (won && p.clan && !p.bot) winningClans.add(p.clan);
      this.giveXp(p, XP.matchComplete + (won ? XP.win : 0), won ? 'Victory' : 'Match complete', { matches: 1, wins: won ? 1 : 0 });
      this.challenge(p, 'matches');
      if (won) this.challenge(p, 'wins');
    }
    for (const tag of winningClans) addClanStat(tag, 'wins');
    // Vote: 3 map/mode options different from what was just played
    const combos = MAP_IDS.flatMap((m) => MODES.map((mode) => ({ map: m, mode })))
      .filter((c) => !(c.map === this.map.id && c.mode === this.mode))
      .sort(() => Math.random() - 0.5);
    const opts: { map: string; mode: GameMode }[] = [];
    for (const c of combos) if (opts.length < 3 && !opts.some((o) => o.map === c.map && o.mode === c.mode)) opts.push(c);
    this.voteOpts = opts;
    this.votes.clear();
    const summary: PlayerSummary[] = list.map((p) => ({
      id: p.id, n: p.name, tm: p.team, k: p.kills, d: p.deaths,
      acc: p.stats.shots ? +(p.stats.hits / p.stats.shots).toFixed(3) : 0,
      hs: p.stats.hsKills, long: p.stats.longest, dmg: p.stats.dmg,
    }));
    this.broadcast({ t: 'summary', mvp: list[0]?.name ?? '', players: summary, mode: this.mode, ts: this.teamScores });
  }

  vote(p: Player, i: number) {
    if (this.phase !== 'end' || !Number.isInteger(i) || i < 0 || i >= this.voteOpts.length) return;
    this.votes.set(p.id, i);
  }

  private tally() {
    const t = this.voteOpts.map(() => 0);
    for (const v of this.votes.values()) t[v]++;
    return t;
  }

  private startMatch(now: number, mapId?: string, mode?: GameMode) {
    if (!mapId || !mode) {
      // Winner of the vote (ties broken randomly); no votes -> random option
      const t = this.tally();
      const max = Math.max(0, ...t);
      const best = this.voteOpts.filter((_, i) => t[i] === max);
      const pick = best[Math.floor(Math.random() * best.length)] ?? { map: this.map.id, mode: this.mode };
      mapId = pick.map;
      mode = pick.mode;
    }
    this.matchNo++;
    this.map = getMap(mapId);
    this.mode = mode;
    this.tod = TODS[(TODS.indexOf(this.tod) + 1) % TODS.length];
    if (this.map.theme?.snow && this.tod === 'night') this.tod = 'day'; // snowfields look best in daylight
    this.phase = 'play';
    this.endsAt = now + MATCH_DURATION;
    this.winner = '';
    this.teamScores = [0, 0];
    this.voteOpts = [];
    this.votes.clear();
    this.pickupReadyAt = this.map.pickups.map(() => 0);
    this.barrelHp = this.map.barrels.map(() => BARREL_HP);
    this.barrelBackAt = this.map.barrels.map(() => 0);
    this.hpIndex = Math.floor(Math.random() * Math.max(1, this.map.hardpoints.length));
    this.hpNextAt = now + HARDPOINT_ROTATE_MS;
    this.hpOwner = -1;
    this.hpAcc = 0;
    navFor(this.map.id); // warm up bot navigation for this map
    // Teams
    const all = [...this.players.values()].sort((a, b) => Number(!!a.bot) - Number(!!b.bot));
    all.forEach((p, i) => { p.team = this.teams ? i % 2 : -1; });
    for (const p of this.players.values()) {
      p.kills = 0; p.deaths = 0; p.stats = newStats(); p.hpSeconds = 0; p.uavUntil = 0;
      this.respawn(p, now);
    }
    if (this.matchNo > 1) this.system(`${MODE_INFO[this.mode].name} on ${this.map.name} · ${this.tod.toUpperCase()}`);
  }

  private syncBots() {
    const humans = this.humans;
    const bots = [...this.players.values()].filter((p) => p.bot);
    const want = !this.botsEnabled || humans === 0 ? 0 : Math.max(0, Math.min(MAX_PLAYERS, MIN_PLAYERS_WITH_BOTS) - humans);
    if (bots.length < want) {
      const used = new Set(bots.map((b) => b.name));
      const name = BOT_NAMES.find((n) => !used.has(`[BOT] ${n}`)) ?? 'Drone';
      this.addPlayer(`[BOT] ${name}`, null, makeBot());
    } else if (bots.length > want) {
      let pick = bots[bots.length - 1];
      if (this.teams) {
        const count = [0, 0];
        for (const p of this.players.values()) if (p.team >= 0) count[p.team]++;
        pick = bots.find((b) => b.team === (count[0] > count[1] ? 0 : 1)) ?? pick;
      }
      this.players.delete(pick.id);
    }
  }

  // ---------------------------------------------------------------- tick

  tick() {
    const now = performance.now();
    const elapsed = now - this.lastTick;
    this.lastTick = now;

    if (this.phase === 'play' && now >= this.endsAt) this.endMatch(now);
    else if (this.phase === 'end' && now >= this.endsAt) this.startMatch(now);
    this.syncBots();

    const hp = this.mode === 'hardpoint' ? this.map.hardpoints[this.hpIndex] : null;
    const ctx = { map: this.map, nav: navFor(this.map.id), teams: this.teams, objective: hp ? [hp.x, hp.y, hp.z] as Vec3 : null };
    const views = [...this.players.values()].map((o) => ({ id: o.id, s: o.s, tm: o.team }));

    for (const p of this.players.values()) {
      if (!p.s.alive && this.phase === 'play' && now >= p.respawnAt) this.respawn(p, now);
      if (p.bot && p.s.alive) p.inputs.push(botThink({ id: p.id, s: p.s, tm: p.team }, p.bot, views, ctx));

      p.credits = Math.min(p.credits + elapsed / TICK_MS, MAX_BURST);
      while (p.inputs.length && p.credits >= 1) {
        const inp = p.inputs.shift()!;
        p.credits -= 1;
        if (this.mode === 'gungame') inp.weapon = ggWeapon(p.kills); // ladder decides your gun
        const r = simulate(p.s, inp, this.map);
        p.lastSeq = inp.seq;
        if (r.fired && this.phase === 'play') this.fire(p, inp, r, now);
      }
      if (p.s.alive && p.s.y < -30) this.kill(p, null, false, 0, now);
      if (p.s.alive && p.hp < MAX_HP && now - p.lastHurt > REGEN_DELAY_MS) {
        p.hp = Math.min(MAX_HP, p.hp + (REGEN_PER_SEC * elapsed) / 1000);
      }
      p.history.push({ t: now, x: p.s.x, y: p.s.y, z: p.s.z, h: heightOf(p.s) });
      if (p.history.length > TICK_RATE) p.history.shift();
    }
    if (this.phase === 'play') {
      this.tickPickups(now);
      this.tickHardpoint(now, elapsed);
    }
    if (++this.tickCount % 2 === 0) this.sendSnapshots(now);
  }

  private sendSnapshots(now: number) {
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    const list: SnapPlayer[] = [];
    for (const p of this.players.values()) {
      list.push({
        id: p.id, n: p.name, x: r3(p.s.x), y: r3(p.s.y), z: r3(p.s.z), yw: r3(p.s.yaw), pt: r3(p.s.pitch),
        c: p.s.crouching, g: p.s.onGround, hp: Math.round(p.hp), a: p.s.alive, k: p.kills, d: p.deaths,
        b: !!p.bot, w: p.s.weapon, sp: now < p.protectUntil, tm: p.team,
        oc: Math.max(0, Math.ceil((p.overchargeUntil - now) / 1000)), bs: Math.ceil(p.s.boost / TICK_RATE),
        lv: p.profileLevel, cl: p.clan, uv: Math.max(0, Math.ceil((p.uavUntil - now) / 1000)), cm: p.camo, hr: p.hero,
      });
    }
    const m: MatchInfo = {
      ph: this.phase, rem: Math.max(0, Math.round(this.endsAt - now)), w: this.winner,
      mode: this.mode, tod: this.tod, ts: this.teamScores, limit: this.limit(), map: this.map.id,
      hp: this.mode === 'hardpoint' ? { i: this.hpIndex, owner: this.hpOwner, contested: this.hpContested, next: Math.max(0, Math.round(this.hpNextAt - now)) } : null,
      vote: this.phase === 'end' ? { opts: this.voteOpts, tally: this.tally() } : null,
    };
    const shared = JSON.stringify(list);
    const mj = JSON.stringify(m);
    const pk = JSON.stringify(this.map.pickups.filter((x) => now < this.pickupReadyAt[x.id]).map((x) => x.id));
    const bx = JSON.stringify(this.map.barrels.filter((_, i) => this.barrelHp[i] <= 0).map((b) => b.id));
    for (const p of this.players.values()) {
      if (!p.ws || p.ws.readyState !== p.ws.OPEN) continue;
      p.ws.send(`{"t":"s","st":${now},"ack":${p.lastSeq},"me":${JSON.stringify(p.s)},"p":${shared},"m":${mj},"pk":${pk},"bx":${bx}}`);
    }
  }
}
