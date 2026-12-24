// STRYKR Royale room: lobby → plane → drop → loot → shrinking zone → last squad standing.
// Same authoritative model as the arena (60 Hz sim, lag-compensated hitscan, shared physics),
// plus inventory, armor, healing, knock-down + revive, hero abilities and interest-managed snapshots.

import type { WebSocket } from 'ws';
import { MAX_HP, MAX_REWIND_MS, TICK_MS, TICK_RATE, XP } from '../shared/constants.ts';
import { ROYALE_MAP, getMap, type MapDef, type Vec3 } from '../shared/map.ts';
import { PLANE_ALT, createState, eyeOf, groundBelow, heightOf, simulate, type Input, type SimResult } from '../shared/physics.ts';
import { rayAabb, raycastWorld, rayPlayer, dirFromAngles } from '../shared/raycast.ts';
import { WEAPONS, damageAt, shotDirs } from '../shared/weapons.ts';
import { HEROES } from '../shared/modes.ts';
import { heightAt } from '../shared/terrain.ts';
import {
  ABILITIES, ARMOR_ABSORB, ARMOR_MAX, BANDAGE_CAP, BANDAGE_HEAL, BLEED_PER_SEC, BR_CAPACITY, BR_END_MS, BR_LOBBY_MS,
  CARRY, DASH_SPEED, DOWNED_HP, ITEM_KINDS, REVIVE_HP, REVIVE_RANGE, SCAN_MS, SCAN_RANGE, SMOKE_MS, SMOKE_R, SMOKE_RANGE,
  STIM_HEAL, STIM_RANGE, USE_MS, WALL_HP, WALL_MS, ZONE_PHASES, ZONE_START_R, ammoPack, reserveCap, wallBox,
  type BrFx, type ItemKind, type RoyaleInfo, type RoyaleMe, type SnapItem, type TeamSize, type ZoneInfo,
} from '../shared/royale.ts';
import type { MatchInfo, RoomInfo, ServerMsg, SnapPlayer, TimeOfDay } from '../shared/protocol.ts';
import { BOT_NAMES, makeBot } from './bots.ts';
import { award, challengeEvent, type ChallengeEvent, type StatKey } from './profiles.ts';
import { addClanStat } from './clans.ts';
import { ChatLimiter } from './chat.ts';
import type { Player } from './room.ts';
import { makeBrBot, royaleBotThink, type BrBot } from './royaleBots.ts';

const MAX_BURST = 8;
const ZONE_ID_WEAPON = 98;
const VIEW_RANGE = 450; // players further than this are not sent (interest management)
const ITEM_RANGE = 70;
const ITEM_CELL = 16;
const PLANE_SPEED = 26;
const PLANE_START = 640; // distance from the centre where the flight path begins
const PLANE_EJECT = 430; // auto-eject this far past the centre
const LOBBY_MS = Number(process.env.BR_LOBBY_MS ?? BR_LOBBY_MS);

export interface Item { id: number; k: ItemKind; w: number; n: number; x: number; y: number; z: number }
type UseKind = 'bandage' | 'medkit' | 'plate' | 'revive';

export interface BrState {
  armor: number;
  tier: number;
  bandage: number;
  medkit: number;
  plate: number;
  abilityAt: number;
  use: { k: UseKind; until: number; total: number; target: number } | null;
  stimUntil: number;
  downedBy: number;
  out: boolean; // eliminated, or joined mid-match (spectating)
  placed: number;
  kills: number;
  dmg: number;
  held: { use: boolean; ability: boolean; heal: boolean; plate: boolean };
  bot: BrBot | null;
  spectate: number;
  joinOrder: number;
}
export type BrPlayer = Player & { br: BrState };

interface Zone {
  cx: number; cz: number; cr: number; // current
  sx: number; sz: number; sr: number; // at shrink start
  tx: number; tz: number; tr: number; // target
  i: number; // phase index
  t0: number; // phase start
  shrinking: boolean;
}

const newBr = (order: number): BrState => ({
  armor: 0, tier: 0, bandage: 0, medkit: 0, plate: 0, abilityAt: 0, use: null, stimUntil: 0, downedBy: 0,
  out: false, placed: 0, kills: 0, dmg: 0, held: { use: false, ability: false, heal: false, plate: false },
  bot: null, spectate: 0, joinOrder: order,
});

let nextPlayerId = 500_000; // separate range from arena rooms
let joinCounter = 0;

export class RoyaleRoom {
  readonly kind = 'royale' as const;
  id: string;
  code: string;
  name: string;
  isPrivate: boolean;
  botsEnabled: boolean;
  size: TeamSize;
  players = new Map<number, BrPlayer>();
  map: MapDef = getMap(ROYALE_MAP);
  mode = 'royale' as const;
  tod: TimeOfDay = 'day';
  phase: 'lobby' | 'play' | 'end' = 'lobby';
  emptySince = performance.now();
  readonly teams = true;

  private phaseEndsAt = 0;
  private items = new Map<number, Item>();
  private itemCells = new Map<number, Set<number>>();
  private nextItemId = 1;
  private zone: Zone = { cx: 0, cz: 0, cr: ZONE_START_R, sx: 0, sz: 0, sr: ZONE_START_R, tx: 0, tz: 0, tr: ZONE_START_R, i: 0, t0: 0, shrinking: false };
  private plane = { x0: 0, z0: 0, dx: 1, dz: 0, t0: 0 };
  private fx: (BrFx & { until: number; hp: number })[] = [];
  private nextFx = 1;
  private zoneAcc = 0;
  private lastTick = performance.now();
  private tickCount = 0;
  private teamCount = 0;
  private placedTeams = new Set<number>();
  private winnerTeam = -1;

  constructor(opts: { id: string; code: string; name: string; isPrivate: boolean; size: TeamSize; bots: boolean }) {
    this.id = opts.id;
    this.code = opts.code;
    this.name = opts.name;
    this.isPrivate = opts.isPrivate;
    this.size = opts.size;
    this.botsEnabled = opts.bots;
  }

  // ---------------------------------------------------------------- info / helpers

  get humans() { let n = 0; for (const p of this.players.values()) if (!p.bot) n++; return n; }
  get accepting() { return this.phase === 'lobby' && this.humans < BR_CAPACITY; }

