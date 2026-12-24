// Unified input: keyboard + mouse, touch (virtual stick + look drag + buttons), gamepad.
import { WEAPONS } from '../shared/weapons.ts';

export const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

export class InputState {
  keys = new Set<string>();
  mouseL = false;
  mouseR = false;
  yaw = 0;
  pitch = 0;
  sens = 1;
  /** Multiplied into sensitivity (lower while aiming down sights). */
  sensScale = 1;
  /** True while actively playing (pointer locked on desktop, or in-game on touch). */
  locked = false;
  typing = false;
  weapon = 0;
  lastWeapon = 2;
  onChatKey: ((team: boolean) => void) | null = null;
  onBoardKey: (() => void) | null = null;
  onLook: ((dx: number, dy: number) => void) | null = null;

  // touch state
  private tMove = { x: 0, y: 0 };
  private tButtons = new Set<string>();
  // gamepad state
  private gMove = { x: 0, y: 0 };
  private gButtons = new Set<string>();
  private gPrev = new Set<number>();

  constructor() {
    addEventListener('keydown', (e) => {
      if (!this.locked || this.typing) return;
      if (e.code === 'Tab' || e.code === 'Space') e.preventDefault();
      if (e.code === 'Enter' || e.code === 'KeyT') { e.preventDefault(); this.onChatKey?.(false); return; }
      if (e.code === 'KeyY') { e.preventDefault(); this.onChatKey?.(true); return; }
      if (e.code === 'KeyL') { this.onBoardKey?.(); return; }
      this.keys.add(e.code);
      const n = /^Digit([1-9])$/.exec(e.code);
      if (n && Number(n[1]) <= WEAPONS.length) this.select(Number(n[1]) - 1);
      if (e.code === 'KeyQ') this.select(this.lastWeapon);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.releaseAll());
    addEventListener('mousemove', (e) => {
      if (!this.locked || isTouch) return;
      this.look(e.movementX, e.movementY);
    });
    addEventListener('mousedown', (e) => {
      if (!this.locked || isTouch) return;
      if (e.button === 0) this.mouseL = true;
      if (e.button === 2) this.mouseR = true;
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseL = false;
      if (e.button === 2) this.mouseR = false;
    });
    addEventListener('wheel', (e) => {
      if (!this.locked) return;
      this.cycle(e.deltaY > 0 ? 1 : -1);
    }, { passive: true });
    addEventListener('contextmenu', (e) => e.preventDefault());
    if (isTouch) this.setupTouch();
  }

  releaseAll() {
    this.keys.clear();
    this.mouseL = this.mouseR = false;
    this.tButtons.clear();
    this.tMove.x = this.tMove.y = 0;
  }

  private look(dx: number, dy: number, mul = 1) {
    const k = 0.0022 * this.sens * this.sensScale * mul;
    this.onLook?.(dx * mul, dy * mul);
    this.yaw -= dx * k;
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - dy * k));
  }

  select(w: number) {
    if (w === this.weapon) return;
    this.lastWeapon = this.weapon;
    this.weapon = w;
  }

  cycle(dir: number) {
    const n = WEAPONS.length;
    this.select((this.weapon + dir + n) % n);
  }

  down(...codes: string[]) {
    return codes.some((c) => this.keys.has(c));
  }

  // ---- unified actions -------------------------------------------------
  private axis(kbPos: string, kbNeg: string, t: number, g: number) {
    const v = (this.down(kbPos) ? 1 : 0) - (this.down(kbNeg) ? 1 : 0) + t + g;
    return v > 0.35 ? 1 : v < -0.35 ? -1 : 0;
  }
  fwd() { return this.axis('KeyW', 'KeyS', -this.tMove.y, -this.gMove.y); }
  right() { return this.axis('KeyD', 'KeyA', this.tMove.x, this.gMove.x); }
  jump() { return this.down('Space') || this.tButtons.has('jump') || this.gButtons.has('jump'); }
  crouch() { return this.down('ShiftLeft', 'KeyC', 'ControlLeft') || this.tButtons.has('crouch') || this.gButtons.has('crouch'); }
  fire() { return this.mouseL || this.tButtons.has('fire') || this.gButtons.has('fire'); }
  aim() { return this.mouseR || this.tButtons.has('aim') || this.gButtons.has('aim'); }
  reload() { return this.down('KeyR') || this.tButtons.has('reload') || this.gButtons.has('reload'); }

  // ---- gamepad (standard mapping) ---------------------------------------
  pollGamepad(dt: number) {
    const pad = navigator.getGamepads?.().find((p) => p && p.connected);
    this.gButtons.clear();
    this.gMove.x = this.gMove.y = 0;
    if (!pad || !this.locked) return;
    const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
    this.gMove.x = dz(pad.axes[0] ?? 0);
    this.gMove.y = dz(pad.axes[1] ?? 0);
    const lx = dz(pad.axes[2] ?? 0), ly = dz(pad.axes[3] ?? 0);
    // Right stick: rate-based look with a little acceleration curve
    this.look(Math.sign(lx) * lx * lx * 900 * dt, Math.sign(ly) * ly * ly * 600 * dt);
    const pressed = (i: number) => !!pad.buttons[i]?.pressed;
    const edge = (i: number) => pressed(i) && !this.gPrev.has(i);
    if (pressed(7)) this.gButtons.add('fire');
    if (pressed(6)) this.gButtons.add('aim');
    if (pressed(0)) this.gButtons.add('jump');
    if (pressed(1) || pressed(11)) this.gButtons.add('crouch');
    if (pressed(2)) this.gButtons.add('reload');
    if (edge(3) || edge(5)) this.cycle(1);
    if (edge(4)) this.cycle(-1);
    this.gPrev = new Set(pad.buttons.map((b, i) => (b.pressed ? i : -1)).filter((i) => i >= 0));
  }

  // ---- touch -------------------------------------------------------------
  private setupTouch() {
    const root = document.getElementById('touch')!;
    const stick = document.getElementById('stick')!;
    const knob = document.getElementById('knob')!;
    let stickId: number | null = null, lookId: number | null = null;
    let sx = 0, sy = 0, lx = 0, ly = 0;
    const R = 55;
    root.addEventListener('touchstart', (e) => {
      if (!this.locked) return;
      for (const t of Array.from(e.changedTouches)) {
        const btn = (t.target as HTMLElement).closest<HTMLElement>('[data-btn]');
        if (btn) {
          const b = btn.dataset.btn!;
          if (b === 'swap') this.cycle(1);
          else if (b === 'aim') { if (this.tButtons.has('aim')) this.tButtons.delete('aim'); else this.tButtons.add('aim'); }
          else this.tButtons.add(b);
          btn.classList.add('on');
          continue;
        }
        if (t.clientX < innerWidth * 0.4 && stickId === null) {
          stickId = t.identifier; sx = t.clientX; sy = t.clientY;
          stick.style.left = `${sx - R}px`; stick.style.top = `${sy - R}px`;
          stick.classList.add('on');
        } else if (lookId === null) {
          lookId = t.identifier; lx = t.clientX; ly = t.clientY;
        }
      }
      e.preventDefault();
    }, { passive: false });
    root.addEventListener('touchmove', (e) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === stickId) {
          let dx = t.clientX - sx, dy = t.clientY - sy;
          const d = Math.hypot(dx, dy);
          if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
          knob.style.transform = `translate(${dx}px, ${dy}px)`;
          this.tMove.x = dx / R; this.tMove.y = dy / R;
        } else if (t.identifier === lookId) {
          this.look(t.clientX - lx, t.clientY - ly, 1.6);
          lx = t.clientX; ly = t.clientY;
        }
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e: TouchEvent) => {
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier === stickId) {
          stickId = null; this.tMove.x = this.tMove.y = 0;
          knob.style.transform = ''; stick.classList.remove('on');
        } else if (t.identifier === lookId) lookId = null;
        const btn = (t.target as HTMLElement).closest<HTMLElement>('[data-btn]');
        if (btn && btn.dataset.btn !== 'aim') { this.tButtons.delete(btn.dataset.btn!); btn.classList.remove('on'); }
      }
    };
    root.addEventListener('touchend', end);
    root.addEventListener('touchcancel', end);
  }
}
