// Rotating minimap (your position only — no enemy dots, so it's not a wallhack).
import type { BoxKind, MapDef } from '../shared/map.ts';

const COLOR: Partial<Record<BoxKind, [number, number, number]>> = {
  road: [58, 61, 70], tiles: [150, 144, 132], pavement: [120, 124, 132], grass: [70, 110, 55], dirt: [120, 96, 70],
  concrete: [180, 184, 192], brick: [160, 80, 60], plaster: [220, 214, 200], metal: [140, 152, 170],
  container: [200, 120, 70], wood: [160, 120, 75], paint: [90, 150, 220], leaves: [60, 120, 50],
  roof: [100, 104, 112], roofsheet: [130, 138, 150], trim: [255, 212, 0], grate: [90, 96, 108],
  water: [60, 160, 210], railing: [60, 64, 74], trunk: [100, 70, 40], pad: [41, 227, 255], snow: [210, 220, 232], snowpile: [235, 240, 248], rock: [120, 126, 136],
};

const PX_PER_M = 4; // static image resolution
const VIEW_PX_PER_M = 2.2; // on-screen zoom

export class Minimap {
  private img = document.createElement('canvas');
  private ctx: CanvasRenderingContext2D;
  private canvas: HTMLCanvasElement;

  private half = 70;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
  }

  setMap(map: MapDef) {
    const MAP = map.boxes, MAP_HALF = map.half;
    this.half = MAP_HALF;
    const size = MAP_HALF * 2 * PX_PER_M;
    this.img.width = this.img.height = size;
    const g = this.img.getContext('2d')!;
    g.fillStyle = '#20232b';
    g.fillRect(0, 0, size, size);
    const sorted = [...MAP].sort((a, b) => a.max[1] - b.max[1]);
    for (const b of sorted) {
      if (b.kind === 'clip') continue;
      const [r, gg, bb] = COLOR[b.kind] ?? [128, 128, 128];
      const lift = Math.min(1, Math.max(0, b.max[1]) / 12) * 70;
      g.fillStyle = `rgb(${Math.min(255, r + lift)},${Math.min(255, gg + lift)},${Math.min(255, bb + lift)})`;
      g.fillRect(
        (b.min[0] + MAP_HALF) * PX_PER_M, (b.min[2] + MAP_HALF) * PX_PER_M,
        (b.max[0] - b.min[0]) * PX_PER_M, (b.max[2] - b.min[2]) * PX_PER_M,
      );
    }
  }

  draw(x: number, z: number, yaw: number, mates: { x: number; z: number }[] = [], enemies: { x: number; z: number }[] = []) {
    const MAP_HALF = this.half;
    const c = this.ctx, w = this.canvas.width, h = this.canvas.height;
    c.clearRect(0, 0, w, h);
    c.save();
    c.beginPath();
    c.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = '#14161c';
    c.fillRect(0, 0, w, h);
    c.translate(w / 2, h / 2);
    c.rotate(yaw);
    const k = VIEW_PX_PER_M / PX_PER_M;
    c.scale(k, k);
    c.drawImage(this.img, -(x + MAP_HALF) * PX_PER_M, -(z + MAP_HALF) * PX_PER_M);
    c.fillStyle = '#4da3ff';
    for (const m of mates) {
      c.beginPath();
      c.arc((m.x - x) * PX_PER_M, (m.z - z) * PX_PER_M, 9, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#ff3b4e'; // UAV: enemy positions
    for (const e of enemies) {
      c.beginPath();
      c.arc((e.x - x) * PX_PER_M, (e.z - z) * PX_PER_M, 10, 0, Math.PI * 2);
      c.fill();
    }
    c.restore();
    // player arrow
    c.fillStyle = '#ffd400';
    c.beginPath();
    c.moveTo(w / 2, h / 2 - 8);
    c.lineTo(w / 2 + 6, h / 2 + 6);
    c.lineTo(w / 2, h / 2 + 3);
    c.lineTo(w / 2 - 6, h / 2 + 6);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.25)';
    c.lineWidth = 2;
    c.beginPath();
    c.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2);
    c.stroke();
    // north marker
    const nx = w / 2 + Math.sin(-yaw) * -(w / 2 - 12), ny = h / 2 - Math.cos(-yaw) * (w / 2 - 12);
    c.fillStyle = '#29e3ff';
    c.font = '700 12px "Chakra Petch", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('N', nx, ny);
  }
}