  info(): RoomInfo {
    return { id: this.id, code: this.code, name: this.name, private: this.isPrivate, map: this.map.id, mode: 'royale', players: this.humans, max: BR_CAPACITY, size: this.size };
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
  notice(text: string, color?: string, to?: (p: BrPlayer) => boolean) {
    const data = JSON.stringify({ t: 'notice', text, color });
    for (const p of this.players.values()) if ((!to || to(p)) && p.ws && p.ws.readyState === p.ws.OPEN) p.ws.send(data);
  }
  vote() { /* no map vote in royale */ }

  private giveXp(p: Player, amount: number, reason: string, stats: Partial<Record<StatKey, number>> = {}) {
    if (!p.profileKey) return;
    const r = award(p.profileKey, amount, stats, p.streak);
    if (r) p.profileLevel = r.profile.level;
    if (r && amount > 0) this.send(p, { t: 'xp', amount, reason, profile: r.profile, levelUp: r.levelUp });
  }
  private challenge(p: Player, ev: ChallengeEvent, amount = 1) {
    if (!p.profileKey) return;
    for (const c of challengeEvent(p.profileKey, ev, amount)) this.send(p, { t: 'challenge', text: c.text, xp: c.xp });
  }

  private ground(x: number, z: number) { return Math.max(groundBelow(this.map, x, z), 0); }
  private enemies(a: BrPlayer, b: BrPlayer) { return a !== b && a.team !== b.team; }
  private inPlay(p: BrPlayer) { return p.s.alive && !p.br.out; }
  private mates(p: BrPlayer) { return [...this.players.values()].filter((o) => o !== p && o.team === p.team); }

  // ---------------------------------------------------------------- players

  addPlayer(name: string, ws: WebSocket | null, _bot: unknown, profileKey: string | null = null, clan = '', camo = 0, level = 0, hero = -1): BrPlayer {
    const p: BrPlayer = {
      id: nextPlayerId++, name, ws, bot: null, profileKey, profileLevel: level, clan, camo,
      hero: hero >= 0 && hero < HEROES.length ? hero : Math.floor(Math.random() * HEROES.length), team: -1,
      s: createState(0, 0, 0), hp: MAX_HP, kills: 0, deaths: 0, streak: 0, inputs: [], credits: 0, lastSeq: 0, respawnAt: 0,
      lastHurt: 0, protectUntil: 0, overchargeUntil: 0, uavUntil: 0, hpSeconds: 0, damagers: new Map(), history: [],
      stats: { shots: 0, hits: 0, hsKills: 0, longest: 0, dmg: 0 }, chat: new ChatLimiter(),
      br: newBr(++joinCounter),
    };
    this.players.set(p.id, p);
    if (this.phase === 'lobby') {
      this.spawnLobby(p);
      if (!ws) { /* bot */ } else if (!this.phaseEndsAt) this.phaseEndsAt = performance.now() + LOBBY_MS;
    } else {
      // Joined mid-match: spectate until the next one
      p.br.out = true;
      p.s.alive = false;
      p.team = -1;
      this.send(p, { t: 'notice', text: 'Match in progress — spectating until the next drop', color: '#29e3ff' });
    }
    return p;
  }

  removePlayer(p: Player) {
    const bp = this.players.get(p.id);
    this.players.delete(p.id);
    if (!this.humans) this.emptySince = performance.now();
    if (bp && this.phase === 'play' && !bp.br.out) {
      this.dropLoot(bp);
      this.checkTeam(bp.team, performance.now());
    }
  }

  private spawnLobby(p: BrPlayer) {
    const sp = this.map.spawns[Math.floor(Math.random() * this.map.spawns.length)];
    const x = sp[0] + (Math.random() - 0.5) * 6, z = sp[1] + (Math.random() - 0.5) * 6;
    p.s = createState(x, this.ground(x, z) + 0.2, z, Math.random() * Math.PI * 2);
    // Warm-up kit: AR + SMG with plenty of ammo (no damage in the lobby)
    p.s.slots = [0, 1];
    p.s.slot = 0;
    p.s.weapon = 0;
    p.s.reserve = WEAPONS.map((w) => w.magSize * 10);
    p.hp = MAX_HP;
    p.br = { ...newBr(p.br.joinOrder), bot: p.br.bot };
    p.team = -1;
    p.history = [];
  }

  // ---------------------------------------------------------------- match flow

  private startMatch(now: number) {
    // Fill with bots, then group into squads (humans first, in join order, so friends who
    // join a private room together end up in the same squad).
    if (this.botsEnabled) {
      const used = new Set([...this.players.values()].map((p) => p.name));
      let n = 0;
      while (this.players.size < BR_CAPACITY) {
        const base = BOT_NAMES[n % BOT_NAMES.length];
        let name = `[BOT] ${base}${n >= BOT_NAMES.length ? Math.floor(n / BOT_NAMES.length) + 1 : ''}`;
        n++;
        if (used.has(name)) continue;
        used.add(name);
        const b = this.addPlayer(name, null, null);
        b.bot = makeBot();
        b.br.bot = makeBrBot();
      }
    }
    const order = [...this.players.values()].sort((a, b) => Number(!!a.bot) - Number(!!b.bot) || a.br.joinOrder - b.br.joinOrder);
    order.forEach((p, i) => { p.team = Math.floor(i / this.size); });
    this.teamCount = Math.ceil(order.length / this.size);
    this.placedTeams.clear();
    this.winnerTeam = -1;

    // Flight path: a random line crossing near the middle of the island
    const a = Math.random() * Math.PI * 2;
    const dx = Math.cos(a), dz = Math.sin(a);
    const off = (Math.random() - 0.5) * 300;
    this.plane = { x0: -dx * PLANE_START - dz * off, z0: -dz * PLANE_START + dx * off, dx, dz, t0: now };

    for (const p of order) {
      p.s = createState(this.plane.x0, PLANE_ALT, this.plane.z0, Math.atan2(-dx, -dz));
      p.s.drop = 1;
      p.s.vx = dx * PLANE_SPEED;
      p.s.vz = dz * PLANE_SPEED;
      p.s.slots = [-1, -1];
      p.s.slot = 0;
      p.s.ammo = WEAPONS.map(() => 0);
      p.s.reserve = WEAPONS.map(() => 0);
      p.hp = MAX_HP;
      p.kills = 0; p.deaths = 0; p.streak = 0;
      p.stats = { shots: 0, hits: 0, hsKills: 0, longest: 0, dmg: 0 };
      p.history = [];
      p.inputs = [];
      p.damagers.clear();
      const bot = p.br.bot;
      p.br = newBr(p.br.joinOrder);
      p.br.bot = bot;
      if (bot) Object.assign(bot, makeBrBot());
    }

    this.spawnLoot();
    this.fx = [];
    this.zone = { cx: 0, cz: 0, cr: ZONE_START_R, sx: 0, sz: 0, sr: ZONE_START_R, tx: 0, tz: 0, tr: ZONE_START_R, i: 0, t0: now, shrinking: false };
    this.pickNextCircle();
    this.tod = (['day', 'sunset', 'day'] as TimeOfDay[])[Math.floor(Math.random() * 3)];
    this.phase = 'play';
    this.phaseEndsAt = 0;
    this.notice(`DROP IN! Press SPACE to jump · ${this.size === 1 ? 'SOLO' : this.size === 2 ? 'DUO' : 'SQUAD'} · ${order.length} players`, '#ffd400');
  }

  private endMatch(now: number) {
    this.phase = 'end';
    this.phaseEndsAt = now + BR_END_MS;
    const winners = [...this.players.values()].filter((p) => p.team === this.winnerTeam);
    const names = winners.map((p) => p.name).join(', ');
    this.system(this.winnerTeam >= 0 ? `🏆 WINNER WINNER: ${names}` : 'Match over — no survivors');
    for (const p of winners) this.place(p, 1, true);
    for (const p of this.players.values()) { p.inputs = []; }
  }

  private resetToLobby(now: number) {
    for (const p of [...this.players.values()]) if (p.bot) this.players.delete(p.id);
    this.items.clear();
    this.itemCells.clear();
    this.fx = [];
    this.phase = 'lobby';
    this.phaseEndsAt = this.humans ? now + LOBBY_MS : 0;
    for (const p of this.players.values()) this.spawnLobby(p);
  }

  /** Placement for one player (sent once). */
  private place(p: BrPlayer, place: number, win: boolean) {
    if (p.br.placed) return;
    p.br.placed = place;
    const squad = [...this.players.values()].filter((o) => o.team === p.team).map((o) => ({ n: o.name, k: o.br.kills, dmg: Math.round(o.br.dmg) }));
    this.send(p, { t: 'placed', place, of: this.teamCount, kills: p.br.kills, win, squad });
    const xp = XP.matchComplete + (win ? XP.win : place <= 3 ? 200 : place <= 10 ? 80 : 0);
    this.giveXp(p, xp, win ? 'Winner winner!' : `Placed #${place}`, { matches: 1, wins: win ? 1 : 0 });
    this.challenge(p, 'matches');
    if (win) { this.challenge(p, 'wins'); if (p.clan && !p.bot) addClanStat(p.clan, 'wins'); }
  }

  private teamsAlive(): Set<number> {
    const s = new Set<number>();
    for (const p of this.players.values()) if (this.inPlay(p) && p.team >= 0) s.add(p.team);
    return s;
  }

  /** A squad member went out: if the whole squad is out, it gets its placement. */
  private checkTeam(team: number, now: number) {
    if (team < 0 || this.placedTeams.has(team)) return;
    const members = [...this.players.values()].filter((p) => p.team === team);
    if (members.some((p) => this.inPlay(p))) {
      // Everyone left standing is knocked: the squad is wiped
      const standing = members.filter((p) => this.inPlay(p) && !p.s.downed);
      if (standing.length === 0) {
        for (const p of members) if (this.inPlay(p)) this.die(p, this.players.get(p.br.downedBy) ?? null, false, ZONE_ID_WEAPON, now, true);
      }
      return;
    }
    this.placedTeams.add(team);
    const place = this.teamsAlive().size + 1;
    for (const p of members) this.place(p, place, false);
    this.checkEnd(now);
  }

  private checkEnd(now: number) {
    if (this.phase !== 'play') return;
    const alive = this.teamsAlive();
    if (alive.size <= 1) {
      this.winnerTeam = alive.size ? [...alive][0] : -1;
      this.endMatch(now);
    }
  }

  // ---------------------------------------------------------------- loot

  private cellOf(x: number, z: number) { return (Math.floor(x / ITEM_CELL) + 512) * 2048 + (Math.floor(z / ITEM_CELL) + 512); }

  private addItem(k: ItemKind, w: number, n: number, x: number, y: number, z: number): Item {
    const it: Item = { id: this.nextItemId++, k, w, n, x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2) };
    this.items.set(it.id, it);
    const c = this.cellOf(x, z);
    let set = this.itemCells.get(c);
    if (!set) { set = new Set(); this.itemCells.set(c, set); }
    set.add(it.id);
    return it;
  }
  private removeItem(it: Item) {
    this.items.delete(it.id);
    this.itemCells.get(this.cellOf(it.x, it.z))?.delete(it.id);
  }
  private itemsNear(x: number, z: number, r: number): Item[] {
    const out: Item[] = [];
    const c0 = Math.floor((x - r) / ITEM_CELL), c1 = Math.floor((x + r) / ITEM_CELL);
    const d0 = Math.floor((z - r) / ITEM_CELL), d1 = Math.floor((z + r) / ITEM_CELL);
    for (let i = c0; i <= c1; i++) for (let j = d0; j <= d1; j++) {
      const set = this.itemCells.get((i + 512) * 2048 + (j + 512));
      if (!set) continue;
      for (const id of set) {
        const it = this.items.get(id);
        if (it && Math.hypot(it.x - x, it.z - z) <= r) out.push(it);
      }
    }
    return out;
  }

