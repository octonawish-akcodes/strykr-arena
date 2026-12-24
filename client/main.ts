import * as THREE from 'three';
import './style.css';
import { DT, INTERP_DELAY_MS, MAX_HP, RESPAWN_MS, STAND_EYE } from '../shared/constants.ts';
import { DEFAULT_MAP, getMap, zoneAt, type MapDef, type Vec3 } from '../shared/map.ts';
import { CAMOS, HEROES, MODE_INFO, GG_LADDER, ggTier, ggWeapon } from '../shared/modes.ts';
import { cloneState, eyeOf, simulate, type Input, type PlayerState } from '../shared/physics.ts';
import { rayAabb, raycastWorld, rayPlayer } from '../shared/raycast.ts';
import { SWITCH_TICKS, WEAPONS, shotDirs, spreadFor } from '../shared/weapons.ts';
import type { ClanInfo, MatchInfo, Profile, RoomInfo, ServerMsg, SnapPlayer, TimeOfDay } from '../shared/protocol.ts';
import { weaponName } from './hud.ts';
import { World } from './world.ts';
import { Viewmodel, setArmAccent, setArmStyle, setCamo } from './viewmodel.ts';
import { HeroPreview } from './heroPreview.ts';
import { Hud } from './hud.ts';
import { InputState, isTouch } from './input.ts';
import { Props } from './props.ts';
import { Sfx } from './sfx.ts';
import { Net } from './net.ts';
import { ads, betweenMatches, fillAdSlots } from './ads.ts';
import { Minimap } from './minimap.ts';
import { Billboards } from './billboards.ts';
import { loadSettings, saveSettings, type Settings } from './settings.ts';
import { RoyaleHud } from './royaleHud.ts';
import { IslandMap } from './royale.ts';
import type { RoyaleMe, TeamSize } from '../shared/royale.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const world = new World($('game'));
const vm = new Viewmodel(world.vmScene);
const hud = new Hud();
const input = new InputState();
const sfx = new Sfx();
const canvas = world.renderer.domElement;
const minimap = new Minimap($<HTMLCanvasElement>('minimap'));
const billboards = new Billboards(world.scene, world.anisotropy);
const settings: Settings = loadSettings();
const props = new Props(world.scene);
const brHud = new RoyaleHud($('hud'));
const islandMaps = new Map<string, IslandMap>();
let islandMap: IslandMap | null = null;
let rme: RoyaleMe | null = null;
const royale = () => match.mode === 'royale';

// ---- current map (switches when the room changes map) ----
let map: MapDef = getMap(DEFAULT_MAP);
function switchMap(id: string) {
  map = getMap(id);
  world.setMap(map);
  billboards.setMap(map);
  props.setMap(map);
  if (map.terrain) {
    islandMap = islandMaps.get(id) ?? new IslandMap(map);
    islandMaps.set(id, islandMap);
  } else {
    islandMap = null;
    minimap.setMap(map);
  }
  hiddenPickups = new Set();
  destroyedBarrels = new Set();
}

// Anonymous profile token (kept in this browser; the server stores only its hash)
function profileToken(): string {
  try {
    let t = localStorage.getItem('strykr.token');
    if (!t || !/^[a-f0-9]{32}$/.test(t)) {
      t = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('strykr.token', t);
    }
    return t;
  } catch {
    return '';
  }
}

// ------------------------------------------------------------------ state

let myId = -1;
let joined = false;
let me: PlayerState | null = null; // locally predicted state
const prevPos = new THREE.Vector3(); // position before the latest fixed step (render interpolation)
const visualOffset = new THREE.Vector3(); // smooths server corrections
let pending: Input[] = [];
let outbox: Input[] = [];
let seq = 0;
let acc = 0;
let serverOffset: number | null = null;
let wasAlive = false;
let eyeSmooth = STAND_EYE;
let fov = settings.fov;
let rtt = 0;
let match: MatchInfo = { ph: 'play', rem: 0, w: '', mode: 'ffa', tod: 'day', ts: [0, 0], limit: 30, map: 'downtown', hp: null, vote: null };
let matchRemAt = 0;
let killStreak = 0;
let myHp = MAX_HP;
let deathAt = 0;
let killerId = 0;
let recoilAcc = 0;
let zoneName = '';
let zoneTimer = 0;
const camTarget = new THREE.Vector3();
const camDir = new THREE.Vector3();
const steps = new Map<number, { x: number; z: number; d: number }>();
const mySteps = { x: 0, z: 0, d: 0 };
let hiddenPickups = new Set<number>();
let destroyedBarrels = new Set<number>();
let myTeam = -1;
let shake = 0;
let tod: TimeOfDay | null = null;
let profile: Profile | null = null;
let myClan = '';
let tdmLeader = -2; // -2 = unknown, -1 = tied, 0/1 = team
let liveBoardAt = 0;
const nameOf = (id: number) => latest.get(id);
/** Is this player on "my side": TDM teammate or clanmate (not me)? */
function isMate(id: number, tm: number): boolean {
  if (id === myId || id <= 0) return false;
  if (MODE_INFO[match.mode].teams && myTeam >= 0 && tm === myTeam) return true;
  const cl = nameOf(id)?.cl ?? '';
  return !!myClan && cl === myClan;
}
const muted = new Set<string>();
const PICKUP_TOAST: Record<string, [string, string]> = {
  health: ['+50 HEALTH', '#5dff6e'], ammo: ['AMMO REFILLED', '#ffd400'], overcharge: ['OVERCHARGE · 1.5× DAMAGE', '#ff6a1a'], speed: ['SPEED BOOST', '#29e3ff'],
};

interface Snap { st: number; players: Map<number, SnapPlayer> }
const snaps: Snap[] = [];
let latest = new Map<number, SnapPlayer>();

const estServerTime = () => performance.now() + (serverOffset ?? 0);
const renderTime = () => estServerTime() - INTERP_DELAY_MS;

// ------------------------------------------------------------------ network

const net = new Net(onMessage, () => {
  $('status').textContent = 'Disconnected from server — refresh to reconnect.';
  showMenu();
});
setInterval(() => net.send({ t: 'ping', c: performance.now() }), 1000);

const STREAKS: Record<number, string> = { 2: 'DOUBLE KILL', 3: 'TRIPLE KILL', 5: 'RAMPAGE', 8: 'UNSTOPPABLE', 12: 'GODLIKE' };

