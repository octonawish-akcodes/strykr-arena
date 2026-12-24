import * as THREE from 'three';
import { TEAM_NAMES, type BoardClan, type BoardPlayer, type MatchInfo, type PlayerSummary, type SnapPlayer } from '../shared/protocol.ts';
import { MAX_HP } from '../shared/constants.ts';
import { WEAPONS } from '../shared/weapons.ts';
import { MODE_INFO } from '../shared/modes.ts';
import type { Vec3 } from '../shared/map.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const weaponName = (w: number, short = false) => (w === 99 ? 'BARREL' : w === 98 ? 'STORM' : (short ? WEAPONS[w]?.short : WEAPONS[w]?.name) ?? '?');

interface DmgNum { el: HTMLSpanElement; pos: THREE.Vector3; t: number; drift: number }

export class Hud {
  root = $('hud');
  private hit = $('hitmarker');
  private vignette = $('vignette');
  private dmgInd = $('dmg-indicator');
  private stats = $('stats');
  private timerEl = $('timer');
  private feed = $('killfeed');
  private hpFill = $('health-fill');
  private hpNum = $('health-num');
  private ammoNum = $('ammo-num');
  private ammoMax = $('ammo-max');
  private weaponName = $('weapon-name');
  private weaponsBar = $('weapons');
  private reloadEl = $('reloading');
  private streakEl = $('streak');
  private death = $('death');
  private deathBy = $('death-by');
  private deathDetail = $('death-detail');
  private deathTimer = $('death-timer');
  private board = $('scoreboard');
  private boardBody = this.board.querySelector('tbody')!;
  private endEl = $('match-end');
  private endWinner = $('end-winner');
  private endNext = $('end-next');
  private summaryBody = $('summary').querySelector('tbody')!;
  private crosshair = $('crosshair');
  private scope = $('scope');
  private protect = $('protect');
  private dmgLayer = $('dmgnums');
  private nums: DmgNum[] = [];
  private hitTimer = 0;
  private streakTimer = 0;
  private lastHp = -1;
  private lastWeapon = -1;
  private v = new THREE.Vector3();
  private teamEl = $('teamscore');
  private ffaEl = $('ffascore');
  private powerEl = $('powerups');
  private xpFeed = $('xpfeed');
  private levelEl = $('levelup');
  private toastEl = $('toast');
  private toastTimer = 0;
  private chatBox = $('chat');
  private chatLog = $('chat-log');
  chatInput = $<HTMLInputElement>('chat-input');
  showChat = true;
  private teamFeedEl = $('teamfeed');
  private liveEl = $('liveboard');
  private lbBody = $('lb-body');
  private lbFoot = $('lb-foot');
  liveTab: 'match' | 'global' | 'clans' | 'hidden' = 'match';
  private globalBoard: { players: BoardPlayer[]; clans: BoardClan[]; online: number } = { players: [], clans: [], online: 0 };
  private lbLast = '';

  constructor() {
    this.weaponsBar.replaceChildren(...WEAPONS.map((w, i) => {
      const d = document.createElement('div');
      d.textContent = `${i + 1} ${w.short}`;
      return d;
    }));
  }

  setCrosshair(color: string, gapPx: number) {
    this.crosshair.style.setProperty('--cc', color);
    this.crosshair.dataset.base = String(gapPx);
  }

  /** Dynamic crosshair: gap grows with the current weapon spread. */
  crosshairState(spreadPx: number, hidden: boolean, scoped: boolean) {
    const base = Number(this.crosshair.dataset.base ?? 5);
    this.crosshair.style.setProperty('--gap', `${Math.round(base + spreadPx)}px`);
    this.crosshair.classList.toggle('hidden', hidden);
    this.scope.classList.toggle('on', scoped);
  }

  showStats(on: boolean) { this.stats.hidden = !on; }

  hitmarker(head: boolean, kill: boolean) {
    this.hit.className = 'show' + (head ? ' head' : '') + (kill ? ' kill' : '');
    clearTimeout(this.hitTimer);
    this.hitTimer = window.setTimeout(() => this.hit.classList.remove('show'), 90);
  }

  damageNumber(at: Vec3, dmg: number, head: boolean) {
    const el = document.createElement('span');
    el.textContent = String(dmg);
    if (head) el.className = 'hs';
    this.dmgLayer.appendChild(el);
    this.nums.push({ el, pos: new THREE.Vector3(...at), t: 0, drift: (Math.random() - 0.5) * 30 });
  }

