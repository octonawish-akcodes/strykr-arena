// Synthesized, spatialised sound (Web Audio HRTF panning). No audio assets needed.
import type { Vec3 } from '../shared/map.ts';

interface ShotProfile { dur: number; lp0: number; lp1: number; thump: number; gain: number }
const SHOT: ShotProfile[] = [
  { dur: 0.14, lp0: 4000, lp1: 400, thump: 140, gain: 0.6 }, // AR
  { dur: 0.09, lp0: 5200, lp1: 700, thump: 190, gain: 0.45 }, // SMG
  { dur: 0.45, lp0: 3200, lp1: 160, thump: 70, gain: 0.95 }, // sniper
  { dur: 0.3, lp0: 2600, lp1: 220, thump: 85, gain: 0.9 }, // shotgun
];

export class Sfx {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private master: GainNode | null = null;
  private vol = 0.6;

  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.vol;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.6;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    void this.ctx.resume();
  }

  setVolume(v: number) {
    this.vol = v;
    if (this.master) this.master.gain.value = v;
  }

  /** Move the listener with the camera. `fwd` is the camera's forward vector. */
  setListener(x: number, y: number, z: number, fwd: Vec3) {
    const l = this.ctx?.listener;
    if (!l) return;
    if (l.positionX) {
      const t = this.ctx!.currentTime;
      l.positionX.setTargetAtTime(x, t, 0.01); l.positionY.setTargetAtTime(y, t, 0.01); l.positionZ.setTargetAtTime(z, t, 0.01);
      l.forwardX.setTargetAtTime(fwd[0], t, 0.01); l.forwardY.setTargetAtTime(fwd[1], t, 0.01); l.forwardZ.setTargetAtTime(fwd[2], t, 0.01);
      l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else {
      l.setPosition(x, y, z);
      l.setOrientation(fwd[0], fwd[1], fwd[2], 0, 1, 0);
    }
  }

  /** Destination node: the master bus, or a 3D panner placed at `pos`. */
  private out(pos?: Vec3): AudioNode {
    const c = this.ctx!;
    if (!pos) return this.master!;
    const p = c.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = 4;
    p.maxDistance = 250;
    p.rolloffFactor = 1.1;
    if (p.positionX) { p.positionX.value = pos[0]; p.positionY.value = pos[1]; p.positionZ.value = pos[2]; }
    else p.setPosition(pos[0], pos[1], pos[2]);
    p.connect(this.master!);
    return p;
  }

  private env(g: GainNode, t: number, peak: number, dur: number) {
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  }

  shot(weapon: number, pos?: Vec3) {
    const c = this.ctx;
    if (!c || !this.noise || !this.master) return;
    const pr = SHOT[weapon] ?? SHOT[0];
    const t = c.currentTime;
    const dest = this.out(pos);
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(pr.lp0, t);
    lp.frequency.exponentialRampToValueAtTime(pr.lp1, t + pr.dur * 0.8);
    const g = c.createGain();
    this.env(g, t, pr.gain, pr.dur);
    src.connect(lp).connect(g).connect(dest);
    src.start(t, Math.random() * 0.1, pr.dur + 0.05);

    const o = c.createOscillator();
    o.frequency.setValueAtTime(pr.thump, t);
    o.frequency.exponentialRampToValueAtTime(40, t + pr.dur * 0.7);
    const g2 = c.createGain();
    this.env(g2, t, pr.gain * 0.8, pr.dur * 0.7);
    o.connect(g2).connect(dest);
    o.start(t);
    o.stop(t + pr.dur);
  }

  step(pos?: Vec3, vol = 0.35) {
    const c = this.ctx;
    if (!c || !this.noise || !this.master) return;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 180 + Math.random() * 120;
    bp.Q.value = 1.2;
    const g = c.createGain();
    this.env(g, t, vol, 0.08);
    src.connect(bp).connect(g).connect(this.out(pos));
    src.start(t, Math.random() * 0.4, 0.1);
  }

  private beep(freq: number, dur: number, vol: number, type: OscillatorType = 'square', delay = 0) {
    const c = this.ctx;
    if (!c || !this.master) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = c.createGain();
    this.env(g, t, vol, dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  hit(head: boolean) {
    if (head) { this.beep(2200, 0.09, 0.14, 'sine'); this.beep(3300, 0.06, 0.08, 'sine', 0.02); }
    else this.beep(1100, 0.06, 0.12, 'triangle');
  }
  kill() { this.beep(880, 0.08, 0.15, 'triangle'); this.beep(1320, 0.12, 0.15, 'triangle', 0.07); }
  hurt() { this.beep(120, 0.15, 0.25, 'sawtooth'); }
  click() { this.beep(2400, 0.02, 0.06, 'square'); }
  blip() { this.beep(1600, 0.05, 0.05, 'sine'); }
  teamUp() { this.beep(740, 0.07, 0.07, 'sine'); this.beep(988, 0.09, 0.07, 'sine', 0.06); }
  teamDown() { this.beep(392, 0.09, 0.08, 'sine'); this.beep(294, 0.14, 0.08, 'sine', 0.08); }

  explosion(pos?: Vec3) {
    const c = this.ctx;
    if (!c || !this.noise || !this.master) return;
    const t = c.currentTime;
    const dest = this.out(pos);
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, t);
    lp.frequency.exponentialRampToValueAtTime(90, t + 0.9);
    const g = c.createGain();
    this.env(g, t, 1.4, 1.0);
    src.connect(lp).connect(g).connect(dest);
    src.start(t, 0, 0.6);
    const o = c.createOscillator();
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(25, t + 0.8);
    const g2 = c.createGain();
    this.env(g2, t, 1.2, 0.9);
    o.connect(g2).connect(dest);
    o.start(t);
    o.stop(t + 0.9);
  }

  pickup(kind: string) {
    const f = kind === 'health' ? 660 : kind === 'ammo' ? 520 : kind === 'overcharge' ? 330 : 880;
    this.beep(f, 0.08, 0.12, 'triangle');
    this.beep(f * 1.5, 0.12, 0.12, 'triangle', 0.07);
  }

  whoosh() {
    const c = this.ctx;
    if (!c || !this.noise || !this.master) return;
    const t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(400, t);
    bp.frequency.exponentialRampToValueAtTime(2400, t + 0.35);
    const g = c.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, 0, 0.5);
  }

  levelUp() {
    [523, 659, 784, 1046].forEach((f, i) => this.beep(f, 0.16, 0.14, 'triangle', i * 0.09));
  }
}