function onMessage(m: ServerMsg) {
  switch (m.t) {
    case 'welcome':
      myId = m.id;
      if (m.profile) showProfile(m.profile);
      showRoom(m.room);
      break;
    case 's':
      onSnapshot(m);
      break;
    case 'placed':
      brHud.showPlacement(m, match.br?.size ?? 1);
      if (m.win) sfx.levelUp();
      break;
    case 'knock':
      hud.killfeed(m.by, `${m.victim} ▼`, false, m.w, m.vid === myId, m.ktm, m.vtm);
      if (m.vid === myId) { hud.toast(`KNOCKED DOWN BY ${m.by}`, '#ff4d5e'); sfx.teamDown(); }
      else if (m.vtm === myTeam && myTeam >= 0) { hud.teamAlert('down', [{ b: m.victim }, ` was knocked by ${m.by}`]); sfx.teamDown(); }
      break;
    case 'notice':
      hud.toast(m.text, m.color ?? '#ffd400');
      break;
    case 'kill': {
      hud.killfeed(m.kn, m.vn, m.hs, m.w, m.killer === myId || m.victim === myId, m.ktm, m.vtm);
      if (m.victim === myId && royale()) {
        hud.toast(m.kn === m.vn ? 'YOU WERE ELIMINATED' : `ELIMINATED BY ${m.kn}`, '#ff4d5e');
        killStreak = 0;
      } else if (m.victim === myId) {
        hud.showDeath(m.kn, m.w, m.dist, m.hs);
        deathAt = performance.now();
        killerId = m.killer;
        killStreak = 0;
      } else if (m.killer === myId) {
        killStreak++;
        hud.streak(STREAKS[killStreak] ?? (m.hs ? 'HEADSHOT' : m.dist >= 60 ? `LONGSHOT ${m.dist} m` : 'ELIMINATED'));
      }
      // Team alerts: a teammate / clanmate scored or went down
      const wpn = weaponName(m.w, true);
      if (isMate(m.killer, m.ktm) && m.victim !== myId) {
        hud.teamAlert('up', [{ b: m.kn }, ` took down ${m.vn} · ${wpn}${m.hs ? ' ⌖' : ''}${m.dist >= 40 ? ` · ${m.dist} m` : ''}`]);
        sfx.teamUp();
      }
      if (isMate(m.victim, m.vtm)) {
        hud.teamAlert('down', [{ b: m.vn }, m.kn === 'the void' ? ' fell out of the map' : ` was taken down by ${m.kn} · ${wpn}`]);
        sfx.teamDown();
      }
      break;
    }
    case 'hit':
      hud.hitmarker(m.hs, m.kill);
      hud.damageNumber(m.at, m.dmg, m.hs);
      sfx.hit(m.hs);
      if (m.kill) sfx.kill();
      break;
    case 'dmg':
      if (me) hud.damaged(Math.atan2(-(m.fx - me.x), -(m.fz - me.z)) - input.yaw);
      sfx.hurt();
      break;
    case 'shot':
      if (m.id !== myId) {
        for (const e of m.e) { world.tracer(m.o, e, 0xff8a3d); world.impact(e); }
        world.muzzleFlash(m.id);
        sfx.shot(m.w, m.o);
      }
      break;
    case 'summary':
      hud.summary(m.mvp, m.players, myId, m.mode, m.ts);
      break;
    case 'pickup':
      hiddenPickups.add(m.id);
      if (m.by === myId) {
        const [text, color] = PICKUP_TOAST[m.kind];
        hud.toast(text, color);
        sfx.pickup(m.kind);
      }
      break;
    case 'boom': {
      destroyedBarrels.add(m.id);
      props.explode(m.at);
      sfx.explosion(m.at);
      const d = Math.hypot(m.at[0] - world.camera.position.x, m.at[1] - world.camera.position.y, m.at[2] - world.camera.position.z);
      shake = Math.max(shake, Math.max(0, 1 - d / 30));
      break;
    }
    case 'chat':
      if (m.sys) hud.chat('', m.text, -1, true);
      else if (!muted.has(m.n.toLowerCase())) { hud.chat(m.n, m.text, m.tm, false, !!m.team, m.cl ?? ''); if (m.id !== myId) sfx.blip(); }
      break;
    case 'board':
      hud.setBoard(m);
      if (!$('leaderboard-modal').hidden) void loadLeaderboard(lbTab);
      break;
    case 'clan':
      renderClan(m.clan, m.error, m.notice);
      break;
    case 'challenge':
      hud.toast(`CHALLENGE COMPLETE · +${m.xp} XP`, '#5dff6e');
      hud.xp(m.xp, m.text);
      sfx.levelUp();
      break;
    case 'xp':
      hud.xp(m.amount, m.reason);
      showProfile(m.profile);
      if (m.levelUp) { hud.levelUp(m.profile.level); sfx.levelUp(); }
      break;
    case 'pong':
      rtt = performance.now() - m.c;
      break;
  }
}

function onSnapshot(m: Extract<ServerMsg, { t: 's' }>) {
  const now = performance.now();
  const off = m.st - now;
  serverOffset = serverOffset === null || Math.abs(off - serverOffset) > 500 ? off : serverOffset + (off - serverOffset) * 0.05;

  latest = new Map(m.p.map((p) => [p.id, p]));
  snaps.push({ st: m.st, players: latest });
  while (snaps.length > 40) snaps.shift();
  myHp = latest.get(myId)?.hp ?? myHp;
  const prevTeam = myTeam;
  myTeam = latest.get(myId)?.tm ?? -1;
  if (myTeam !== prevTeam) setArmAccent(myTeam === 1 ? 0x29e3ff : 0xffd400);
  myClan = latest.get(myId)?.cl ?? myClan;
  // TDM lead-change callouts
  if (MODE_INFO[m.m.mode].teams && m.m.ph === 'play' && myTeam >= 0) {
    const [a, b] = m.m.ts;
    const leader = a === b ? -1 : a > b ? 0 : 1;
    if (tdmLeader !== -2 && leader !== tdmLeader && leader >= 0 && a + b > 0) {
      const ours = leader === myTeam;
      hud.toast(ours ? 'YOUR TEAM TOOK THE LEAD' : 'ENEMY TEAM TOOK THE LEAD', ours ? '#5dff6e' : '#ff4d5e');
      hud.teamAlert('info', [ours ? 'Your team is ahead ' : 'Enemy team is ahead ', { b: `${Math.max(a, b)}–${Math.min(a, b)}` }]);
      if (ours) sfx.teamUp(); else sfx.teamDown();
    }
    tdmLeader = leader;
  } else tdmLeader = -2;
  if (m.m.map !== map.id) switchMap(m.m.map);
  rme = m.rv ?? null;
  if (m.it) world.royale?.setItems(m.it);
  if (m.m.mode === 'royale' && m.m.ph !== match.ph) {
    if (m.m.ph === 'lobby') { brHud.hidePlacement(); world.royale?.clearItems(); }
    if (m.m.ph === 'play') hud.toast('THE PLANE IS TAKING OFF', '#ffd400');
  }
  brHud.show(m.m.mode === 'royale');
  hiddenPickups = new Set(m.pk);
  destroyedBarrels = new Set(m.bx);
  if (m.m.tod !== tod) {
    tod = m.m.tod;
    billboards.setGlow(world.setTimeOfDay(tod));
  }

  if (m.m.ph !== match.ph && m.m.ph === 'end') { killStreak = 0; myVote = -1; if (m.m.mode !== 'royale') void betweenMatches(); }
  if (m.m.ph !== match.ph && m.m.ph === 'play' && match.ph === 'end') {
    hud.toast(`${MODE_INFO[m.m.mode].name} · ${getMap(m.m.map).name}`, '#ffd400');
  }
  match = m.m;
  matchRemAt = now;

  if (!m.me) return;
  const justSpawned = m.me.alive && !wasAlive;
  wasAlive = m.me.alive;
  if (justSpawned) {
    input.yaw = m.me.yaw;
    input.pitch = 0;
    recoilAcc = 0;
    killerId = 0;
    hud.hideDeath();
  }

  // Reconciliation: take the authoritative state, replay inputs the server hasn't seen yet.
  const fresh = cloneState(m.me);
  pending = pending.filter((i) => i.seq > m.ack);
  for (const i of pending) simulate(fresh, i, map);

  if (me && !justSpawned) {
    const ex = me.x - fresh.x, ey = me.y - fresh.y, ez = me.z - fresh.z;
    if (ex * ex + ey * ey + ez * ez < 4) {
      visualOffset.x += ex; visualOffset.y += ey; visualOffset.z += ez;
      prevPos.x -= ex; prevPos.y -= ey; prevPos.z -= ez;
    } else {
      visualOffset.set(0, 0, 0);
      prevPos.set(fresh.x, fresh.y, fresh.z);
    }
  } else {
    visualOffset.set(0, 0, 0);
    prevPos.set(fresh.x, fresh.y, fresh.z);
  }
  me = fresh;
}