  private spawnLoot() {
    this.items.clear();
    this.itemCells.clear();
    const wpick = (t: number) => {
      const r = Math.random();
      const sniper = 0.08 + t * 0.05;
      return r < sniper ? 2 : r < sniper + 0.32 ? 0 : r < sniper + 0.32 + 0.33 ? 1 : 3;
    };
    const tierPick = (t: number) => {
      const r = Math.random();
      if (t === 0) return r < 0.7 ? 1 : 2;
      if (t === 1) return r < 0.45 ? 1 : r < 0.9 ? 2 : 3;
      return r < 0.2 ? 1 : r < 0.7 ? 2 : 3;
    };
    for (const spot of this.map.loot ?? []) {
      const rolls = spot.tier === 2 ? 2 : 1;
      for (let k = 0; k < rolls; k++) {
        if (Math.random() < 0.18 - spot.tier * 0.05) continue;
        const x = spot.x + (Math.random() - 0.5) * 1.4, z = spot.z + (Math.random() - 0.5) * 1.4, y = spot.y;
        const r = Math.random();
        const t = spot.tier;
        if (r < 0.4) {
          const w = wpick(t);
          this.addItem('weapon', w, WEAPONS[w].magSize, x, y, z);
          this.addItem('ammo', w, ammoPack(w), x + 0.6, y, z + 0.3);
        } else if (r < 0.6) {
          const w = wpick(t);
          this.addItem('ammo', w, ammoPack(w), x, y, z);
        } else if (r < 0.72 + t * 0.03) {
          const tier = tierPick(t);
          this.addItem('armor', tier, ARMOR_MAX[tier], x, y, z);
        } else if (r < 0.83) {
          this.addItem('bandage', 0, 3, x, y, z);
        } else if (r < 0.9 + t * 0.02) {
          this.addItem('medkit', 0, 1, x, y, z);
        } else {
          this.addItem('plate', 0, 2, x, y, z);
        }
      }
    }
  }

