// STRYKR Royale HUD: alive/kills, storm timer, armor, inventory, heals, ability cooldown, squad
// panel, interaction prompts, lobby banner, placement screen and the full-screen island map.

import { ABILITIES, ARMOR_MAX, RARITY_COLOR, ZONE_PHASES, itemLabel, itemRarity, type RoyaleInfo, type RoyaleMe } from '../shared/royale.ts';
import type { PlayerState } from '../shared/physics.ts';
import type { SnapPlayer } from '../shared/protocol.ts';
import { WEAPONS } from '../shared/weapons.ts';
import { HEROES } from '../shared/modes.ts';
import type { GroundItem } from './royale.ts';

const el = (tag: string, id: string, parent: HTMLElement, cls = '') => {
  const e = document.createElement(tag);
  e.id = id;
  if (cls) e.className = cls;
  parent.appendChild(e);
  return e;
};
const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export class RoyaleHud {
  root: HTMLElement;
  private alive: HTMLElement;
  private storm: HTMLElement;
  private armor: HTMLElement;
  private armorFill: HTMLElement;
  private slots: HTMLElement;
  private meds: HTMLElement;
  private ability: HTMLElement;
  private squad: HTMLElement;
  private use: HTMLElement;
  private prompt: HTMLElement;
  private banner: HTMLElement;
  private place: HTMLElement;
  private spec: HTMLElement;
  private downed: HTMLElement;
  mapCanvas: HTMLCanvasElement;
  private mapWrap: HTMLElement;
  private last = '';
  mapOpen = false;

  constructor(hud: HTMLElement) {
    this.root = el('div', 'br-hud', hud);
    this.alive = el('div', 'br-alive', this.root);
    this.storm = el('div', 'br-storm', this.root);
    this.armor = el('div', 'br-armor', this.root);
    this.armorFill = el('div', 'br-armor-fill', el('div', 'br-armor-bar', this.armor));
    el('span', 'br-armor-num', this.armor);
    this.slots = el('div', 'br-slots', this.root);
    this.meds = el('div', 'br-meds', this.root);
    this.ability = el('div', 'br-ability', this.root);
    this.squad = el('div', 'br-squad', this.root);
    this.use = el('div', 'br-use', this.root);
    this.prompt = el('div', 'br-prompt', this.root);
    this.banner = el('div', 'br-banner', this.root);
    this.spec = el('div', 'br-spec', this.root);
    this.downed = el('div', 'br-downed', this.root);
    this.place = el('div', 'br-place', document.body);
    this.place.hidden = true;
    this.mapWrap = el('div', 'br-map', document.body);
    this.mapWrap.hidden = true;
    this.mapCanvas = el('canvas', 'br-map-canvas', this.mapWrap) as HTMLCanvasElement;
    el('div', 'br-map-help', this.mapWrap).textContent = 'M to close';
    this.show(false);
  }

  show(on: boolean) {
    this.root.hidden = !on;
    if (!on) { this.place.hidden = true; this.toggleMap(false); }
    document.body.classList.toggle('royale', on);
  }

  toggleMap(open = !this.mapOpen) {
    this.mapOpen = open;
    this.mapWrap.hidden = !open;
    if (open) {
      const s = Math.min(innerWidth, innerHeight) * 0.9;
      this.mapCanvas.width = this.mapCanvas.height = Math.round(s);
    }
  }

  update(o: {
    phase: 'lobby' | 'play' | 'end'; rem: number; info: RoyaleInfo | undefined; me: PlayerState | null; rv: RoyaleMe | null;
    hp: number; hero: number; mates: SnapPlayer[]; focus: GroundItem | null; reviveName: string; spectating: string;
    zoneOut: boolean;
  }) {
    const { info, me, rv } = o;
    // ---- top: alive + storm
    if (info && o.phase !== 'lobby') {
      this.alive.innerHTML = `<b>${info.alive}</b><span>ALIVE</span><b>${rv?.kills ?? 0}</b><span>KILLS</span>${info.size > 1 ? `<b>${info.teams}</b><span>${info.size === 2 ? 'DUOS' : 'SQUADS'}</span>` : ''}`;
      const z = info.zone;
      const final = z.ph >= ZONE_PHASES.length;
      this.storm.className = z.shrinking ? 'closing' : '';
      this.storm.textContent = final ? '⚡ FINAL STORM' : z.shrinking ? `⚡ STORM CLOSING · ${mmss(z.next)}` : `⚡ STORM MOVES IN ${mmss(z.next)} · PHASE ${z.ph + 1}`;
      this.storm.classList.toggle('out', o.zoneOut);
    } else {
      this.alive.innerHTML = '';
      this.storm.textContent = '';
    }
    // ---- lobby banner / plane prompt
    if (o.phase === 'lobby') {
      this.banner.hidden = false;
      this.banner.innerHTML = o.rem > 0
        ? `<b>WARM-UP</b><span>Plane leaves in <em>${mmss(o.rem)}</em> · bots fill the lobby</span>`
        : '<b>WAITING FOR PLAYERS</b>';
    } else this.banner.hidden = true;

    const alive = !!me?.alive && !rv?.placed && o.phase !== 'end';
    // ---- armor
    const tier = rv?.tier ?? 0;
    this.armor.hidden = !alive || o.phase === 'lobby';
    if (tier > 0) {
      this.armorFill.style.width = `${((rv?.armor ?? 0) / ARMOR_MAX[tier]) * 100}%`;
      this.armorFill.style.background = RARITY_COLOR[tier + 1];
      (this.armor.lastChild as HTMLElement).textContent = `T${tier} ${rv?.armor ?? 0}`;
    } else {
      this.armorFill.style.width = '0%';
      (this.armor.lastChild as HTMLElement).textContent = 'NO ARMOR';
    }

    // ---- inventory slots
    if (me && me.slots.length) {
      const key = JSON.stringify([me.slots, me.slot, me.ammo, me.reserve, rv?.bandage, rv?.medkit, rv?.plate, o.phase]);
      if (key !== this.last) {
        this.last = key;
        this.slots.replaceChildren(...me.slots.map((w, i) => {
          const d = document.createElement('div');
          d.className = (i === me.slot ? 'on ' : '') + (w < 0 ? 'empty' : '');
          if (w < 0) d.innerHTML = `<small>${i + 1}</small><span>EMPTY</span>`;
          else {
            const r = itemRarity('weapon', w);
            d.style.borderColor = RARITY_COLOR[r];
            d.innerHTML = `<small>${i + 1}</small><span>${WEAPONS[w].name}</span><em>${me.ammo[w]}<i>/${me.reserve[w] ?? 0}</i></em>`;
          }
          return d;
        }));
        this.meds.innerHTML = o.phase === 'lobby' ? '' :
          `<span><kbd>H</kbd>🩹 ${rv?.bandage ?? 0}</span><span>✚ ${rv?.medkit ?? 0}</span><span><kbd>B</kbd>▣ ${rv?.plate ?? 0}</span>`;
      }
    }
    this.slots.hidden = this.meds.hidden = !alive;

    // ---- ability
    const ab = ABILITIES[o.hero] ?? ABILITIES[0];
    const cd = rv?.abil ?? 0;
    this.ability.hidden = !alive;
    this.ability.className = cd > 0 ? 'cd' : 'ready';
    this.ability.innerHTML = `<kbd>E</kbd><b>${ab.name}</b><span>${cd > 0 ? `${Math.ceil(cd / 1000)}s` : 'READY'}</span><i style="width:${cd > 0 ? 100 - (cd / (ab.cooldown * 1000)) * 100 : 100}%"></i>`;

    // ---- squad
    if (info && info.size > 1 && o.phase !== 'lobby') {
      this.squad.hidden = false;
      this.squad.replaceChildren(...o.mates.map((m) => {
        const d = document.createElement('div');
        const state = !m.a ? 'out' : m.dn ? 'down' : m.dp ? 'air' : '';
        d.className = state;
        const hp = m.a ? (m.dn ? m.hp : m.hp) : 0;
        d.innerHTML = `<b>${m.n.replace('[BOT] ', '')}</b><span>${HEROES[m.hr]?.name ?? ''}</span>` +
          `<div class="bar"><i style="width:${hp}%"></i></div><div class="bar ar"><i style="width:${m.at ? ((m.ar ?? 0) / ARMOR_MAX[m.at]) * 100 : 0}%"></i></div>` +
          (state === 'down' ? '<em>KNOCKED</em>' : state === 'out' ? '<em>OUT</em>' : state === 'air' ? '<em>DROPPING</em>' : '');
        return d;
      }));
    } else this.squad.hidden = true;

    // ---- use / revive progress
    if (rv?.use && alive) {
      this.use.hidden = false;
      const name = rv.use.k === 'revive' ? `REVIVING ${o.reviveName}` : rv.use.k === 'plate' ? 'REPAIRING ARMOR' : `USING ${rv.use.k.toUpperCase()}`;
      this.use.innerHTML = `<span>${name} · ${(rv.use.rem / 1000).toFixed(1)}s</span><i style="width:${(1 - rv.use.rem / rv.use.total) * 100}%"></i>`;
    } else this.use.hidden = true;

    // ---- prompts
    let prompt = '';
    if (me?.alive && me.drop === 1) prompt = '<kbd>SPACE</kbd> JUMP OUT · <kbd>M</kbd> MAP';
    else if (me?.alive && me.drop === 2) prompt = 'Look down to dive faster · <kbd>SPACE</kbd> OPEN PARACHUTE';
    else if (me?.alive && me.drop === 3) prompt = 'Steer with <kbd>WASD</kbd>';
    else if (me?.alive && !me.downed && o.reviveName && !rv?.use) prompt = `<kbd>F</kbd> HOLD TO REVIVE ${o.reviveName}`;
    else if (me?.alive && !me.downed && o.focus && o.phase === 'play') {
      const f = o.focus;
      const col = RARITY_COLOR[itemRarity(f.kind, f.w)];
      const auto = f.kind !== 'weapon' || me.slots.includes(-1);
      prompt = `<span style="color:${col}">${itemLabel(f.kind, f.w, f.n)}</span> · ${auto ? 'walk over to pick up' : `<kbd>F</kbd> SWAP`}`;
    }
    this.prompt.innerHTML = prompt;
    this.prompt.hidden = !prompt;

    // ---- downed / spectating
    this.downed.hidden = !(me?.alive && me.downed);
    if (me?.downed) this.downed.innerHTML = `<b>KNOCKED DOWN</b><span>Crawl to cover — a squadmate can revive you · bleeding out ${Math.ceil(o.hp / 4)}s</span>`;
    this.spec.hidden = !o.spectating;
    if (o.spectating) this.spec.innerHTML = `SPECTATING <b>${o.spectating}</b>`;
  }

  showPlacement(p: { place: number; of: number; kills: number; win: boolean; squad: { n: string; k: number; dmg: number }[] }, size: number) {
    this.place.hidden = false;
    const title = p.win ? 'WINNER WINNER!' : size === 1 ? 'ELIMINATED' : size === 2 ? 'DUO ELIMINATED' : 'SQUAD ELIMINATED';
    this.place.className = p.win ? 'win' : '';
    this.place.innerHTML = `
      <div class="pl-rank">#${p.place}<small>/${p.of}</small></div>
      <div class="pl-title">${title}</div>
      <table><thead><tr><th>Player</th><th>Kills</th><th>Damage</th></tr></thead><tbody>
      ${p.squad.map((s) => `<tr><td>${s.n.replace(/</g, '&lt;')}</td><td>${s.k}</td><td>${s.dmg}</td></tr>`).join('')}
      </tbody></table>
      <div class="pl-next">Spectating your squad… next drop starts automatically</div>`;
  }
  hidePlacement() { this.place.hidden = true; }
}