// ------------------------------------------------------------------ simulation

function step() {
  if (!me) return;
  const active = input.locked && me.alive && (match.ph === 'play' || (royale() && match.ph === 'lobby')) && !brHud.mapOpen;
  const br = royale();
  const i: Input = {
    seq: ++seq,
    fwd: active ? input.fwd() : 0,
    right: active ? input.right() : 0,
    jump: active && input.jump(),
    crouch: active && input.crouch(),
    fire: active && input.fire(),
    aim: active && input.aim(),
    reload: active && input.reload(),
    weapon: match.mode === 'gungame' ? ggWeapon(latest.get(myId)?.k ?? 0) : br ? Math.min(1, input.weapon) : input.weapon,
    yaw: input.yaw,
    pitch: input.pitch,
    shotT: Math.round(renderTime()),
  };
  if (br && active) {
    i.use = input.down('KeyF');
    i.ability = input.down('KeyE');
    i.heal = input.down('KeyH');
    i.plate = input.down('KeyB');
  }
  prevPos.set(me.x, me.y, me.z);
  const prevWeapon = me.weapon;
  const r = simulate(me, i, map);
  pending.push(i);
  outbox.push(i);
  if (pending.length > 240) pending.shift();
  if (me.weapon !== prevWeapon) sfx.click();
  if (me.padded) sfx.whoosh();
  if (r.fired) localFire(i, r.weapon, r.spread);
}

function localFire(i: Input, weapon: number, spread: number) {
  if (!me) return;
  const w = WEAPONS[weapon];
  vm.kick(weapon);
  sfx.shot(weapon);
  const eye: Vec3 = [me.x, me.y + eyeOf(me), me.z];
  const cy = Math.cos(me.yaw), sy = Math.sin(me.yaw);
  const side = i.aim ? 0 : 0.18, drop = i.aim ? 0.06 : 0.14;
  for (const dir of shotDirs(w, me.yaw, me.pitch, spread, i.seq)) {
    let t = raycastWorld(map, eye, dir, w.range);
    if (world.royale) t = world.royale.wallsHit(eye, dir, t, rayAabb);
    let hitWall = t < w.range;
    for (const [id, a] of world.avatars) {
      if (id === myId || !a.group.visible) continue;
      const p = a.group.position;
      const hit = rayPlayer(eye, dir, p.x, p.y, p.z, latest.get(id)?.c ? 1.2 : 1.8);
      if (hit && hit.t < t) { t = hit.t; hitWall = false; }
    }
    const end: Vec3 = [eye[0] + dir[0] * t, eye[1] + dir[1] * t, eye[2] + dir[2] * t];
    const start: Vec3 = [eye[0] + dir[0] * 0.8 + cy * side, eye[1] + dir[1] * 0.8 - drop, eye[2] + dir[2] * 0.8 - sy * side];
    world.tracer(start, end, w.scope ? 0xff3d9a : 0xffd400);
    if (hitWall) world.impact(end);
  }
  // Recoil: kick the real aim up (recovers over time), with a little horizontal wander
  const kick = w.recoil * (i.aim ? 0.65 : 1);
  input.pitch = Math.min(1.55, input.pitch + kick);
  input.yaw += (Math.random() - 0.5) * kick * 0.5;
  recoilAcc += kick;
}

// ------------------------------------------------------------------ interpolation of other players

function sampleOthers(t: number): Map<number, SnapPlayer> {
  if (snaps.length === 0) return latest;
  let i = snaps.length - 1;
  while (i > 0 && snaps[i - 1].st > t) i--;
  const b = snaps[i];
  const a = snaps[i - 1];
  if (!a || t >= b.st) return b.players;
  const k = Math.max(0, Math.min(1, (t - a.st) / (b.st - a.st)));
  const out = new Map<number, SnapPlayer>();
  for (const [id, pb] of b.players) {
    const pa = a.players.get(id);
    if (!pa || !pa.a || !pb.a) { out.set(id, pb); continue; }
    let dy = pb.yw - pa.yw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    out.set(id, {
      ...pb,
      x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k, z: pa.z + (pb.z - pa.z) * k,
      yw: pa.yw + dy * k, pt: pa.pt + (pb.pt - pa.pt) * k,
    });
  }
  return out;
}

// ------------------------------------------------------------------ frame loop

let last = performance.now();
let mapKeyHeld = false;
let fpsFrames = 0, fpsTime = 0, fps = 0;