  /** Everything a player carried spills onto the ground where they fell. */
  private dropLoot(p: BrPlayer) {
    const s = p.s, b = p.br;
    const y = s.drop ? this.ground(s.x, s.z) : s.y;
    let i = 0;
    const spot = (): [number, number] => {
      const a = i++ * 2.4;
      const r = 0.6 + i * 0.15;
      return [s.x + Math.cos(a) * r, s.z + Math.sin(a) * r];
    };
    for (const w of s.slots) if (w >= 0) { const [x, z] = spot(); this.addItem('weapon', w, s.ammo[w] ?? 0, x, y, z); }
    s.reserve.forEach((n, w) => { if (n > 0) { const [x, z] = spot(); this.addItem('ammo', w, n, x, y, z); } });
    if (b.tier > 0 && b.armor > 0) { const [x, z] = spot(); this.addItem('armor', b.tier, b.armor, x, y, z); }
    if (b.bandage) { const [x, z] = spot(); this.addItem('bandage', 0, b.bandage, x, y, z); }
    if (b.medkit) { const [x, z] = spot(); this.addItem('medkit', 0, b.medkit, x, y, z); }
    if (b.plate) { const [x, z] = spot(); this.addItem('plate', 0, b.plate, x, y, z); }
    s.slots = [-1, -1];
    s.reserve = WEAPONS.map(() => 0);
    b.armor = 0; b.tier = 0; b.bandage = 0; b.medkit = 0; b.plate = 0;
  }

  /** Walk-over pickup (ammo, meds, better armor, weapons into an empty slot). */
  private autoPickup(p: BrPlayer) {
    const s = p.s, b = p.br;
    for (const it of this.itemsNear(s.x, s.z, 1.7)) {
      if (Math.abs(it.y - s.y) > 1.7) continue;
      switch (it.k) {
        case 'ammo': {
          const room = reserveCap(it.w) - (s.reserve[it.w] ?? 0);
          if (room <= 0) break;
          const take = Math.min(room, it.n);
          s.reserve[it.w] += take;
          it.n -= take;
          if (it.n <= 0) this.removeItem(it);
          break;
        }
        case 'bandage': case 'medkit': case 'plate': {
          const room = CARRY[it.k] - b[it.k];
          if (room <= 0) break;
          const take = Math.min(room, it.n);
          b[it.k] += take;
          it.n -= take;
          if (it.n <= 0) this.removeItem(it);
          break;
        }
        case 'armor': {
          if (it.w > b.tier || (it.w === b.tier && it.n > b.armor + 5)) {
            const old = { t: b.tier, a: b.armor };
            b.tier = it.w; b.armor = it.n;
            this.removeItem(it);
            if (old.t > 0 && old.a > 0) this.addItem('armor', old.t, old.a, s.x + 0.6, it.y, s.z);
            this.send(p, { t: 'notice', text: `ARMOR T${b.tier} EQUIPPED`, color: '#3ea2ff' });
          }
          break;
        }
        case 'weapon': {
          if (s.slots.includes(it.w)) {
            // Already carrying it: take its loaded rounds as reserve
            if (it.n > 0) {
              const take = Math.min(reserveCap(it.w) - s.reserve[it.w], it.n);
              if (take > 0) { s.reserve[it.w] += take; it.n -= take; }
            }
            break;
          }
          const empty = s.slots.indexOf(-1);
          if (empty < 0) break;
          s.slots[empty] = it.w;
          s.ammo[it.w] = Math.min(WEAPONS[it.w].magSize, it.n);
          this.removeItem(it);
          break;
        }
      }
    }
  }

  /** F: pick up / swap the weapon you're looking at. */
  private manualPickup(p: BrPlayer) {
    const s = p.s;
    const dir = dirFromAngles(s.yaw, s.pitch);
    let best: Item | null = null, bestScore = Infinity;
    for (const it of this.itemsNear(s.x, s.z, 2.6)) {
      if (it.k !== 'weapon' || Math.abs(it.y - s.y) > 1.8) continue;
      const dx = it.x - s.x, dz = it.z - s.z, d = Math.hypot(dx, dz) || 0.01;
      const facing = (dx * dir[0] + dz * dir[2]) / d;
      const score = d - facing * 1.5;
      if (score < bestScore) { bestScore = score; best = it; }
    }
    if (!best) return false;
    const it = best;
    const empty = s.slots.indexOf(-1);
    const slot = empty >= 0 ? empty : s.slot;
    const old = s.slots[slot];
    if (old === it.w) return false;
    this.removeItem(it);
    if (old >= 0) this.addItem('weapon', old, s.ammo[old] ?? 0, it.x, it.y, it.z);
    s.slots[slot] = it.w;
    s.ammo[it.w] = Math.min(WEAPONS[it.w].magSize, it.n);
    s.reloadTicks = 0;
    return true;
  }

  // ---------------------------------------------------------------- zone

  private pickNextCircle() {
    const z = this.zone;
    const ph = ZONE_PHASES[z.i];
    if (!ph) return;
    const T = this.map.terrain!;
    const nr = ph.r;
    let bx = z.cx, bz = z.cz;
    for (let k = 0; k < 30; k++) {
      const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * Math.max(0, z.cr - nr) * (z.i === 0 ? 0.45 : 1);
      const x = z.cx + Math.cos(a) * d, zz = z.cz + Math.sin(a) * d;
      const land = heightAt(T, x, zz) > 1.5 && Math.hypot(x, zz) < T.islandR * 0.82;
      bx = x; bz = zz;
      if (land) break;
    }
    z.tx = bx; z.tz = bz; z.tr = nr;
  }