  updateDamageNumbers(camera: THREE.Camera, dt: number) {
    for (let i = this.nums.length - 1; i >= 0; i--) {
      const n = this.nums[i];
      n.t += dt;
      if (n.t > 0.8) { n.el.remove(); this.nums.splice(i, 1); continue; }
      const p = this.v.copy(n.pos).project(camera);
      if (p.z > 1) { n.el.style.opacity = '0'; continue; }
      const x = (p.x * 0.5 + 0.5) * innerWidth + n.drift * n.t;
      const y = (-p.y * 0.5 + 0.5) * innerHeight - n.t * 60;
      n.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${1 + Math.max(0, 0.3 - n.t)})`;
      n.el.style.left = '0'; n.el.style.top = '0';
      n.el.style.opacity = String(Math.min(1, (0.8 - n.t) * 4));
    }
  }

  damaged(relAngle: number) {
    this.vignette.style.transition = 'none';
    this.vignette.style.opacity = '1';
    this.dmgInd.style.transition = 'none';
    this.dmgInd.style.opacity = '1';
    this.dmgInd.style.transform = `rotate(${(-relAngle * 180) / Math.PI}deg)`;
    requestAnimationFrame(() => {
      this.vignette.style.transition = 'opacity 0.5s';
      this.vignette.style.opacity = '0';
      this.dmgInd.style.transition = 'opacity 0.9s';
      this.dmgInd.style.opacity = '0';
    });
  }

  killfeed(killer: string, victim: string, head: boolean, weapon: number, involvesMe: boolean, ktm = -1, vtm = -1) {
    const el = document.createElement('div');
    if (involvesMe) el.className = 'me';
    el.innerHTML = '<b></b> <span></span> <b></b>';
    const [a, b] = el.querySelectorAll('b');
    const mid = el.querySelector('span')!;
    a.textContent = killer;
    b.textContent = victim;
    if (ktm >= 0) a.className = `t${ktm}`;
    if (vtm >= 0) b.className = `t${vtm}`;
    mid.textContent = `[${weaponName(weapon, true)}${head ? ' ⌖' : ''}]`;
    if (head) mid.className = 'hs';
    this.feed.prepend(el);
    while (this.feed.children.length > 5) this.feed.lastChild!.remove();
    setTimeout(() => el.remove(), 6000);
  }

  streak(text: string) {
    this.streakEl.textContent = text;
    this.streakEl.classList.add('show');
    clearTimeout(this.streakTimer);
    this.streakTimer = window.setTimeout(() => this.streakEl.classList.remove('show'), 1200);
  }

  showDeath(by: string, weapon: number, dist: number, head: boolean) {
    this.deathBy.textContent = `by ${by}`;
    this.deathDetail.textContent = by === 'the void' ? '' : `${weaponName(weapon)} · ${dist} m${head ? ' · HEADSHOT' : ''}`;
    this.death.hidden = false;
  }
  hideDeath() { this.death.hidden = true; }
  deathCountdown(ms: number, killerHp: number | null) {
    this.deathTimer.textContent = `Respawning in ${Math.ceil(ms / 1000)}…` + (killerHp !== null ? ` · killer has ${killerHp} HP` : '');
  }

  update(o: {
    hp: number; weapon: number; ammo: number; reloading: boolean; fps: number; ping: number; remMs: number;
    players: number; protectedNow: boolean;
  }) {
    const hp = Math.round(o.hp);
    if (hp !== this.lastHp) {
      this.hpFill.style.width = `${(hp / MAX_HP) * 100}%`;
      this.hpFill.classList.toggle('low', hp <= 35);
      this.hpNum.textContent = String(hp);
      this.lastHp = hp;
    }
    if (o.weapon !== this.lastWeapon) {
      const w = WEAPONS[o.weapon];
      this.weaponName.textContent = w.name;
      this.ammoMax.textContent = `/ ${w.magSize}`;
      [...this.weaponsBar.children].forEach((c, i) => c.classList.toggle('on', i === o.weapon));
      this.lastWeapon = o.weapon;
    }
    this.ammoNum.textContent = String(o.ammo);
    this.reloadEl.classList.toggle('on', o.reloading);
    this.protect.hidden = !o.protectedNow;
    this.stats.textContent = `${o.fps} FPS · ${o.ping} ms · ${o.players} players`;
    const s = Math.max(0, Math.ceil(o.remMs / 1000));
    this.timerEl.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  scoreboard(show: boolean, players: Iterable<SnapPlayer>, myId: number) {
    this.board.hidden = !show;
    if (!show) return;
    const rows = [...players].sort((a, b) => (a.tm - b.tm) || b.k - a.k || a.d - b.d);
    this.boardBody.replaceChildren(
      ...rows.map((p, i) => {
        const tr = document.createElement('tr');
        tr.className = (p.id === myId ? 'me ' : '') + (p.tm >= 0 ? `team${p.tm}` : '');
        for (const v of [i + 1, p.lv ? `${p.n}  ·${p.lv}` : p.n, p.k, p.d]) {
          const td = document.createElement('td');
          td.textContent = String(v);
          tr.appendChild(td);
        }
        return tr;
      }),
    );
  }

  summary(mvp: string, players: PlayerSummary[], myId: number, mode: string = 'ffa', ts: [number, number] = [0, 0]) {
    this.summaryBody.replaceChildren(...players.slice(0, 10).map((p, i) => {
      const tr = document.createElement('tr');
      tr.className = (p.id === myId ? 'me ' : '') + (i === 0 ? 'mvp' : '');
      for (const v of [p.n, p.k, p.d, `${Math.round(p.acc * 100)}%`, p.hs, `${p.long} m`, p.dmg]) {
        const td = document.createElement('td');
        td.textContent = String(v);
        tr.appendChild(td);
      }
      return tr;
    }));
    const result = mode === 'tdm' || mode === 'hardpoint'
      ? (ts[0] === ts[1] ? `DRAW ${ts[0]}–${ts[1]}` : `TEAM ${TEAM_NAMES[ts[0] > ts[1] ? 0 : 1]} WINS ${Math.max(...ts)}–${Math.min(...ts)}`) + ' · '
      : '';
    this.endWinner.textContent = result + (mvp ? `MVP: ${mvp}` : '');
  }

  scores(m: MatchInfo, players: Iterable<SnapPlayer>, myId: number) {
    const tdm = MODE_INFO[m.mode].teams;
    this.teamEl.hidden = !tdm;
    this.ffaEl.hidden = tdm;
    if (tdm) {
      $('ts0').textContent = String(m.ts[0]);
      $('ts1').textContent = String(m.ts[1]);
      $('tslim').textContent = `${MODE_INFO[m.mode].short} · ${m.limit}`;
      const mine = [...players].find((p) => p.id === myId)?.tm ?? -1;
      this.teamEl.className = mine >= 0 ? `mine${mine}` : '';
    } else {
      let leader: SnapPlayer | null = null, me: SnapPlayer | null = null;
      for (const p of players) { if (!leader || p.k > leader.k) leader = p; if (p.id === myId) me = p; }
      this.ffaEl.innerHTML = '';
      const add = (label: string, val: string) => { const b = document.createElement('b'); b.textContent = val; this.ffaEl.append(label, b, '  '); };
      add(`${MODE_INFO[m.mode].short} · first to `, String(m.limit));
      if (leader) add(' · Leader ', `${leader.n} ${leader.k}`);
      if (me) add(' · You ', String(me.k));
    }
  }

  powerups(oc: number, bs: number) {
    const parts: string[] = [];
    if (oc > 0) parts.push(`<div class="oc">OVERCHARGE ${oc}s</div>`);
    if (bs > 0) parts.push(`<div class="bs">SPEED ${bs}s</div>`);
    const html = parts.join('');
    if (this.powerEl.innerHTML !== html) this.powerEl.innerHTML = html;
  }

  xp(amount: number, reason: string) {
    const el = document.createElement('div');
    el.textContent = `+${amount} XP`;
    const s = document.createElement('span');
    s.textContent = reason;
    el.appendChild(s);
    this.xpFeed.appendChild(el);
    while (this.xpFeed.children.length > 4) this.xpFeed.firstChild!.remove();
    setTimeout(() => el.remove(), 1700);
  }

  levelUp(level: number) {
    this.levelEl.hidden = false;
    this.levelEl.textContent = `LEVEL UP · ${level}`;
    this.levelEl.style.animation = 'none';
    void this.levelEl.offsetWidth;
    this.levelEl.style.animation = '';
    setTimeout(() => { this.levelEl.hidden = true; }, 2600);
  }

  toast(text: string, color: string) {
    this.toastEl.textContent = text;
    this.toastEl.style.color = color;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), 1400);
  }

  chat(name: string, text: string, team: number, system = false, teamOnly = false, clan = '') {
    if (!system && !this.showChat) return;
    const el = document.createElement('div');
    if (system) {
      el.className = 'sys';
      el.textContent = text;
    } else {
      if (teamOnly) {
        const t = document.createElement('span');
        t.className = 'team';
        t.textContent = '[TEAM]';
        el.append(t);
      }
      const b = document.createElement('b');
      b.textContent = (clan ? `[${clan}] ` : '') + name;
      b.style.color = team === 0 ? '#ffd400' : team === 1 ? '#29e3ff' : '#c9d2f0';
      el.append(b, text);
    }
    this.chatLog.appendChild(el);
    while (this.chatLog.children.length > 8) this.chatLog.firstChild!.remove();
    setTimeout(() => el.classList.add('old'), 9000);
  }

  chatOpen(open: boolean, teamOnly = false) {
    this.chatBox.classList.toggle('open', open);
    this.chatBox.classList.toggle('teammode', open && teamOnly);
    this.chatInput.placeholder = teamOnly ? 'Team chat… (Enter to send, Esc to cancel)' : 'Say something… (Enter to send, Esc to cancel)';
    this.chatInput.hidden = !open;
    if (open) { this.chatInput.value = ''; this.chatInput.focus(); } else this.chatInput.blur();
  }

  /** Team alert: kind 'up' (teammate scored), 'down' (teammate went down), 'info'. */
  teamAlert(kind: 'up' | 'down' | 'info', parts: (string | { b: string })[]) {
    const el = document.createElement('div');
    el.className = kind;
    el.append(kind === 'up' ? '▲ ' : kind === 'down' ? '▼ ' : '◆ ');
    for (const p of parts) {
      if (typeof p === 'string') el.append(p);
      else { const b = document.createElement('b'); b.textContent = p.b; el.append(b); }
    }
    this.teamFeedEl.prepend(el);
    while (this.teamFeedEl.children.length > 4) this.teamFeedEl.lastChild!.remove();
    setTimeout(() => el.classList.add('fade'), 5000);
    setTimeout(() => el.remove(), 5700);
  }

  setBoard(b: { players: BoardPlayer[]; clans: BoardClan[]; online: number }) {
    this.globalBoard = b;
    this.lbLast = '';
  }

  cycleLiveTab(to?: 'match' | 'global' | 'clans') {
    const order = ['match', 'global', 'clans', 'hidden'] as const;
    this.liveTab = to ?? order[(order.indexOf(this.liveTab) + 1) % order.length];
    this.liveEl.classList.toggle('hidden', this.liveTab === 'hidden');
    this.liveEl.querySelectorAll<HTMLElement>('.lb-tabs span').forEach((s) => s.classList.toggle('on', s.dataset.tab === this.liveTab));
    this.lbLast = '';
  }

  /** Re-render the live leaderboard panel (cheap: skips if nothing changed). */
  liveBoard(m: MatchInfo, players: Iterable<SnapPlayer>, myId: number, myName: string, myClan: string, myRank: number) {
    if (this.liveTab === 'hidden') return;
    const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
    const tag = (c: string) => (c ? `<span class="tag">[${esc(c)}]</span>` : '');
    let html = '', foot = '';
    if (this.liveTab === 'match') {
      const list = [...players].sort((a, b) => b.k - a.k || a.d - b.d);
      if (MODE_INFO[m.mode].teams) html += `<div class="hdr"><span style="color:#ffd400">VOLT ${m.ts[0]}</span><span style="color:#29e3ff">${m.ts[1]} SURGE</span></div>`;
      const top = list.slice(0, 6);
      const meIdx = list.findIndex((p) => p.id === myId);
      if (meIdx >= 6) top.push(list[meIdx]);
      html += top.map((p) => {
        const cls = ['r', p.id === myId ? 'me' : myClan && p.cl === myClan ? 'mate' : '', p.tm >= 0 ? `t${p.tm}` : ''].join(' ');
        return `<div class="${cls}"><span>${list.indexOf(p) + 1}</span><span class="n">${tag(p.cl)}${esc(p.n)}</span><span class="s">${p.k} / ${p.d}</span></div>`;
      }).join('');
      foot = `${MODE_INFO[m.mode].name} · first to ${m.limit}`;
    } else if (this.liveTab === 'global') {
      html = this.globalBoard.players.map((p) => {
        const cls = ['r', p.name === myName ? 'me' : myClan && p.clan === myClan ? 'mate' : ''].join(' ');
        return `<div class="${cls}"><span>${p.rank}</span><span class="n">${tag(p.clan)}${esc(p.name)} <span style="color:#8a93b2">·${p.level}</span></span><span class="s">${p.xp.toLocaleString()}</span></div>`;
      }).join('') || '<div class="r"><span></span><span>No ranked players yet</span><span></span></div>';
      foot = `${myRank ? `You: #${myRank} global · ` : ''}${this.globalBoard.online} online now`;
    } else {
      html = this.globalBoard.clans.map((c) => {
        const cls = ['r', c.tag === myClan ? 'me' : ''].join(' ');
        return `<div class="${cls}"><span>${c.rank}</span><span class="n">${tag(c.tag)}${esc(c.name)}</span><span class="s">${c.score}</span></div>`;
      }).join('') || '<div class="r"><span></span><span>No clans yet — create one!</span><span></span></div>';
      foot = myClan ? `Your clan: [${myClan}]` : 'Create a clan from the menu';
    }
    const key = html + foot;
    if (key === this.lbLast) return;
    this.lbLast = key;
    this.lbBody.innerHTML = html;
    this.lbFoot.textContent = foot;
  }

  matchEnd(show: boolean, remMs = 0) {
    this.endEl.hidden = !show;
    if (show) this.endNext.textContent = `Next match in ${Math.ceil(remMs / 1000)}…`;
  }
}
