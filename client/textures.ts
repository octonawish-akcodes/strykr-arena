// Procedural canvas textures — no image assets to download, ~zero load time.
import * as THREE from 'three';
import type { BoxKind } from '../shared/map.ts';

type Rnd = () => number;
type Draw = (g: CanvasRenderingContext2D, n: number, rnd: Rnd) => void;

function rng(seed: number): Rnd {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function speckle(g: CanvasRenderingContext2D, n: number, rnd: Rnd, amount: number, count: number, size = 2) {
  for (let i = 0; i < count; i++) {
    const v = (rnd() - 0.5) * amount;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    const s = 1 + rnd() * size;
    g.fillRect(rnd() * n, rnd() * n, s, s);
  }
}

function base(g: CanvasRenderingContext2D, n: number, color: string) {
  g.fillStyle = color;
  g.fillRect(0, 0, n, n);
}

const snowDraw: Draw = (g, n, r) => {
  base(g, n, '#eef3f9');
  for (let i = 0; i < 260; i++) {
    const x = r() * n, y = r() * n, rad = 10 + r() * 50;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, `rgba(170,190,215,${0.12 * r()})`);
    grd.addColorStop(1, 'rgba(170,190,215,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  for (let i = 0; i < 1400; i++) { g.fillStyle = `rgba(255,255,255,${0.5 + r() * 0.5})`; g.fillRect(r() * n, r() * n, 1.2, 1.2); }
  speckle(g, n, r, 0.06, 4000, 2);
};

const DRAW: Partial<Record<BoxKind, Draw>> = {
  snow: snowDraw,
  snowpile: snowDraw,
  rock: (g, n, r) => {
    base(g, n, '#8b919b');
    for (let i = 0; i < 500; i++) {
      const v = r();
      g.fillStyle = v > 0.5 ? `rgba(255,255,255,${0.12 * r()})` : `rgba(20,24,30,${0.18 * r()})`;
      g.beginPath(); g.arc(r() * n, r() * n, 2 + r() * 14, 0, Math.PI * 2); g.fill();
    }
    g.strokeStyle = 'rgba(25,28,34,0.55)';
    g.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      g.beginPath();
      let x = r() * n, y = r() * n;
      g.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 70; y += r() * 40; g.lineTo(x, y); }
      g.stroke();
    }
    speckle(g, n, r, 0.25, 9000, 2);
  },
  road: (g, n, r) => {
    base(g, n, '#45484f');
    speckle(g, n, r, 0.22, 9000, 1.5);
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      let x = r() * n, y = r() * n;
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 40; y += (r() - 0.5) * 40; g.lineTo(x, y); }
      g.stroke();
    }
  },
  tiles: (g, n, r) => {
    const t = n / 4;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const v = 175 + Math.floor(r() * 25);
      g.fillStyle = `rgb(${v},${v - 6},${v - 18})`;
      g.fillRect(i * t, j * t, t, t);
    }
    speckle(g, n, r, 0.12, 3000);
    g.strokeStyle = '#7d776c';
    g.lineWidth = 3;
    for (let i = 0; i <= 4; i++) {
      g.beginPath(); g.moveTo(i * t, 0); g.lineTo(i * t, n); g.stroke();
      g.beginPath(); g.moveTo(0, i * t); g.lineTo(n, i * t); g.stroke();
    }
  },
  pavement: (g, n, r) => {
    base(g, n, '#a3a7ae');
    speckle(g, n, r, 0.16, 6000);
    g.strokeStyle = 'rgba(40,40,45,0.5)';
    g.lineWidth = 2;
    g.strokeRect(1, 1, n / 2 - 1, n / 2 - 1); g.strokeRect(n / 2, 1, n / 2 - 1, n / 2 - 1);
    g.strokeRect(1, n / 2, n / 2 - 1, n / 2 - 1); g.strokeRect(n / 2, n / 2, n / 2 - 1, n / 2 - 1);
  },
  grass: (g, n, r) => {
    base(g, n, '#4c7a37');
    for (let i = 0; i < 7000; i++) {
      const v = r();
      g.fillStyle = v < 0.5 ? `rgba(30,70,25,${0.3 * r()})` : `rgba(140,190,80,${0.3 * r()})`;
      g.fillRect(r() * n, r() * n, 1 + r() * 2, 2 + r() * 4);
    }
  },
  dirt: (g, n, r) => {
    base(g, n, '#806548');
    speckle(g, n, r, 0.3, 8000, 2.5);
    for (let i = 0; i < 120; i++) {
      g.fillStyle = `rgba(${150 + r() * 60},${130 + r() * 50},${100 + r() * 40},0.8)`;
      g.beginPath(); g.arc(r() * n, r() * n, 1 + r() * 2.5, 0, Math.PI * 2); g.fill();
    }
  },
  concrete: (g, n, r) => {
    base(g, n, '#cfd1d5');
    speckle(g, n, r, 0.12, 7000, 2);
    g.fillStyle = 'rgba(0,0,0,0.07)';
    for (let y = 0; y < n; y += n / 4) g.fillRect(0, y, n, 2);
    g.fillStyle = 'rgba(0,0,0,0.18)';
    for (let x = n / 8; x < n; x += n / 4) for (let y = n / 8; y < n; y += n / 4) {
      g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill();
    }
  },
  brick: (g, n, r) => {
    base(g, n, '#9a9285');
    const rows = 8, bw = n / 4, bh = n / rows;
    for (let row = 0; row < rows; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let c = -1; c < 5; c++) {
        const v = r();
        g.fillStyle = `rgb(${140 + v * 40},${62 + v * 20},${46 + v * 14})`;
        g.fillRect(c * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
      }
    }
    speckle(g, n, r, 0.14, 4000);
  },
  plaster: (g, n, r) => {
    base(g, n, '#f2f2f2');
    speckle(g, n, r, 0.08, 6000, 3);
  },
  metal: (g, n, r) => {
    for (let x = 0; x < n; x++) {
      const v = 175 + Math.sin((x / n) * Math.PI * 16) * 28;
      g.fillStyle = `rgb(${v},${v + 4},${v + 12})`;
      g.fillRect(x, 0, 1, n);
    }
    speckle(g, n, r, 0.1, 2500);
  },
  roofsheet: (g, n, r) => {
    for (let x = 0; x < n; x++) {
      const v = 120 + Math.sin((x / n) * Math.PI * 12) * 20;
      g.fillStyle = `rgb(${v},${v + 4},${v + 10})`;
      g.fillRect(x, 0, 1, n);
    }
    speckle(g, n, r, 0.1, 2500);
  },
  container: (g, n, r) => {
    for (let x = 0; x < n; x++) {
      const v = 205 + (Math.floor(x / (n / 12)) % 2 ? 25 : -10);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, 0, 1, n);
    }
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, 0, n, 8); g.fillRect(0, n - 8, n, 8);
    speckle(g, n, r, 0.18, 3000);
    g.fillStyle = 'rgba(120,70,30,0.25)';
    for (let i = 0; i < 40; i++) g.fillRect(r() * n, r() * n, 2 + r() * 6, 2 + r() * 10);
  },
  wood: (g, n, r) => {
    base(g, n, '#a97c4b');
    const p = n / 4;
    for (let i = 0; i < 4; i++) {
      g.fillStyle = `rgba(${r() > 0.5 ? '255,220,170' : '60,35,15'},0.12)`;
      g.fillRect(0, i * p, n, p);
      g.strokeStyle = 'rgba(70,40,15,0.25)';
      for (let k = 0; k < 6; k++) {
        g.beginPath();
        const y = i * p + r() * p;
        g.moveTo(0, y);
        g.bezierCurveTo(n / 3, y + (r() - 0.5) * 8, (2 * n) / 3, y + (r() - 0.5) * 8, n, y);
        g.stroke();
      }
      g.fillStyle = 'rgba(40,20,5,0.6)';
      g.fillRect(0, i * p, n, 3);
    }
    g.strokeStyle = 'rgba(60,35,15,0.6)';
    g.lineWidth = 10;
    g.strokeRect(5, 5, n - 10, n - 10);
  },
  leaves: (g, n, r) => {
    base(g, n, '#3c7431');
    for (let i = 0; i < 900; i++) {
      g.fillStyle = r() > 0.5 ? `rgba(25,60,20,${0.5 * r()})` : `rgba(120,180,70,${0.45 * r()})`;
      g.beginPath(); g.arc(r() * n, r() * n, 2 + r() * 6, 0, Math.PI * 2); g.fill();
    }
  },
  trunk: (g, n, r) => {
    base(g, n, '#6b4a2e');
    g.strokeStyle = 'rgba(30,18,8,0.4)';
    for (let i = 0; i < 40; i++) { const x = r() * n; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (r() - 0.5) * 10, n); g.stroke(); }
  },
  roof: (g, n, r) => {
    base(g, n, '#62656d');
    speckle(g, n, r, 0.35, 14000, 2);
  },
  grate: (g, n, r) => {
    base(g, n, '#2e333c');
    g.fillStyle = '#6b7380';
    const c = n / 8;
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) g.fillRect(i * c + 3, j * c + 3, c - 6, c - 6);
    speckle(g, n, r, 0.12, 1500);
  },
};