  private tickZone(now: number, elapsed: number) {
    const z = this.zone;
    const ph = ZONE_PHASES[z.i];
    if (ph) {
      const t = (now - z.t0) / 1000;
      if (!z.shrinking && t >= ph.wait) {
        z.shrinking = true;
        z.sx = z.cx; z.sz = z.cz; z.sr = z.cr;
        this.notice('⚡ THE STORM IS CLOSING IN', '#8f7bff');
      }
      if (z.shrinking) {
        const k = Math.min(1, (t - ph.wait) / ph.shrink);
        z.cx = z.sx + (z.tx - z.sx) * k;
        z.cz = z.sz + (z.tz - z.sz) * k;
        z.cr = z.sr + (z.tr - z.sr) * k;
        if (k >= 1) {
          z.i++;
          z.t0 = now;
          z.shrinking = false;
          this.pickNextCircle();
          if (ZONE_PHASES[z.i]) this.notice(`NEW SAFE ZONE MARKED · storm moves in ${ZONE_PHASES[z.i].wait}s`, '#ffffff');
        }
      }
    }
    // Storm damage, once per second
    this.zoneAcc += elapsed;
    if (this.zoneAcc < 1000) return;
    this.zoneAcc -= 1000;
    const dps = ZONE_PHASES[Math.min(z.i, ZONE_PHASES.length - 1)].dps;
    for (const p of this.players.values()) {
      if (!this.inPlay(p) || p.s.drop === 1) continue;
      if (Math.hypot(p.s.x - z.cx, p.s.z - z.cz) <= z.cr) continue;
      this.damage(p, null, dps * (p.s.downed ? 2 : 1), false, ZONE_ID_WEAPON, [p.s.x, p.s.y + 1, p.s.z], now, true);
    }
  }

  private zoneInfo(now: number): ZoneInfo {
    const z = this.zone;
    const ph = ZONE_PHASES[z.i];
    const next = ph ? (z.shrinking ? z.t0 + (ph.wait + ph.shrink) * 1000 : z.t0 + ph.wait * 1000) - now : 0;
    const r1 = (v: number) => Math.round(v * 10) / 10;
    return {
      x: r1(z.cx), z: r1(z.cz), r: r1(z.cr), nx: r1(z.tx), nz: r1(z.tz), nr: r1(z.tr), ph: z.i, shrinking: z.shrinking,
      next: Math.max(0, Math.round(next)), dps: ZONE_PHASES[Math.min(z.i, ZONE_PHASES.length - 1)].dps,
    };
  }

  // ---------------------------------------------------------------- combat

  private damage(victim: BrPlayer, attacker: BrPlayer | null, amount: number, head: boolean, weapon: number, at: Vec3, now: number, storm = false) {
    if (this.phase !== 'play' || !this.inPlay(victim) || victim.s.drop === 1) return;
    if (attacker && attacker !== victim && !this.enemies(attacker, victim)) return;
    let dmg = amount;
    if (dmg <= 0) return;
    const b = victim.br;
    if (!victim.s.downed && !storm && b.armor > 0) {
      const absorbed = Math.min(b.armor, dmg * ARMOR_ABSORB);
      b.armor -= absorbed;
      dmg -= absorbed;
      if (b.armor <= 0.5) { b.armor = 0; this.send(victim, { t: 'notice', text: 'ARMOR BROKEN', color: '#ff4d5e' }); }
    }
    victim.hp -= dmg;
    victim.lastHurt = now;
    if (b.use && b.use.k !== 'revive') b.use = null; // getting shot interrupts healing
    if (attacker && attacker !== victim) {
      victim.damagers.set(attacker.id, now);
      attacker.br.dmg += amount;
      attacker.stats.dmg += amount;
    }
    let knocked = false, died = false;
    if (victim.hp <= 0) {
      if (!victim.s.downed && this.canKnock(victim)) knocked = true; else died = true;
    }
    if (attacker && attacker !== victim) {
      this.send(attacker, { t: 'hit', hs: head, kill: knocked || died, dmg: Math.round(amount), at: at.map((v) => +v.toFixed(2)) as Vec3 });
    }
    this.send(victim, { t: 'dmg', hp: Math.max(0, Math.round(victim.hp)), fx: attacker?.s.x ?? at[0], fz: attacker?.s.z ?? at[2] });
    if (knocked) this.knock(victim, attacker, weapon, now);
    else if (died) this.die(victim, attacker ?? this.players.get(b.downedBy) ?? null, head, weapon, now);
  }

  private canKnock(p: BrPlayer) {
    return this.size > 1 && this.mates(p).some((o) => this.inPlay(o) && !o.s.downed);
  }

  private knock(victim: BrPlayer, by: BrPlayer | null, weapon: number, now: number) {
    victim.s.downed = true;
    victim.hp = DOWNED_HP;
    victim.br.use = null;
    victim.br.downedBy = by?.id ?? 0;
    victim.s.reloadTicks = 0;
    this.broadcast({ t: 'knock', by: by?.name ?? 'the storm', victim: victim.name, vid: victim.id, vtm: victim.team, ktm: by?.team ?? -1, w: weapon });
    this.checkTeam(victim.team, now);
  }

  private die(victim: BrPlayer, killer: BrPlayer | null, head: boolean, weapon: number, now: number, squadWipe = false) {
    if (!this.inPlay(victim)) return;
    this.dropLoot(victim);
    victim.s.alive = false;
    victim.s.downed = false;
    victim.hp = 0;
    victim.deaths++;
    victim.br.out = true;
    victim.br.use = null;
    victim.inputs = [];
    this.giveXp(victim, 0, '', { deaths: 1 });
    const credited = killer && killer !== victim && killer.team !== victim.team ? killer : null;
    let dist = 0;
    if (credited) {
      credited.kills++;
      credited.br.kills++;
      credited.streak++;
      dist = Math.round(Math.hypot(credited.s.x - victim.s.x, credited.s.y - victim.s.y, credited.s.z - victim.s.z));
      credited.stats.longest = Math.max(credited.stats.longest, dist);
      if (head) credited.stats.hsKills++;
      this.giveXp(credited, XP.kill + (head ? XP.headshot : 0), head ? 'Headshot kill' : squadWipe ? 'Squad wiped' : 'Elimination', { kills: 1, headshots: head ? 1 : 0 });
      if (credited.clan) addClanStat(credited.clan, 'kills');
      this.challenge(credited, 'kills');
      if (head) this.challenge(credited, 'headshots');
      if (dist >= 40) this.challenge(credited, 'longshot');
      if (weapon === 2) this.challenge(credited, 'sniper');
      if (weapon === 3) this.challenge(credited, 'shotgun');
      if (weapon === 1) this.challenge(credited, 'smg');
    }
    for (const [id, t] of victim.damagers) {
      const a = this.players.get(id);
      if (a && a !== credited && a !== victim && now - t < 10_000) this.giveXp(a, XP.assist, 'Assist');
    }
    victim.damagers.clear();
    this.broadcast({
      t: 'kill', killer: credited?.id ?? 0, victim: victim.id,
      kn: credited?.name ?? (weapon === ZONE_ID_WEAPON ? 'the storm' : victim.name), vn: victim.name, hs: head, w: weapon, dist,
      ktm: credited?.team ?? -1, vtm: victim.team,
    });
    this.checkTeam(victim.team, now);
  }