function frame() {
  requestAnimationFrame(frame);
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  fpsFrames++; fpsTime += dt;
  if (fpsTime >= 0.5) {
    fps = Math.round(fpsFrames / fpsTime); fpsFrames = 0; fpsTime = 0;
    autoQuality();
  }

  input.pollGamepad(dt);
  if (joined && me) {
    acc += dt;
    let n = 0;
    while (acc >= DT && n < 8) { step(); acc -= DT; n++; }
    if (n === 8) acc = 0;
    if (outbox.length) { net.send({ t: 'in', l: outbox }); outbox = []; }
  }
  visualOffset.multiplyScalar(Math.exp(-dt * 10));
  // Recoil recovery
  if (recoilAcc > 0) {
    const rec = Math.min(recoilAcc, recoilAcc * dt * 6 + dt * 0.01);
    input.pitch -= rec;
    recoilAcc -= rec;
  }

  // Remote players + their footsteps
  const others = sampleOthers(renderTime());
  const keep = new Set<number>();
  for (const p of others.values()) {
    if (p.id === myId) continue;
    keep.add(p.id);
    const a = world.getAvatar(p.id, p.n, p.hr ?? 0);
    world.styleAvatar(a, p.n, p.tm, myTeam, p.lv, p.cl, myClan, p.cm);
    world.poseAvatar(a, dt, { x: p.x, y: p.y, z: p.z, yaw: p.yw, pitch: p.pt, crouch: p.c || !!p.dn, ground: p.g || !!p.dn, alive: p.a }, p.sp, p.oc > 0);
    world.royale?.decorate(a, p);
    const st = steps.get(p.id) ?? { x: p.x, z: p.z, d: 0 };
    const moved = Math.hypot(p.x - st.x, p.z - st.z);
    if (p.a && p.g && moved < 3) st.d += moved;
    if (st.d > 2.3) { st.d = 0; sfx.step([p.x, p.y, p.z], 0.55); }
    st.x = p.x; st.z = p.z;
    steps.set(p.id, st);
  }
  // Royale: show yourself while in the chase camera (freefall / parachute)
  if (me && royale() && me.alive && me.drop >= 2) {
    const self = latest.get(myId);
    if (self) {
      keep.add(myId);
      const a = world.getAvatar(myId, self.n, self.hr ?? 0);
      world.styleAvatar(a, self.n, self.tm, myTeam, self.lv, self.cl, myClan, self.cm);
      world.poseAvatar(a, dt, { x: me.x, y: me.y, z: me.z, yaw: input.yaw, pitch: 0, crouch: false, ground: false, alive: true });
      world.royale?.decorate(a, { ...self, dp: me.drop });
      a.label.visible = false;
    }
  }
  world.prune(keep);
  props.update(dt, hiddenPickups, destroyedBarrels);

  if (me) {
    const w = WEAPONS[me.weapon];
    const aiming = input.aim() && input.locked && me.alive && me.reloadTicks === 0 && me.switchTicks === 0;

    const spectating = royale() && !me.alive && rme?.spectate ? others.get(rme.spectate) : undefined;
    if (royale() && me.alive && me.drop > 0) {
      // Plane / freefall / parachute: chase camera behind you
      const alpha = acc / DT;
      const px = prevPos.x + (me.x - prevPos.x) * alpha + visualOffset.x;
      const py = prevPos.y + (me.y - prevPos.y) * alpha + visualOffset.y;
      const pz = prevPos.z + (me.z - prevPos.z) * alpha + visualOffset.z;
      const back = me.drop === 1 ? 34 : 7, up = me.drop === 1 ? 10 : 3.2;
      const cp = Math.cos(input.pitch);
      camTarget.set(px + Math.sin(input.yaw) * back * cp, py + up - Math.sin(input.pitch) * back * 0.6, pz + Math.cos(input.yaw) * back * cp);
      world.camera.position.lerp(camTarget, Math.min(1, dt * 10));
      world.camera.lookAt(px, py + (me.drop === 1 ? 0 : 1.2), pz);
    } else if (spectating && spectating.a) {
      const fx = -Math.sin(spectating.yw), fz = -Math.cos(spectating.yw);
      camTarget.set(spectating.x - fx * 3.6 + Math.cos(spectating.yw) * 0.7, spectating.y + 2.4, spectating.z - fz * 3.6 - Math.sin(spectating.yw) * 0.7);
      world.camera.position.lerp(camTarget, Math.min(1, dt * 6));
      world.camera.lookAt(spectating.x + fx * 8, spectating.y + 1.4, spectating.z + fz * 8);
    } else if (me.alive || match.ph === 'end') {
      // First person
      const alpha = acc / DT;
      eyeSmooth += (eyeOf(me) - eyeSmooth) * Math.min(1, dt * 18);
      world.camera.position.set(
        prevPos.x + (me.x - prevPos.x) * alpha + visualOffset.x,
        prevPos.y + (me.y - prevPos.y) * alpha + visualOffset.y + eyeSmooth,
        prevPos.z + (me.z - prevPos.z) * alpha + visualOffset.z,
      );
      world.camera.rotation.set(input.pitch, input.yaw, 0);
      if (shake > 0.01) {
        world.camera.rotation.x += (Math.random() - 0.5) * shake * 0.05;
        world.camera.rotation.y += (Math.random() - 0.5) * shake * 0.05;
        world.camera.position.y += (Math.random() - 0.5) * shake * 0.15;
      }
    } else {
      // Killcam: over-the-shoulder view of whoever got you
      const k = others.get(killerId);
      if (k && k.a) {
        const fx = -Math.sin(k.yw), fz = -Math.cos(k.yw);
        camTarget.set(k.x - fx * 3.4 + Math.cos(k.yw) * 0.8, k.y + 2.3, k.z - fz * 3.4 - Math.sin(k.yw) * 0.8);
        world.camera.position.lerp(camTarget, Math.min(1, dt * 6));
        world.camera.lookAt(k.x + fx * 6, k.y + 1.4, k.z + fz * 6);
      } else {
        camTarget.set(me.x, me.y + 7, me.z + 5);
        world.camera.position.lerp(camTarget, Math.min(1, dt * 3));
        world.camera.lookAt(me.x, me.y, me.z);
      }
    }

    // FOV / ADS / scope
    const targetFov = aiming ? w.adsFov : settings.fov;
    fov += (targetFov - fov) * Math.min(1, dt * (w.scope ? 18 : 14));
    world.camera.fov = me.alive ? fov : settings.fov;
    world.camera.updateProjectionMatrix();
    input.sensScale = (fov / settings.fov) * (aiming ? settings.adsSens : 1);
    vm.update(dt, me.weapon, Math.hypot(me.vx, me.vz), me.onGround, aiming, me.reloadTicks > 0, me.switchTicks / SWITCH_TICKS);
    const scoped = w.scope && vm.adsT > 0.85 && me.alive;
    const unarmed = me.slots.length > 0 && (me.slots[me.slot] ?? -1) < 0;
    vm.group.visible = me.alive && !scoped && !(royale() && (me.drop > 0 || me.downed || unarmed));
    const spread = spreadFor(w, me, aiming);
    const spreadPx = (Math.tan(spread) / Math.tan((fov * Math.PI) / 360)) * (innerHeight / 2);
    hud.crosshairState(spreadPx, !me.alive || (vm.adsT > 0.5 && w.pellets === 1), scoped);

    // My own footsteps
    const moved = Math.hypot(me.x - mySteps.x, me.z - mySteps.z);
    if (me.alive && me.onGround && moved < 3) mySteps.d += moved;
    if (mySteps.d > 2.4) { mySteps.d = 0; sfx.step(undefined, 0.15); }
    mySteps.x = me.x; mySteps.z = me.z;

    world.followShadow(world.camera.position.x, world.camera.position.z);
    const mates = myTeam >= 0 ? [...others.values()].filter((p) => p.id !== myId && p.a && p.tm === myTeam) : [];
    const uav = (latest.get(myId)?.uv ?? 0) > 0;
    const foes = uav ? [...others.values()].filter((p) => p.id !== myId && p.a && (match.mode === 'ffa' || match.mode === 'gungame' || p.tm !== myTeam)) : [];
    if (islandMap && royale()) {
      const focusP = spectating ?? { x: me.x, z: me.z };
      islandMap.drawMini($<HTMLCanvasElement>('minimap'), focusP.x, focusP.z, input.yaw, match.br, mates.map((p) => ({ x: p.x, z: p.z, dn: p.dn })), [...others.values()].filter((p) => p.rv).map((p) => ({ x: p.x, z: p.z })));
      if (brHud.mapOpen) {
        islandMap.drawFull(brHud.mapCanvas, me.alive ? { x: me.x, z: me.z, yaw: input.yaw } : null, match.br,
          mates.map((p) => ({ x: p.x, z: p.z, n: p.n.replace('[BOT] ', ''), dn: p.dn })), null);
      }
      const mmates = [...latest.values()].filter((p) => p.id !== myId && myTeam >= 0 && p.tm === myTeam);
      const near = royale() && me.alive && !me.downed ? world.royale?.focusItem(me.x, me.y, me.z, input.yaw) ?? null : null;
      const downedMate = me.alive && !me.downed ? mmates.find((p) => p.a && p.dn && Math.hypot(p.x - me!.x, p.z - me!.z) < 2.4) : undefined;
      const z = match.br?.zone;
      brHud.update({
        phase: match.ph, rem: match.rem - (now - matchRemAt), info: match.br, me, rv: rme, hp: myHp, hero: latest.get(myId)?.hr ?? myHero,
        mates: mmates, focus: near, reviveName: downedMate?.n.replace('[BOT] ', '') ?? (rme?.use?.k === 'revive' ? 'squadmate' : ''),
        spectating: spectating ? spectating.n.replace('[BOT] ', '') : '',
        zoneOut: !!z && me.alive && Math.hypot(me.x - z.x, me.z - z.z) > z.r,
      });
    } else minimap.draw(me.x, me.z, input.yaw, mates, foes);
    // Hardpoint marker + objective line
    const hpState = match.mode === 'hardpoint' ? match.hp : null;
    const hpDef = hpState ? map.hardpoints[hpState.i] : null;
    world.setHardpoint(hpDef ?? null, hpState?.owner ?? -1, hpState?.contested ?? false);
    renderObjective(hpDef?.name ?? '', hpState);
    const zn = zoneAt(map, me.x, me.z);
    if (zn !== zoneName) {
      zoneName = zn;
      const el = $('zone');
      el.textContent = zn;
      el.classList.add('flash');
      clearTimeout(zoneTimer);
      zoneTimer = window.setTimeout(() => el.classList.remove('flash'), 1500);
    }

    const remMs = match.rem - (now - matchRemAt);
    const mine = latest.get(myId);
    hud.update({
      hp: me.alive ? myHp : 0, weapon: me.weapon, ammo: me.ammo[me.weapon], reloading: me.reloadTicks > 0,
      fps, ping: Math.round(rtt), remMs: match.ph === 'play' ? remMs : 0, players: latest.size,
      protectedNow: !!mine?.sp && me.alive,
    });
    if (!me.alive && match.ph === 'play' && !royale()) {
      const k = latest.get(killerId);
      hud.deathCountdown(Math.max(0, RESPAWN_MS - (now - deathAt)), k && k.a && killerId !== myId ? k.hp : null);
    }
    hud.scoreboard(input.down('Tab'), latest.values(), myId);
    if (!royale()) hud.scores(match, latest.values(), myId);
    else { $('teamscore').hidden = true; $('ffascore').hidden = true; }
    hud.powerups(mine?.oc ?? 0, mine?.bs ?? 0);
    if (now - liveBoardAt > 250) {
      liveBoardAt = now;
      hud.liveBoard(match, latest.values(), myId, profile?.name ?? '', myClan, profile?.rank ?? 0);
    }
    hud.matchEnd(match.ph === 'end' && !royale(), remMs);
    renderVote();
    if (match.ph === 'end') hud.hideDeath();
    if (input.locked) billboards.update(world.camera, dt);
  } else {
    // Menu idle camera: slow orbit over the city
    const t = now / 1000;
    world.camera.position.set(Math.sin(t * 0.06) * 85, 38, Math.cos(t * 0.06) * 85);
    world.camera.lookAt(0, 0, 0);
    world.followShadow(0, 0);
    vm.group.visible = false;
  }

  shake *= Math.exp(-dt * 6);
  world.camera.getWorldDirection(camDir);
  sfx.setListener(world.camera.position.x, world.camera.position.y, world.camera.position.z, [camDir.x, camDir.y, camDir.z]);
  hud.updateDamageNumbers(world.camera, dt);
  world.royale?.update(dt, royale() ? match.br : undefined, world.camera, now / 1000);
  if (input.down('KeyM') && !mapKeyHeld && royale()) brHud.toggleMap();
  mapKeyHeld = input.down('KeyM');
  world.update(dt);
  world.render();
}