/** World-space texture tile size in metres. */
export const TILE: Record<BoxKind, number> = {
  road: 6, tiles: 4, pavement: 4, grass: 4, dirt: 5, concrete: 4, brick: 2, plaster: 4, metal: 2,
  roofsheet: 2, container: 2.6, wood: 1.3, leaves: 3, trunk: 1, roof: 3, grate: 1, paint: 1,
  trim: 1, railing: 1, water: 4, pad: 2.2, snow: 6, snowpile: 3, rock: 5, clip: 1,
};

export const GROUND_KINDS: ReadonlySet<BoxKind> = new Set(['road', 'tiles', 'pavement', 'grass', 'dirt', 'snow']);
export const NO_SHADOW: ReadonlySet<BoxKind> = new Set(['road', 'tiles', 'pavement', 'grass', 'dirt', 'roofsheet', 'water', 'trim', 'pad', 'snow', 'snowpile']);

const cache = new Map<BoxKind, THREE.Material>();

/** Derive a tangent-space normal map from a texture's luminance (Sobel filter). */
function normalMapFrom(src: HTMLCanvasElement, strength: number): THREE.CanvasTexture {
  const n = src.width;
  const sd = src.getContext('2d')!.getImageData(0, 0, n, n).data;
  const lum = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) lum[i] = (sd[i * 4] * 0.299 + sd[i * 4 + 1] * 0.587 + sd[i * 4 + 2] * 0.114) / 255;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const out = g.createImageData(n, n);
  const at = (x: number, y: number) => lum[((y + n) % n) * n + ((x + n) % n)];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      let nx = -dx * strength, ny = -dy * strength;
      const nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l;
      const i = (y * n + x) * 4;
      out.data[i] = (nx * 0.5 + 0.5) * 255;
      out.data[i + 1] = (ny * 0.5 + 0.5) * 255;
      out.data[i + 2] = (nz / l * 0.5 + 0.5) * 255;
      out.data[i + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const BUMP: Partial<Record<BoxKind, number>> = {
  brick: 4, concrete: 1.6, metal: 2.5, container: 2.5, roofsheet: 2.5, road: 1.6, wood: 3, grass: 1.5, dirt: 2.5,
  tiles: 3, roof: 2.5, pavement: 2, plaster: 0.8, grate: 3, leaves: 2.5, trunk: 3, snow: 1.2, snowpile: 1.2, rock: 3.5,
};

export function materialFor(kind: BoxKind, anisotropy: number): THREE.Material {
  const hit = cache.get(kind);
  if (hit) return hit;
  let map: THREE.CanvasTexture | null = null;
  let normal: THREE.CanvasTexture | null = null;
  const draw = DRAW[kind];
  if (draw) {
    const n = 512;
    const c = document.createElement('canvas');
    c.width = c.height = n;
    draw(c.getContext('2d', { willReadFrequently: true })!, n, rng(kind.length * 7919 + kind.charCodeAt(0)));
    map = new THREE.CanvasTexture(c);
    if (BUMP[kind]) {
      normal = normalMapFrom(c, BUMP[kind]!);
      normal.anisotropy = anisotropy;
    }
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = anisotropy;
  }
  let mat: THREE.Material;
  switch (kind) {
    case 'trim':
      mat = new THREE.MeshStandardMaterial({ color: 0xffd400, emissive: 0xffc400, emissiveIntensity: 1.4, vertexColors: true });
      break;
    case 'pad':
      mat = new THREE.MeshStandardMaterial({ color: 0x0c3a4a, emissive: 0x29e3ff, emissiveIntensity: 0.9, vertexColors: true });
      break;
    case 'water':
      mat = new THREE.MeshStandardMaterial({ color: 0x2f8fc0, emissive: 0x062a40, roughness: 0.04, metalness: 0.6, envMapIntensity: 1.6, vertexColors: true });
      break;
    case 'paint':
      mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0.45, envMapIntensity: 1.2, vertexColors: true });
      break;
    case 'railing':
      mat = new THREE.MeshStandardMaterial({ color: 0x3a3f4a, roughness: 0.4, metalness: 0.6, vertexColors: true });
      break;
    default:
      mat = new THREE.MeshStandardMaterial({
        map, normalMap: normal, vertexColors: true,
        roughness: kind === 'metal' || kind === 'container' || kind === 'roofsheet' ? 0.5 : kind === 'tiles' ? 0.7 : 0.88,
        metalness: kind === 'metal' || kind === 'roofsheet' ? 0.45 : kind === 'container' ? 0.25 : 0.03,
        envMapIntensity: kind === 'metal' || kind === 'container' || kind === 'roofsheet' ? 0.9 : 0.35,
      });
  }
  cache.set(kind, mat);
  return mat;
}

/** Night-time city facade with lit windows, for the skyline backdrop. */
export function skylineTexture(): THREE.CanvasTexture {
  const n = 256;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  const r = rng(42);
  base(g, n, '#1c2233');
  const cols = 8, rows = 8, cw = n / cols, rh = n / rows;
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const lit = r() < 0.35;
    g.fillStyle = lit ? `rgba(255,${200 + r() * 40},${120 + r() * 60},${0.6 + r() * 0.4})` : 'rgba(60,80,110,0.5)';
    g.fillRect(i * cw + 6, j * rh + 8, cw - 12, rh - 14);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
