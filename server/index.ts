// STRYKR Arena server: room manager (quick play, server browser, private rooms with
// invite codes), WebSocket protocol, HTTP APIs (rooms, leaderboards, sponsors) and
// static hosting of the built client. Game logic lives in room.ts.

import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

import { MAX_PLAYERS, TICK_MS } from '../shared/constants.ts';
import { DEFAULT_MAP, MAP_IDS } from '../shared/map.ts';
import { CAMOS, MODES, type GameMode } from '../shared/modes.ts';
import type { ClientMsg, ServerMsg } from '../shared/protocol.ts';
import { Room, type Player } from './room.ts';
import { RoyaleRoom } from './royale.ts';
import { BR_CAPACITY, type TeamSize } from '../shared/royale.ts';
import { activeCampaigns, recordImpressions, sponsorStats } from './sponsors.ts';
import { keyFor, leaderboard, loadProfile, profileView, validToken, who } from './profiles.ts';
import { ChatLimiter, cleanChat, isBadName } from './chat.ts';
import { clanBoard, clanInfo, createClan, joinClan, leaveClan, tagOf } from './clans.ts';

const PORT = Number(process.env.PORT ?? 8080);
const DASHBOARD_TOKEN = process.env.SPONSOR_DASHBOARD_TOKEN ?? '';
const MAX_QUEUE = 30;
const MAX_MSGS_PER_SEC = 120;
const MAX_ROOMS = 50;
const ROOM_IDLE_MS = 120_000;

// ---------------------------------------------------------------- rooms

type AnyRoom = Room | RoyaleRoom;
const rooms = new Map<string, AnyRoom>();
const capacity = (r: AnyRoom) => (r instanceof RoyaleRoom ? BR_CAPACITY : MAX_PLAYERS);
const teamSize = (v: unknown): TeamSize => (Number(v) === 2 ? 2 : Number(v) === 4 ? 4 : 1);
let publicCount = 0;
const newCode = () => {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  do c = [...randomBytes(6)].map((b) => A[b % A.length]).join(''); while (rooms.has(c));
  return c;
};

function createPublicRoom(): Room {
  const id = `pub-${++publicCount}`;
  const r = new Room({ id, code: id, name: `Public #${publicCount}`, isPrivate: false, map: DEFAULT_MAP, mode: 'ffa', bots: true });
  rooms.set(id, r);
  return r;
}

function quickPlay(): AnyRoom {
  const open = [...rooms.values()].filter((r): r is Room => r instanceof Room && !r.isPrivate && r.humans < MAX_PLAYERS).sort((a, b) => b.humans - a.humans);
  return open[0] ?? createPublicRoom();
}

let royaleCount = 0;
/** Join the fullest public royale lobby for this squad size, or open a new one. */
function royaleQuickPlay(size: TeamSize): RoyaleRoom {
  const open = [...rooms.values()]
    .filter((r): r is RoyaleRoom => r instanceof RoyaleRoom && !r.isPrivate && r.size === size && r.accepting)
    .sort((a, b) => b.humans - a.humans);
  if (open[0]) return open[0];
  const id = `br-${++royaleCount}`;
  const label = size === 1 ? 'Solo' : size === 2 ? 'Duo' : 'Squad';
  const r = new RoyaleRoom({ id, code: id, name: `Royale ${label} #${royaleCount}`, isPrivate: false, size, bots: true });
  rooms.set(id, r);
  return r;
}

function createPrivateRoom(owner: string, opts: { map?: unknown; mode?: unknown; bots?: unknown; size?: unknown }): AnyRoom | null {
  if (rooms.size >= MAX_ROOMS) return null;
  const code = newCode();
  if (opts.mode === 'royale') {
    const r = new RoyaleRoom({ id: code, code, name: `${owner}'s royale`, isPrivate: true, size: teamSize(opts.size), bots: opts.bots !== false });
    rooms.set(code, r);
    return r;
  }
  const map = MAP_IDS.includes(String(opts.map)) ? String(opts.map) : DEFAULT_MAP;
  const mode = (MODES as string[]).includes(String(opts.mode)) ? String(opts.mode) as GameMode : 'ffa';
  const r = new Room({ id: code, code, name: `${owner}'s room`, isPrivate: true, map, mode, bots: opts.bots !== false });
  rooms.set(code, r);
  return r;
}

createPublicRoom();

// One loop drives every room; idle rooms get cleaned up.
let nextTickAt = performance.now();
function loop() {
  for (const r of rooms.values()) {
    try { r.tick(); } catch (e) { console.error(`room ${r.id} tick failed:`, e); } // one bad room never stops the rest
  }
  nextTickAt += TICK_MS;
  const delay = nextTickAt - performance.now();
  if (delay < -250) nextTickAt = performance.now();
  setTimeout(loop, Math.max(0, delay));
}
setInterval(() => {
  const now = performance.now();
  const publics = [...rooms.values()].filter((r) => !r.isPrivate && r instanceof Room);
  for (const r of rooms.values()) {
    if (r.humans > 0 || now - r.emptySince < ROOM_IDLE_MS) continue;
    if (!r.isPrivate && r instanceof Room && publics.length <= 1) continue; // always keep one public room warm
    rooms.delete(r.id);
    console.log(`room ${r.id} closed (idle)`);
  }
}, 10_000).unref();