// ------------------------------------------------------------------ menu / settings / pointer lock

const nameInput = $<HTMLInputElement>('name');
try { nameInput.value = localStorage.getItem('strykr.name') ?? ''; } catch { /* private mode */ }

function applySettings() {
  world.setQuality(settings.quality);
  sfx.setVolume(settings.volume);
  hud.setCrosshair(settings.crosshairColor, settings.crosshairGap);
  hud.showStats(settings.showFps);
  input.sens = settings.sens;
  hud.showChat = settings.showChat;
}

const SETTING_KEYS = ['fov', 'sens', 'adsSens', 'crosshairColor', 'crosshairGap', 'quality', 'volume', 'showFps', 'showChat'] as const;
for (const key of SETTING_KEYS) {
  const el = $<HTMLInputElement>(`s-${key}`);
  const label = document.getElementById(`v-${key}`);
  const cur = settings[key];
  if (el.type === 'checkbox') el.checked = cur as boolean;
  else el.value = String(cur);
  const show = () => { if (label) label.textContent = el.value; };
  show();
  el.addEventListener('input', () => {
    const v = el.type === 'checkbox' ? el.checked : el.type === 'range' ? Number(el.value) : el.value;
    (settings as unknown as Record<string, unknown>)[key] = v;
    show();
    saveSettings(settings);
    applySettings();
  });
}
applySettings();

function showMenu() {
  $('menu').hidden = false;
  $('hud').hidden = true;
  $('touch').hidden = true;
  $('play').textContent = joined ? 'RESUME' : 'PLAY';
}

function showProfile(p: Profile) {
  profile = p;
  $('profile').hidden = false;
  $('prof-level').textContent = `LV ${p.level}`;
  $('prof-level').textContent = `${p.clan ? `[${p.clan}] ` : ''}LV ${p.level}`;
  $('prof-stats').textContent = `${p.rank ? `#${p.rank} global · ` : ''}${p.kills} kills · K/D ${(p.kills / Math.max(1, p.deaths)).toFixed(2)} · ${p.wins} wins`;
  if (p.clan) myClan = p.clan;
  $('prof-xp').style.width = `${(p.xp / p.next) * 100}%`;
  renderChallenges(p);
  renderArmory();
}