  private sampleHistory(p: BrPlayer, t: number) {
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

  private fire(p: BrPlayer, inp: Input, r: SimResult, now: number) {
    const w = WEAPONS[r.weapon];
    p.stats.shots++;
    if (p.br.use) p.br.use = null;
    const t = p.bot ? now : Math.max(now - MAX_REWIND_MS, Math.min(now, inp.shotT));
    const eye: Vec3 = [p.s.x, p.s.y + eyeOf(p.s), p.s.z];
    const extra = p.br.bot ? 0.05 * (1.3 - p.br.bot.skill) : 0;
    const dirs = shotDirs(w, p.s.yaw, p.s.pitch, r.spread + extra, inp.seq);
    const rewound = new Map<BrPlayer, { x: number; y: number; z: number; h: number }>();
    for (const o of this.players.values()) {
      if (o === p || !this.inPlay(o) || o.s.drop === 1) continue;
      if (Math.abs(o.s.x - p.s.x) > w.range + 5 || Math.abs(o.s.z - p.s.z) > w.range + 5) continue;
      rewound.set(o, this.sampleHistory(o, t));
    }
    const walls = this.fx.filter((f) => f.k === 'wall');
    const ends: Vec3[] = [];
    const hits = new Map<BrPlayer, { dmg: number; head: boolean; at: Vec3 }>();
    for (const dir of dirs) {
      let bestT = raycastWorld(this.map, eye, dir, w.range);
      let victim: BrPlayer | null = null, head = false, wall: (typeof walls)[number] | null = null;
      for (const [o, pos] of rewound) {
        const hit = rayPlayer(eye, dir, pos.x, pos.y, pos.z, pos.h);
        if (hit && hit.t < bestT) { bestT = hit.t; victim = o; head = hit.head; }
      }
      for (const f of walls) {
        const bx = wallBox(f);
        const wt = rayAabb(eye, dir, bx.min, bx.max);
        if (wt >= 0 && wt < bestT) { bestT = wt; wall = f; victim = null; }
      }
      const end: Vec3 = [eye[0] + dir[0] * bestT, eye[1] + dir[1] * bestT, eye[2] + dir[2] * bestT];
      ends.push(end.map((v) => +v.toFixed(2)) as Vec3);
      if (wall) { wall.hp -= damageAt(w, false, bestT); continue; }
      if (!victim) continue;
      const h = hits.get(victim) ?? { dmg: 0, head: false, at: end };
      h.dmg += damageAt(w, head, bestT);
      h.head ||= head;
      hits.set(victim, h);
    }
    this.fx = this.fx.filter((f) => f.k !== 'wall' || f.hp > 0);
    const shot = JSON.stringify({ t: 'shot', id: p.id, w: w.id, o: eye.map((v) => +v.toFixed(2)), e: ends });
    for (const o of this.players.values()) {
      if (!o.ws || o.ws.readyState !== o.ws.OPEN || o === p) continue;
      if (Math.hypot(o.s.x - eye[0], o.s.z - eye[2]) > VIEW_RANGE && !o.br.out) continue;
      o.ws.send(shot);
    }
    if ([...hits.keys()].some((v) => this.enemies(p, v))) p.stats.hits++;
    for (const [victim, h] of hits) this.damage(victim, p, h.dmg, h.head, w.id, h.at, now);
  }

  // ---------------------------------------------------------------- actions: heal, plates, revive, abilities

  private actions(p: BrPlayer, inp: Input, now: number) {
    const s = p.s, b = p.br, held = b.held;
    const edge = (k: 'use' | 'ability' | 'heal' | 'plate') => { const v = !!inp[k]; const e = v && !held[k]; held[k] = v; return e; };
    const useEdge = edge('use'), abilEdge = edge('ability'), healEdge = edge('heal'), plateEdge = edge('plate');
    if (s.drop !== 0) return;

    // Revive (hold F next to a knocked squadmate)
    if (inp.use && !s.downed) {
      if (!b.use || b.use.k !== 'revive') {
        const target = this.mates(p).find((o) => this.inPlay(o) && o.s.downed && Math.hypot(o.s.x - s.x, o.s.z - s.z) < REVIVE_RANGE && Math.abs(o.s.y - s.y) < 1.5);
        if (target) b.use = { k: 'revive', until: now + USE_MS.revive, total: USE_MS.revive, target: target.id };
        else if (useEdge) this.manualPickup(p);
      }
    } else if (b.use?.k === 'revive') b.use = null;

    if (s.downed) { b.use = null; return; }

    if (healEdge && !b.use) {
      if (p.hp < BANDAGE_CAP && b.bandage > 0) b.use = { k: 'bandage', until: now + USE_MS.bandage, total: USE_MS.bandage, target: 0 };
      else if (p.hp < MAX_HP && b.medkit > 0) b.use = { k: 'medkit', until: now + USE_MS.medkit, total: USE_MS.medkit, target: 0 };
      else this.send(p, { t: 'notice', text: p.hp >= MAX_HP ? 'HEALTH FULL' : 'NO HEALING ITEMS', color: '#ff4d5e' });
    }
    if (plateEdge && !b.use) {
      if (b.tier === 0) this.send(p, { t: 'notice', text: 'NO ARMOR TO REPAIR', color: '#ff4d5e' });
      else if (b.armor >= ARMOR_MAX[b.tier]) this.send(p, { t: 'notice', text: 'ARMOR FULL', color: '#3ea2ff' });
      else if (b.plate > 0) b.use = { k: 'plate', until: now + USE_MS.plate, total: USE_MS.plate, target: 0 };
      else this.send(p, { t: 'notice', text: 'NO ARMOR PLATES', color: '#ff4d5e' });
    }

    if (abilEdge) {
      if (now < b.abilityAt) this.send(p, { t: 'notice', text: `${ABILITIES[p.hero].name} READY IN ${Math.ceil((b.abilityAt - now) / 1000)}s`, color: '#ff4d5e' });
      else this.ability(p, inp, now);
    }
  }

  private ability(p: BrPlayer, inp: Input, now: number) {
    const s = p.s, b = p.br;
    const def = ABILITIES[p.hero];
    switch (def.key) {
      case 'dash': {
        const sin = Math.sin(s.yaw), cos = Math.cos(s.yaw);
        let wx = -sin * inp.fwd + cos * inp.right, wz = -cos * inp.fwd - sin * inp.right;
        const l = Math.hypot(wx, wz);
        if (l < 0.1) { wx = -sin; wz = -cos; } else { wx /= l; wz /= l; }
        s.vx = wx * DASH_SPEED; s.vz = wz * DASH_SPEED; s.vy = Math.max(s.vy, 3); s.onGround = false;
        break;
      }
      case 'scan':
        this.fx.push({ id: this.nextFx++, k: 'scan', x: s.x, y: s.y, z: s.z, r: SCAN_RANGE, tm: p.team, ms: SCAN_MS, until: now + SCAN_MS, hp: 1 });
        for (const o of this.players.values()) {
          if (this.inPlay(o) && this.enemies(p, o) && Math.hypot(o.s.x - s.x, o.s.z - s.z) < SCAN_RANGE) {
            this.send(o, { t: 'notice', text: 'YOU WERE SCANNED', color: '#b065ff' });
          }
        }
        break;
      case 'wall': {
        const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw);
        const ax = Math.abs(fz) >= Math.abs(fx);
        const cx = s.x + fx * 2.2, cz = s.z + fz * 2.2;
        this.fx.push({ id: this.nextFx++, k: 'wall', x: cx, y: Math.max(s.y, this.ground(cx, cz)), z: cz, ax, tm: p.team, ms: WALL_MS, until: now + WALL_MS, hp: WALL_HP });
        break;
      }
      case 'stim':
        for (const o of [p, ...this.mates(p)]) {
          if (this.inPlay(o) && !o.s.downed && Math.hypot(o.s.x - s.x, o.s.z - s.z) <= STIM_RANGE) {
            o.br.stimUntil = now + 4000;
            if (o !== p) this.send(o, { t: 'notice', text: `${p.name} healed you`, color: '#5dff6e' });
          }
        }
        break;
      case 'smoke': {
        const eye: Vec3 = [s.x, s.y + eyeOf(s), s.z];
        const d = dirFromAngles(s.yaw, s.pitch);
        const t = raycastWorld(this.map, eye, d, SMOKE_RANGE);
        const at = [eye[0] + d[0] * (t - 0.5), eye[1] + d[1] * (t - 0.5), eye[2] + d[2] * (t - 0.5)];
        this.fx.push({ id: this.nextFx++, k: 'smoke', x: at[0], y: Math.max(at[1], this.ground(at[0], at[2]) + 1), z: at[2], r: SMOKE_R, tm: p.team, ms: SMOKE_MS, until: now + SMOKE_MS, hp: 1 });
        break;
      }
    }
    b.abilityAt = now + def.cooldown * 1000;
  }