// ---------------------------------------------------------------- live overall leaderboard

let lastBoard = '';
const allPlayers = () => [...rooms.values()].flatMap((r) => [...r.players.values()]);
function boardMsg(): ServerMsg {
  return { t: 'board', players: leaderboard('xp', 10), clans: clanBoard(5), online: allPlayers().filter((p) => !p.bot).length };
}
setInterval(() => {
  const m = boardMsg();
  const s = JSON.stringify(m);
  if (s === lastBoard) return;
  lastBoard = s;
  for (const r of rooms.values()) r.broadcast(m);
}, 3000).unref();
const onlineKeys = () => new Set(allPlayers().map((p) => p.profileKey).filter((k): k is string => !!k));

// ---------------------------------------------------------------- HTTP

const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const MIME: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2',
};
const json = (res: http.ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};
function readBody(req: http.IncomingMessage, max = 32 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) { reject(new Error('too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/health') return json(res, 200, { ok: true, rooms: rooms.size, players: allPlayers().filter((p) => !p.bot).length });
  if (url.pathname === '/api/rooms') return json(res, 200, [...rooms.values()].filter((r) => !r.isPrivate).map((r) => r.info()));
  if (url.pathname === '/api/leaderboard') {
    const by = url.searchParams.get('by');
    if (by === 'clans') return json(res, 200, clanBoard(20));
    return json(res, 200, leaderboard(by === 'kills' || by === 'wins' ? by : 'xp'));
  }
  if (url.pathname === '/api/sponsors' && req.method === 'GET') return json(res, 200, activeCampaigns());
  if (url.pathname === '/api/sponsors/stats' && req.method === 'GET') {
    if (DASHBOARD_TOKEN && url.searchParams.get('token') !== DASHBOARD_TOKEN) return json(res, 401, { error: 'unauthorized' });
    return json(res, 200, sponsorStats());
  }
  if (url.pathname === '/api/impressions' && req.method === 'POST') {
    try {
      const body = JSON.parse(await readBody(req));
      const key = `${req.socket.remoteAddress}|${String(body?.session ?? '').slice(0, 40)}`;
      return json(res, 200, { accepted: recordImpressions(key, body?.items) });
    } catch {
      return json(res, 400, { error: 'bad request' });
    }
  }
  const rel = normalize(url.pathname === '/' ? '/index.html' : url.pathname).replace(/^(\.\.[/\\])+/, '');
  try {
    const body = await readFile(join(DIST, rel));
    res.writeHead(200, { 'content-type': MIME[extname(rel)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('Not found. In development, open the Vite URL (npm run dev) instead.');
  }
});

// ---------------------------------------------------------------- WebSocket

function sanitizeName(raw: unknown): string {
  const n = String(raw ?? '').replace(/[^\w \-]/g, '').trim().slice(0, 16);
  const ok = n && !isBadName(n) && !(cleanChat(n) ?? '').includes('*');
  return ok ? n : `Guest${Math.floor(Math.random() * 9000 + 1000)}`;
}

function sanitizeInput(raw: unknown, lastSeq: number) {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  const seq = num(r.seq);
  if (!Number.isInteger(seq) || seq <= lastSeq) return null;
  const axis = (v: unknown) => Math.max(-1, Math.min(1, Math.round(num(v))));
  return {
    seq, fwd: axis(r.fwd), right: axis(r.right), jump: r.jump === true, crouch: r.crouch === true,
    fire: r.fire === true, aim: r.aim === true, reload: r.reload === true,
    use: r.use === true, ability: r.ability === true, heal: r.heal === true, plate: r.plate === true,
    weapon: Math.max(0, Math.min(3, Math.round(num(r.weapon)))),
    yaw: num(r.yaw) % (Math.PI * 2), pitch: Math.max(-1.55, Math.min(1.55, num(r.pitch))), shotT: num(r.shotT),
  };
}

const allowedCamo = (camo: unknown, level: number) => {
  const c = CAMOS.find((x) => x.id === Number(camo));
  return c && level >= c.level ? c.id : 0;
};

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

wss.on('connection', (ws) => {
  let me: Player | null = null;
  let room: AnyRoom | null = null;
  let msgCount = 0;
  const lobbyLimiter = new ChatLimiter();
  const rate = setInterval(() => { msgCount = 0; }, 1000);
  const reply = (m: ServerMsg) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };

  ws.on('message', (data) => {
    if (++msgCount > MAX_MSGS_PER_SEC) { ws.close(1008, 'rate limit'); return; }
    let msg: ClientMsg;
    try { msg = JSON.parse(String(data)); } catch { return; }
    try { handle(msg); } catch (e) { console.error('message handler failed:', e); }
  });

  function handle(msg: ClientMsg) {

    if (msg.t === 'join' && !me) {
      const name = sanitizeName(msg.name);
      const key = validToken(msg.token) ? keyFor(msg.token) : null;
      const profile = key ? loadProfile(key, name) : null;
      let notice = '';
      if (msg.create) {
        room = createPrivateRoom(name, msg.create);
        if (!room) notice = 'Server is busy — joined a public match instead.';
      } else if (msg.room) {
        const code = String(msg.room).toUpperCase().trim();
        room = rooms.get(code) ?? rooms.get(String(msg.room)) ?? null;
        if (!room) notice = `Room ${code} not found — joined a public match instead.`;
        else if (room.humans >= capacity(room)) { notice = 'That room is full — joined a public match instead.'; room = null; }
      } else if (msg.royale) {
        room = royaleQuickPlay(teamSize(msg.royale));
      }
      room ??= quickPlay();
      me = room.addPlayer(name, ws, null, key, tagOf(key), allowedCamo(msg.camo, profile?.level ?? 1), profile?.level ?? 0, Math.round(Number(msg.hero ?? 0)) || 0);
      reply({ t: 'welcome', id: me.id, profile, room: room.info() });
      reply(boardMsg());
      if (notice) reply({ t: 'chat', id: 0, n: '', text: notice, tm: -1, sys: true });
      room.system(`${name} joined`);
      console.log(`+ ${name} -> ${room.id} (${room.humans} humans)`);
    } else if (msg.t === 'in' && me && Array.isArray(msg.l)) {
      for (const raw of msg.l.slice(0, MAX_QUEUE)) {
        const inp = sanitizeInput(raw, me.inputs.at(-1)?.seq ?? me.lastSeq);
        if (inp && me.s.alive) me.inputs.push(inp);
        else if (inp) me.lastSeq = inp.seq;
      }
      if (me.inputs.length > MAX_QUEUE) me.inputs.splice(0, me.inputs.length - MAX_QUEUE);
    } else if (msg.t === 'vote' && me && room) {
      room.vote(me, Number(msg.i));
    } else if (msg.t === 'hero' && me) {
      const h = Math.round(Number(msg.id));
      if (h >= 0 && h < 5 && !(room instanceof RoyaleRoom && room.phase === 'play')) me.hero = h;
    } else if (msg.t === 'camo' && me) {
      me.camo = allowedCamo(msg.id, profileView(me.profileKey ?? '')?.level ?? 1);
    } else if (msg.t === 'chat' && me && room) {
      const text = cleanChat(msg.text);
      if (!text || !me.chat.allow()) return;
      const sender = me;
      const r = room;
      if (msg.team) {
        const mates = [...r.players.values()].filter((o) => (r.teams && o.team === sender.team) || (!!sender.clan && o.clan === sender.clan));
        if (mates.length <= 1) { reply({ t: 'chat', id: 0, n: '', text: 'Team chat needs a clan or a team mode.', tm: -1, sys: true }); return; }
        const d = JSON.stringify({ t: 'chat', id: me.id, n: me.name, text, tm: me.team, team: true, cl: me.clan });
        for (const o of mates) if (o.ws && o.ws.readyState === o.ws.OPEN) o.ws.send(d);
      } else {
        r.broadcast({ t: 'chat', id: me.id, n: me.name, text, tm: me.team, cl: me.clan });
      }
    } else if (msg.t === 'clan') {
      if (!lobbyLimiter.allow()) return;
      if (!validToken(msg.token)) { reply({ t: 'clan', clan: null, error: 'No profile yet.' }); return; }
      const key = keyFor(msg.token);
      if (!profileView(key)) loadProfile(key, sanitizeName(msg.name));
      let error: string | undefined, notice: string | undefined;
      if (msg.action === 'create') { const r = createClan(key, msg.tag, msg.clanName); error = r.error; if (r.tag) notice = `Clan [${r.tag}] created — share your invite code!`; }
      else if (msg.action === 'join') { const r = joinClan(key, msg.code); error = r.error; if (r.tag) notice = `Welcome to [${r.tag}]!`; }
      else if (msg.action === 'leave') { const t = leaveClan(key); if (t) notice = `You left [${t}].`; }
      const tag = tagOf(key);
      for (const p of allPlayers()) if (p.profileKey === key) p.clan = tag;
      reply({ t: 'clan', clan: tag ? clanInfo(tag, key, who, onlineKeys()) : null, error, notice });
    } else if (msg.t === 'ping' && typeof msg.c === 'number') {
      ws.send(JSON.stringify({ t: 'pong', c: msg.c }));
    }
  }

  ws.on('close', () => {
    clearInterval(rate);
    if (me && room) {
      room.removePlayer(me);
      room.system(`${me.name} left`);
      console.log(`- ${me.name} <- ${room.id} (${room.humans} humans)`);
    }
  });
});

server.listen(PORT, () => {
  console.log(`STRYKR Arena server on http://localhost:${PORT}  (ws /ws, sponsor dashboard /sponsors.html)`);
  loop();
});