$('play').addEventListener('click', () => {
  sfx.unlock();
  if (!joined) {
    try { localStorage.setItem('strykr.name', nameInput.value); } catch { /* private mode */ }
    net.send({ t: 'join', name: nameInput.value, token: profileToken(), camo: myCamo, hero: myHero, ...pendingJoin });
    joinedAt = performance.now();
    joined = true;
  }
  $('menu').hidden = true;
  $('hud').hidden = false;
  if (isTouch) {
    input.locked = true;
    $('touch').hidden = false;
    void document.documentElement.requestFullscreen?.().catch(() => { /* optional */ });
  } else {
    Promise.resolve(canvas.requestPointerLock()).catch(() => { /* needs a real click */ });
  }
});

$('pause-btn').addEventListener('click', () => {
  input.locked = false;
  input.releaseAll();
  showMenu();
});

// ---- chat ----
let chatOpen = false;
let teamChat = false;
input.onChatKey = (team) => {
  chatOpen = true;
  teamChat = team;
  input.typing = true;
  input.releaseAll();
  hud.chatOpen(true, team);
};
input.onBoardKey = () => hud.cycleLiveTab();
document.querySelectorAll<HTMLElement>('#liveboard .lb-tabs span').forEach((s) =>
  s.addEventListener('click', () => hud.cycleLiveTab(s.dataset.tab as 'match' | 'global' | 'clans')));
function closeChat() {
  chatOpen = false;
  input.typing = false;
  hud.chatOpen(false);
}
hud.chatInput.addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Escape') { closeChat(); return; }
  if (e.key !== 'Enter') return;
  const text = hud.chatInput.value.trim();
  const cmd = /^\/(mute|unmute)\s+(.+)$/i.exec(text);
  if (cmd) {
    const who = cmd[2].trim().toLowerCase();
    if (cmd[1].toLowerCase() === 'mute') muted.add(who); else muted.delete(who);
    hud.chat('', `${cmd[1].toLowerCase() === 'mute' ? 'Muted' : 'Unmuted'} ${cmd[2].trim()}`, -1, true);
  } else if (text) {
    net.send({ t: 'chat', text, team: teamChat });
  }
  closeChat();
});

// ---- leaderboard ----
let lbTab = 'xp';
async function loadLeaderboard(by: string) {
  lbTab = by;
  document.querySelectorAll<HTMLButtonElement>('#leaderboard-modal .tabs button').forEach((b) => b.classList.toggle('on', b.dataset.by === by));
  const head = document.querySelector('#lb thead')!;
  const body = document.querySelector('#lb tbody')!;
  const cols = by === 'clans' ? ['#', 'Clan', 'Members', 'Kills', 'Wins', 'Score'] : ['#', 'Player', 'LV', 'XP', 'Kills', 'Wins'];
  head.innerHTML = `<tr>${cols.map((c) => `<th>${c}</th>`).join('')}</tr>`;
  try {
    const rows = (await (await fetch(`/api/leaderboard?by=${by}`)).json()) as Record<string, string | number>[];
    body.replaceChildren(...rows.map((r) => {
      const tr = document.createElement('tr');
      const mine = by === 'clans' ? r.tag === myClan : !!profile && r.name === profile.name;
      if (mine) tr.className = 'me';
      const vals = by === 'clans'
        ? [r.rank, `[${r.tag}] ${r.name}`, r.members, r.kills, r.wins, r.score]
        : [r.rank, `${r.clan ? `[${r.clan}] ` : ''}${r.name}`, r.level, Number(r.xp).toLocaleString(), r.kills, r.wins];
      for (const v of vals) {
        const td = document.createElement('td');
        td.textContent = String(v);
        tr.appendChild(td);
      }
      return tr;
    }));
    if (!rows.length) body.innerHTML = '<tr><td colspan="6">No ranked players yet — go play!</td></tr>';
  } catch {
    body.innerHTML = '<tr><td colspan="6">Could not load the leaderboard.</td></tr>';
  }
}
$('open-leaderboard').addEventListener('click', () => { $('leaderboard-modal').hidden = false; void loadLeaderboard(lbTab); });
$('leaderboard-close').addEventListener('click', () => { $('leaderboard-modal').hidden = true; });
document.querySelectorAll<HTMLButtonElement>('#leaderboard-modal .tabs button').forEach((b) =>
  b.addEventListener('click', () => void loadLeaderboard(b.dataset.by!)));

document.addEventListener('pointerlockchange', () => {
  if (isTouch) return;
  input.locked = document.pointerLockElement === canvas;
  if (!input.locked && joined) {
    input.releaseAll();
    if (chatOpen) closeChat();
    showMenu();
  }
});

// ---- clans ----
function clanMsg(text: string, ok: boolean) {
  const el = $('clan-msg');
  el.textContent = text;
  el.className = ok ? 'ok' : 'err';
}
function renderClan(c: ClanInfo | null, error?: string, notice?: string) {
  $('clan-none').hidden = !!c;
  $('clan-mine').hidden = !c;
  if (error) clanMsg(error, false);
  else if (notice) clanMsg(notice, true);
  myClan = c?.tag ?? '';
  if (profile) { profile.clan = myClan; showProfile(profile); }
  if (!c) return;
  const title = $('clan-title');
  title.replaceChildren();
  const b = document.createElement('b');
  b.textContent = `[${c.tag}] `;
  title.append(b, c.name);
  $('clan-rank').textContent = c.rank ? `#${c.rank} clan` : '';
  $('clan-code-val').textContent = c.code;
  $('clan-stats').textContent = `${c.members.length} members · ${c.members.filter((m) => m.online).length} online · ${c.kills} kills · ${c.wins} wins`;
  $('clan-members').replaceChildren(...c.members.map((m) => {
    const li = document.createElement('li');
    const left = document.createElement('span');
    const dot = document.createElement('i');
    dot.className = 'dot' + (m.online ? ' on' : '');
    left.append(dot, `${m.name}${m.owner ? ' ★' : ''}`);
    const right = document.createElement('span');
    right.className = 'muted';
    right.textContent = `LV ${m.level}`;
    li.append(left, right);
    return li;
  }));
}
const clanSend = (action: 'get' | 'create' | 'join' | 'leave', extra: Record<string, string> = {}) =>
  net.send({ t: 'clan', action, token: profileToken(), name: nameInput.value, ...extra });
$('open-clan').addEventListener('click', () => { $('clan-modal').hidden = false; $('clan-msg').textContent = ''; clanSend('get'); });
$('clan-close').addEventListener('click', () => { $('clan-modal').hidden = true; });
$('clan-create').addEventListener('click', () => clanSend('create', {
  tag: $<HTMLInputElement>('clan-tag').value, clanName: $<HTMLInputElement>('clan-name').value,
}));
$('clan-join').addEventListener('click', () => clanSend('join', { code: $<HTMLInputElement>('clan-code').value }));
$('clan-leave').addEventListener('click', () => clanSend('leave'));
$('clan-copy').addEventListener('click', () => {
  void navigator.clipboard?.writeText($('clan-code-val').textContent ?? '').then(() => clanMsg('Invite code copied!', true));
});
clanSend('get'); // learn our clan tag on load