  private tickUse(p: BrPlayer, now: number, elapsed: number) {
    const b = p.br;
    if (b.stimUntil > now && this.inPlay(p) && !p.s.downed) p.hp = Math.min(MAX_HP, p.hp + (STIM_HEAL / 4) * (elapsed / 1000));
    if (!b.use) return;
    if (b.use.k === 'revive') {
      const t = this.players.get(b.use.target);
      if (!t || !this.inPlay(t) || !t.s.downed || Math.hypot(t.s.x - p.s.x, t.s.z - p.s.z) > REVIVE_RANGE + 0.6) { b.use = null; return; }
    }
    if (now < b.use.until) return;
    const k = b.use.k;
    if (k === 'bandage' && b.bandage > 0) { b.bandage--; p.hp = Math.min(BANDAGE_CAP, Math.max(p.hp, p.hp + BANDAGE_HEAL)); }
    if (k === 'medkit' && b.medkit > 0) { b.medkit--; p.hp = MAX_HP; }
    if (k === 'plate' && b.plate > 0) { b.plate--; b.armor = Math.min(ARMOR_MAX[b.tier], b.armor + 25); }
    if (k === 'revive') {
      const t = this.players.get(b.use.target)!;
      t.s.downed = false;
      t.hp = REVIVE_HP;
      t.br.downedBy = 0;
      this.send(t, { t: 'notice', text: `${p.name} revived you`, color: '#5dff6e' });
      this.send(p, { t: 'notice', text: `REVIVED ${t.name}`, color: '#5dff6e' });
      this.giveXp(p, 50, 'Revive');
    }
    b.use = null;
  }

  // ---------------------------------------------------------------- tick

  tick() {
    const now = performance.now();
    const elapsed = now - this.lastTick;
    this.lastTick = now;

    if (this.phase === 'lobby') {
      if (!this.humans) this.phaseEndsAt = 0;
      else if (!this.phaseEndsAt) this.phaseEndsAt = now + LOBBY_MS;
      if (this.phaseEndsAt && now >= this.phaseEndsAt) this.startMatch(now);
    } else if (this.phase === 'end' && now >= this.phaseEndsAt) {
      this.resetToLobby(now);
    }

    const views = this.phase === 'play' ? [...this.players.values()].filter((o) => this.inPlay(o)) : [];
    for (const p of this.players.values()) {
      if (p.br.bot && this.inPlay(p) && this.phase === 'play') {
        p.inputs.push(royaleBotThink(p, this, views, now));
      }
      p.credits = Math.min(p.credits + elapsed / TICK_MS, MAX_BURST);
      while (p.inputs.length && p.credits >= 1) {
        const inp = p.inputs.shift()!;
        p.credits -= 1;
        if (!p.s.alive) { p.lastSeq = inp.seq; continue; }
        if (p.br.use && (p.br.use.k === 'medkit' || p.br.use.k === 'revive')) { inp.fwd = Math.max(-0.5, Math.min(0.5, inp.fwd)); }
        const r = simulate(p.s, inp, this.map);
        p.lastSeq = inp.seq;
        if (this.phase === 'play') {
          this.actions(p, inp, now);
          if (r.fired) this.fire(p, inp, r, now);
        }
      }
      if (!p.s.alive) continue;
      if (this.phase === 'play' && !p.br.out) {
        // Plane: auto-eject past the island
        if (p.s.drop === 1) {
          // The plane is on rails: everyone aboard sits at its time-based position
          const along = PLANE_SPEED * (now - this.plane.t0) / 1000;
          p.s.x = this.plane.x0 + this.plane.dx * along;
          p.s.z = this.plane.z0 + this.plane.dz * along;
          if (along > PLANE_START + PLANE_EJECT) { p.s.drop = 2; p.s.vx *= 0.35; p.s.vz *= 0.35; p.s.vy = -4; }
        }
        if (p.s.downed) {
          p.hp -= (BLEED_PER_SEC * elapsed) / 1000;
          if (p.hp <= 0) this.die(p, this.players.get(p.br.downedBy) ?? null, false, ZONE_ID_WEAPON, now);
        }
        this.tickUse(p, now, elapsed);
        if (p.s.drop === 0 && !p.s.downed && this.tickCount % 6 === p.id % 6) this.autoPickup(p);
        if (p.s.y < -40) this.die(p, null, false, ZONE_ID_WEAPON, now);
      }
      p.history.push({ t: now, x: p.s.x, y: p.s.y, z: p.s.z, h: heightOf(p.s) });
      if (p.history.length > TICK_RATE) p.history.shift();
    }
    if (this.phase === 'play') {
      this.tickZone(now, elapsed);
      for (const f of this.fx) f.ms = Math.max(0, Math.round(f.until - now));
      this.fx = this.fx.filter((f) => f.until > now);
    }
    this.tickCount++;
    if (this.tickCount % 2 === 0) this.sendSnapshots(now);
  }