$('open-settings').addEventListener('click', () => { $('settings-modal').hidden = false; });
$('settings-close').addEventListener('click', () => { $('settings-modal').hidden = true; });
$('premium').addEventListener('click', () => { $('premium-modal').hidden = false; });
$('premium-close').addEventListener('click', () => { $('premium-modal').hidden = true; });

void ads.init().then(fillAdSlots);
void billboards.load().then(() => {
  const withLinks = billboards.campaigns.filter((c) => c.clickUrl && /^https:\/\//.test(c.clickUrl));
  const box = $('sponsor-list');
  if (!withLinks.length) return;
  box.hidden = false;
  box.append('Our sponsors: ');
  withLinks.forEach((c, i) => {
    const a = document.createElement('a');
    a.href = c.clickUrl!;
    a.target = '_blank';
    a.rel = 'noopener sponsored';
    a.textContent = c.advertiser;
    box.append(a);
    if (i < withLinks.length - 1) box.append(' · ');
  });
});
// ---- objective (hardpoint / gun game) ----
function renderObjective(hpName: string, hp: MatchInfo['hp']) {
  const el = $('objective');
  if (match.mode === 'hardpoint' && hp) {
    el.hidden = false;
    const next = Math.ceil(hp.next / 1000);
    let cls = '', txt = '';
    if (hp.contested) { cls = 'contest'; txt = 'CONTESTED'; }
    else if (hp.owner < 0) txt = 'NEUTRAL — get in the zone';
    else if (hp.owner === myTeam) { cls = 'cap'; txt = 'YOUR TEAM HOLDS IT'; }
    else { cls = 'enemy'; txt = 'ENEMY HOLDS IT'; }
    el.className = cls;
    el.textContent = `◎ ${hpName} · ${txt} · moves in ${next}s`;
  } else if (match.mode === 'gungame') {
    el.hidden = false;
    el.className = '';
    const k = latest.get(myId)?.k ?? 0;
    const tier = ggTier(k);
    const next = tier < GG_LADDER.length - 1 ? WEAPONS[GG_LADDER[tier + 1]].short : 'WIN';
    el.textContent = `GUN GAME · tier ${tier + 1}/${GG_LADDER.length} · next: ${next} (${2 - (k % 2)} kill${k % 2 ? '' : 's'})`;
  } else el.hidden = true;
}

// ---- end-of-match vote ----
let myVote = -1;
let voteKey = '';
function renderVote() {
  const box = $('vote');
  const v = match.ph === 'end' ? match.vote : null;
  box.hidden = !v || !v.opts.length;
  if (!v) return;
  const key = JSON.stringify(v) + myVote;
  if (key === voteKey) return;
  voteKey = key;
  $('vote-opts').replaceChildren(...v.opts.map((o, i) => {
    const d = document.createElement('div');
    if (i === myVote) d.className = 'mine';
    const b = document.createElement('b');
    b.textContent = `${i + 1}. ${getMap(o.map).name}`;
    const t = document.createElement('i');
    t.textContent = String(v.tally[i] ?? 0);
    const sp = document.createElement('span');
    sp.textContent = MODE_INFO[o.mode].name;
    b.appendChild(t);
    d.append(b, sp);
    d.addEventListener('click', () => castVote(i));
    return d;
  }));
}
function castVote(i: number) {
  if (match.ph !== 'end') return;
  myVote = i;
  net.send({ t: 'vote', i });
  sfx.click();
}
addEventListener('keydown', (e) => {
  if (match.ph !== 'end' || !joined || input.typing) return;
  const n = /^Digit([1-3])$/.exec(e.code);
  if (n) castVote(Number(n[1]) - 1);
});

// ---- rooms: quick play, browser, private rooms, invite links ----
let pendingJoin: { room?: string; royale?: TeamSize; create?: { map: string; mode: 'ffa' | 'tdm' | 'hardpoint' | 'gungame' | 'royale'; bots: boolean; size?: TeamSize } } = {};
const urlRoom = new URLSearchParams(location.search).get('room');
const urlRoyale = Number(new URLSearchParams(location.search).get('royale'));
if (urlRoom) {
  pendingJoin = { room: urlRoom };
  $('play').textContent = `JOIN ROOM ${urlRoom.toUpperCase()}`;
} else if (urlRoyale === 1 || urlRoyale === 2 || urlRoyale === 4) {
  pendingJoin = { royale: urlRoyale };
}
document.querySelectorAll<HTMLButtonElement>('#royale-row button').forEach((b) => b.addEventListener('click', () => {
  const size = Number(b.dataset.size) as TeamSize;
  if (joined) {
    const u = new URL(location.href);
    u.searchParams.delete('room');
    u.searchParams.set('royale', String(size));
    location.href = u.toString();
    return;
  }
  startWith({ royale: size });
}));
function startWith(join: typeof pendingJoin) {
  if (joined) {
    // Already in a room: reload into the new one (keeps things simple and clean)
    const u = new URL(location.href);
    if (join.room) u.searchParams.set('room', join.room); else u.searchParams.delete('room');
    u.searchParams.delete('royale');
    location.href = u.toString();
    return;
  }
  pendingJoin = join;
  $('play').click();
}
function showRoom(r: RoomInfo) {
  const el = $('room-info');
  el.hidden = false;
  el.replaceChildren();
  const left = document.createElement('span');
  if (r.private) {
    const link = `${location.origin}${location.pathname}?room=${r.code}`;
    left.append('Private room ');
    const b = document.createElement('b');
    b.textContent = r.code;
    left.append(b);
    const btn = document.createElement('button');
    btn.className = 'ghost small';
    btn.textContent = 'COPY INVITE LINK';
    btn.addEventListener('click', () => void navigator.clipboard?.writeText(link).then(() => { btn.textContent = 'COPIED!'; }));
    el.append(left, btn);
    hud.chat('', `Private room ${r.code} — invite friends: ${link}`, -1, true);
    history.replaceState(null, '', `?room=${r.code}`);
  } else {
    left.textContent = `${r.name} · ${getMap(r.map).name} · ${MODE_INFO[r.mode].name}${r.size ? ` · ${r.size === 1 ? 'SOLO' : r.size === 2 ? 'DUO' : 'SQUAD'}` : ''}`;
    el.append(left);
  }
}
async function loadRooms() {
  const body = document.querySelector('#rooms-table tbody')!;
  try {
    const rooms = (await (await fetch('/api/rooms')).json()) as RoomInfo[];
    body.replaceChildren(...rooms.map((r) => {
      const tr = document.createElement('tr');
      for (const v of [r.name, getMap(r.map).name, MODE_INFO[r.mode].short, `${r.players}/${r.max}`]) {
        const td = document.createElement('td');
        td.textContent = v;
        tr.appendChild(td);
      }
      const td = document.createElement('td');
      const b = document.createElement('button');
      b.className = 'ghost small';
      b.textContent = r.players >= r.max ? 'FULL' : 'JOIN';
      b.disabled = r.players >= r.max;
      b.addEventListener('click', () => { $('rooms-modal').hidden = true; startWith({ room: r.id }); });
      td.appendChild(b);
      tr.appendChild(td);
      return tr;
    }));
    if (!rooms.length) body.innerHTML = '<tr><td colspan="5">No public rooms yet — press PLAY to start one.</td></tr>';
  } catch {
    body.innerHTML = '<tr><td colspan="5">Could not load rooms.</td></tr>';
  }
}
$('open-rooms').addEventListener('click', () => { $('rooms-modal').hidden = false; void loadRooms(); });
$('rooms-close').addEventListener('click', () => { $('rooms-modal').hidden = true; });
$('room-code-join').addEventListener('click', () => {
  const code = $<HTMLInputElement>('room-code').value.trim();
  if (code) { $('rooms-modal').hidden = true; startWith({ room: code }); }
});
$('open-create').addEventListener('click', () => { $('create-modal').hidden = false; });
$('create-close').addEventListener('click', () => { $('create-modal').hidden = true; });
$('cr-go').addEventListener('click', () => {
  $('create-modal').hidden = true;
  const create = {
    map: $<HTMLSelectElement>('cr-map').value,
    mode: $<HTMLSelectElement>('cr-mode').value as 'ffa' | 'tdm' | 'hardpoint' | 'gungame' | 'royale',
    bots: $<HTMLInputElement>('cr-bots').checked,
    size: Number($<HTMLSelectElement>('cr-size').value) as TeamSize,
  };
  if (joined) { hud.chat('', 'Leave this match first (refresh) to create a private room.', -1, true); return; }
  startWith({ create });
});

// ---- daily challenges ----
function renderChallenges(p: Profile) {
  const box = $('challenges');
  box.hidden = !p.challenges?.length;
  $('ch-list').replaceChildren(...(p.challenges ?? []).map((c) => {
    const d = document.createElement('div');
    d.className = 'ch' + (c.done ? ' done' : '');
    const em = document.createElement('em');
    em.textContent = c.done ? '✓ DONE' : `+${c.xp} XP`;
    const bar = document.createElement('div');
    bar.className = 'bar';
    const fill = document.createElement('div');
    fill.style.width = `${(c.progress / c.goal) * 100}%`;
    bar.appendChild(fill);
    d.append(em, `${c.text} (${c.progress}/${c.goal})`, bar);
    return d;
  }));
}

// ---- armory (weapon camos) ----
let myCamo = 0;
try { myCamo = Number(localStorage.getItem('strykr.camo') ?? 0) || 0; } catch { /* private mode */ }
function applyCamo() {
  const c = CAMOS[myCamo] ?? CAMOS[0];
  setCamo(c.color, c.glow);
}
function renderArmory() {
  const level = profile?.level ?? 1;
  if ((CAMOS[myCamo]?.level ?? 1) > level) { myCamo = 0; applyCamo(); }
  $('camo-grid').replaceChildren(...CAMOS.map((c) => {
    const d = document.createElement('div');
    const locked = level < c.level;
    d.className = (c.id === myCamo ? 'on ' : '') + (locked ? 'locked' : '');
    const sw = document.createElement('div');
    sw.className = 'sw';
    sw.style.background = c.color === null ? 'linear-gradient(135deg,#59648c,#2c3247)' : `#${c.color.toString(16).padStart(6, '0')}`;
    if (c.glow) sw.style.boxShadow = `0 0 12px #${(c.color ?? 0).toString(16).padStart(6, '0')}`;
    const small = document.createElement('small');
    small.textContent = locked ? `🔒 Level ${c.level}` : c.id === myCamo ? 'Equipped' : `Level ${c.level}`;
    d.append(sw, c.name, small);
    d.addEventListener('click', () => {
      if (locked) return;
      myCamo = c.id;
      try { localStorage.setItem('strykr.camo', String(c.id)); } catch { /* private mode */ }
      applyCamo();
      if (joined) net.send({ t: 'camo', id: c.id });
      renderArmory();
    });
    return d;
  }));
}
$('open-armory').addEventListener('click', () => { renderArmory(); $('armory-modal').hidden = false; });
$('armory-close').addEventListener('click', () => { $('armory-modal').hidden = true; });

// ---- adaptive graphics: step quality down if the frame rate stays low ----
let lowFpsTicks = 0;
let joinedAt = 0;
const QUALITY_ORDER = ['ultra', 'high', 'medium', 'low'] as const;
function autoQuality() {
  if (!joined || document.hidden || performance.now() - joinedAt < 12_000) return; // skip shader warm-up
  lowFpsTicks = fps < 38 ? lowFpsTicks + 1 : 0;
  if (lowFpsTicks < 8) return; // ~4 s of low FPS
  lowFpsTicks = 0;
  const i = QUALITY_ORDER.indexOf(settings.quality);
  if (i < 0 || i >= QUALITY_ORDER.length - 1) return;
  settings.quality = QUALITY_ORDER[i + 1];
  saveSettings(settings);
  applySettings();
  ($('s-quality') as HTMLSelectElement).value = settings.quality;
  hud.toast(`Graphics set to ${settings.quality.toUpperCase()} for smoother play`, '#29e3ff');
}

// ---- heroes ----
let myHero = 0;
try { myHero = Math.min(HEROES.length - 1, Math.max(0, Number(localStorage.getItem('strykr.hero') ?? 0) || 0)); } catch { /* private mode */ }
const heroPreview = new HeroPreview($<HTMLCanvasElement>('hero-canvas'));
function applyHero() {
  const h = HEROES[myHero];
  heroPreview.show(myHero);
  $('hero-name').textContent = h.name;
  $('hero-role').textContent = h.role;
  setArmStyle(h.jacket, h.skin);
}
function renderHeroes() {
  const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
  $('hero-grid').replaceChildren(...HEROES.map((h) => {
    const d = document.createElement('div');
    if (h.id === myHero) d.className = 'on';
    const b = document.createElement('b');
    b.textContent = h.name;
    const sm = document.createElement('small');
    sm.textContent = h.role;
    const chips = document.createElement('div');
    chips.className = 'chips';
    for (const c of [hex(h.hair), h.eyes, hex(h.jacket), hex(h.trim)]) {
      const i = document.createElement('i');
      i.style.background = c;
      chips.appendChild(i);
    }
    d.append(b, sm, chips);
    d.addEventListener('click', () => {
      myHero = h.id;
      try { localStorage.setItem('strykr.hero', String(h.id)); } catch { /* private mode */ }
      applyHero();
      if (joined) net.send({ t: 'hero', id: h.id });
      renderHeroes();
    });
    return d;
  }));
}
for (const id of ['open-hero', 'hero-change']) $(id).addEventListener('click', () => { renderHeroes(); $('hero-modal').hidden = false; });
$('hero-close').addEventListener('click', () => { $('hero-modal').hidden = true; });
applyHero();

input.onLook = (dx, dy) => vm.look(dx, dy);
switchMap(DEFAULT_MAP);
applyCamo();
showMenu();
frame();

// Expose a few things for debugging in the console
Object.assign(window, { __game: { get me() { return me; }, get latest() { return latest; }, get match() { return match; }, get rme() { return rme; }, input, billboards, camera: world.camera, world, vm, hud, minimap } });