  // ---------------------------------------------------------------- bot helpers (read-only views)

  get zoneNow() { return this.zone; }
  get planeNow() { return this.plane; }
  get fxNow(): readonly BrFx[] { return this.fx; }
  itemsAround(x: number, z: number, r: number) { return this.itemsNear(x, z, r); }
  mateList(p: BrPlayer) { return this.mates(p); }
  alive(p: BrPlayer) { return this.inPlay(p); }

  // ---------------------------------------------------------------- snapshots

  private sendSnapshots(now: number) {
    const r3 = (v: number) => Math.round(v * 1000) / 1000;
    const base = new Map<number, SnapPlayer>();
    for (const p of this.players.values()) {
      if (!p.s.alive && this.phase !== 'end') continue;
      if (p.s.drop === 1) continue; // inside the plane
      base.set(p.id, {
        id: p.id, n: p.name, x: r3(p.s.x), y: r3(p.s.y), z: r3(p.s.z), yw: r3(p.s.yaw), pt: r3(p.s.pitch),
        c: p.s.crouching, g: p.s.onGround, hp: Math.round(p.hp), a: p.s.alive, k: p.kills, d: p.deaths,
        b: !!p.bot, w: p.s.slots.length && p.s.slots[p.s.slot] < 0 ? -1 : p.s.weapon, sp: false, tm: p.team,
        oc: 0, bs: 0, lv: p.profileLevel, cl: p.clan, uv: 0, cm: p.camo, hr: p.hero,
        ar: Math.round(p.br.armor), at: p.br.tier, dn: p.s.downed, dp: p.s.drop,
      });
    }
    // Scans: which enemies each team can see
    const revealed = new Map<number, Set<number>>();
    for (const f of this.fx) {
      if (f.k !== 'scan') continue;
      let set = revealed.get(f.tm);
      if (!set) { set = new Set(); revealed.set(f.tm, set); }
      for (const p of this.players.values()) {
        if (this.inPlay(p) && p.team !== f.tm && Math.hypot(p.s.x - f.x, p.s.z - f.z) < (f.r ?? SCAN_RANGE)) set.add(p.id);
      }
    }
    const teamsAlive = this.teamsAlive().size;
    let alive = 0;
    for (const p of this.players.values()) if (this.inPlay(p)) alive++;
    const br: RoyaleInfo = {
      size: this.size, alive, teams: teamsAlive,
      zone: this.zoneInfo(now),
      plane: {
        x: r3(this.plane.x0 + this.plane.dx * PLANE_SPEED * (now - this.plane.t0) / 1000),
        z: r3(this.plane.z0 + this.plane.dz * PLANE_SPEED * (now - this.plane.t0) / 1000),
        dx: r3(this.plane.dx), dz: r3(this.plane.dz), speed: PLANE_SPEED,
        active: this.phase === 'play' && (now - this.plane.t0) / 1000 * PLANE_SPEED < PLANE_START * 2.2,
      },
      fx: this.fx.map(({ until: _u, hp: _h, ...f }) => ({ ...f, x: r3(f.x), y: r3(f.y), z: r3(f.z) })),
    };
    const m: MatchInfo = {
      ph: this.phase, rem: Math.max(0, Math.round((this.phaseEndsAt || now) - now)), w: '',
      mode: 'royale', tod: this.tod, ts: [0, 0], limit: 0, map: this.map.id, hp: null, vote: null, br,
    };
    const mj = JSON.stringify(m);
    const sendItems = this.tickCount % 10 === 0;

    for (const p of this.players.values()) {
      if (!p.ws || p.ws.readyState !== p.ws.OPEN) continue;
      // Who to watch when out
      if (!this.inPlay(p) && this.phase === 'play') {
        const cur = this.players.get(p.br.spectate);
        if (!cur || !this.inPlay(cur)) {
          const mate = this.mates(p).find((o) => this.inPlay(o));
          const any = [...this.players.values()].find((o) => this.inPlay(o) && o.s.drop !== 1);
          p.br.spectate = (mate ?? any)?.id ?? 0;
        }
      }
      const viewer = (!this.inPlay(p) && this.players.get(p.br.spectate)) || p;
      const vx = viewer.s.x, vz = viewer.s.z;
      const rv = revealed.get(p.team);
      const list: SnapPlayer[] = [];
      for (const [id, sp] of base) {
        if (id === p.id) { list.push(sp); continue; }
        const o = this.players.get(id)!;
        const near = Math.abs(o.s.x - vx) < VIEW_RANGE && Math.abs(o.s.z - vz) < VIEW_RANGE;
        if (!near && o.team !== p.team) continue;
        list.push(rv?.has(id) ? { ...sp, rv: true } : sp);
      }
      const b = p.br;
      const me: RoyaleMe = {
        armor: Math.round(b.armor), tier: b.tier, bandage: b.bandage, medkit: b.medkit, plate: b.plate,
        abil: Math.max(0, Math.round(b.abilityAt - now)),
        use: b.use ? { k: b.use.k, rem: Math.max(0, Math.round(b.use.until - now)), total: b.use.total } : null,
        kills: b.kills, spectate: this.inPlay(p) ? 0 : b.spectate, placed: b.placed,
      };
      let items = '';
      if (sendItems) {
        const near = this.itemsNear(vx, vz, ITEM_RANGE).map((it): SnapItem => [it.id, ITEM_KINDS.indexOf(it.k), it.w, it.n, it.x, it.y, it.z]);
        items = `,"it":${JSON.stringify(near)}`;
      }
      p.ws.send(`{"t":"s","st":${now},"ack":${p.lastSeq},"me":${JSON.stringify(p.s)},"p":${JSON.stringify(list)},"m":${mj},"pk":[],"bx":[],"rv":${JSON.stringify(me)}${items}}`);
    }
  }
}
