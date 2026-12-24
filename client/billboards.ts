// In-world sponsor billboards: render creatives on the map's ad slots, rotate
// campaigns, and measure *viewable* impressions:
//   • ad face is facing the camera (viewing angle <= 75°)
//   • >= 3 of 5 sample points (centre + corners) are on screen AND not blocked by walls
//   • projected size >= 1.5% of the viewport
//   • continuously for >= 1 s  -> 1 impression (max one per creative rotation)
// Results are batched to POST /api/impressions every 15 s and on tab hide.

import * as THREE from 'three';
import type { AdFormat, AdSlot, MapDef, Vec3 } from '../shared/map.ts';
import { raycastMap } from '../shared/raycast.ts';

export interface Campaign {
  id: string;
  advertiser: string;
  creatives: Partial<Record<AdFormat, string>>;
  weight?: number;
  slots?: string[] | '*';
  clickUrl?: string;
}

const PX: Record<AdFormat, [number, number]> = { billboard: [1024, 576], banner: [1024, 256] };
const ROT: Record<AdSlot['facing'], number> = { '+z': 0, '-z': Math.PI, '+x': Math.PI / 2, '-x': -Math.PI / 2 };
const NORMAL: Record<AdSlot['facing'], Vec3> = { '+z': [0, 0, 1], '-z': [0, 0, -1], '+x': [1, 0, 0], '-x': [-1, 0, 0] };

interface SlotState {
  slot: AdSlot;
  mat: THREE.MeshStandardMaterial;
  queue: Campaign[];
  idx: number;
  current: Campaign | null;
  visibleMs: number;
  counted: boolean;
  samples: THREE.Vector3[];
  normal: THREE.Vector3;
  center: THREE.Vector3;
  nextRotate: number;
}

function placeholder(format: AdFormat): THREE.CanvasTexture {
  const [w, h] = PX[format];
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#121826';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#ffd400';
  g.lineWidth = 6;
  g.setLineDash([24, 16]);
  g.strokeRect(12, 12, w - 24, h - 24);
  g.fillStyle = '#ffd400';
  g.font = `700 ${Math.round(h * 0.18)}px "Chakra Petch", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('AD SPACE', w / 2, h / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Billboards {
  campaigns: Campaign[] = [];
  private slots: SlotState[] = [];
  private textures = new Map<string, Promise<THREE.Texture | null>>();
  private pending = new Map<string, { c: string; s: string; i: number; ms: number }>();
  private rotationMs = 15000;
  private checkAcc = 0;
  private session = Math.random().toString(36).slice(2, 12);
  private anisotropy: number;
  private v = new THREE.Vector3();
  private frustum = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  private scene: THREE.Scene;
  private meshes: THREE.Mesh[] = [];
  private boxes: MapDef['boxes'] = [];
  private glow = 0.45;

  constructor(scene: THREE.Scene, anisotropy: number) {
    this.anisotropy = anisotropy;
    this.scene = scene;
    setInterval(() => this.flush(false), 15000);
    addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.flush(true); });
  }

  /** Build the ad faces for a map (old ones are removed). */
  setMap(map: MapDef) {
    for (const m of this.meshes) { this.scene.remove(m); m.geometry.dispose(); }
    this.meshes = [];
    this.slots = [];
    this.boxes = map.boxes;
    const scene = this.scene;
    for (const slot of map.adSlots) {
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.55, emissive: 0xffffff, emissiveIntensity: 0.45 });
      const ph = placeholder(slot.format);
      mat.map = ph; mat.emissiveMap = ph;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(slot.w, slot.h), mat);
      mesh.position.set(...slot.center);
      mesh.rotation.y = ROT[slot.facing];
      mesh.receiveShadow = true;
      scene.add(mesh);
      this.meshes.push(mesh);
      mat.emissiveIntensity = this.glow;
      mesh.updateMatrixWorld();
      const samples = [[0, 0], [-0.4, -0.4], [0.4, -0.4], [-0.4, 0.4], [0.4, 0.4]].map(([u, v]) =>
        new THREE.Vector3(u * slot.w, v * slot.h, 0).applyMatrix4(mesh.matrixWorld));
      this.slots.push({
        slot, mat, queue: [], idx: 0, current: null, visibleMs: 0, counted: false, samples,
        normal: new THREE.Vector3(...NORMAL[slot.facing]), center: new THREE.Vector3(...slot.center), nextRotate: 0,
      });
    }
    this.assign();
  }

  /** Billboard brightness (they glow brighter at night). */
  setGlow(v: number) {
    this.glow = v;
    for (const st of this.slots) st.mat.emissiveIntensity = v;
  }

  async load() {
    try {
      const r = await fetch('/api/sponsors');
      const d = (await r.json()) as { rotationSeconds: number; campaigns: Campaign[] };
      this.campaigns = d.campaigns;
      this.rotationMs = Math.max(5, d.rotationSeconds) * 1000;
    } catch {
      return; // offline / no server: keep placeholders
    }
    this.assign();
  }

  private assign() {
    const now = performance.now();
    this.slots.forEach((st, i) => {
      const eligible = this.campaigns.filter((c) =>
        c.creatives[st.slot.format] && (!c.slots || c.slots === '*' || c.slots.includes(st.slot.id)));
      st.queue = eligible.flatMap((c) => Array(Math.max(1, Math.round(c.weight ?? 1))).fill(c));
      // Stagger so neighbouring boards don't show the same ad at the same time
      st.idx = st.queue.length ? i % st.queue.length : 0;
      st.nextRotate = now + this.rotationMs + i * 700;
      void this.show(st);
    });
  }

  private texture(url: string, format: AdFormat): Promise<THREE.Texture | null> {
    const key = `${format}|${url}`;
    let p = this.textures.get(key);
    if (p) return p;
    p = new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const [w, h] = PX[format];
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        c.getContext('2d')!.drawImage(img, 0, 0, w, h);
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = this.anisotropy;
        resolve(t);
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
    this.textures.set(key, p);
    return p;
  }

  private async show(st: SlotState) {
    const c = st.queue[st.idx];
    if (!c) return;
    const url = c.creatives[st.slot.format]!;
    const tex = await this.texture(url, st.slot.format);
    if (!tex || st.queue[st.idx] !== c) return;
    st.mat.map = tex;
    st.mat.emissiveMap = tex;
    st.mat.needsUpdate = true;
    st.current = c;
    st.visibleMs = 0;
    st.counted = false;
  }

  update(camera: THREE.PerspectiveCamera, dt: number) {
    const now = performance.now();
    for (const st of this.slots) {
      if (st.queue.length > 1 && now >= st.nextRotate) {
        st.idx = (st.idx + 1) % st.queue.length;
        st.nextRotate = now + this.rotationMs;
        void this.show(st);
      }
    }
    // Viewability checks at ~6 Hz
    this.checkAcc += dt;
    if (this.checkAcc < 0.16) return;
    const elapsedMs = this.checkAcc * 1000;
    this.checkAcc = 0;
    camera.updateMatrixWorld();
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    const cam = camera.position;
    for (const st of this.slots) {
      if (!st.current) continue;
      const visible = this.isViewable(st, camera, cam);
      if (!visible) { st.visibleMs = 0; continue; }
      st.visibleMs += elapsedMs;
      const key = `${st.current.id}|${st.slot.id}`;
      const rec = this.pending.get(key) ?? { c: st.current.id, s: st.slot.id, i: 0, ms: 0 };
      rec.ms += elapsedMs;
      if (!st.counted && st.visibleMs >= 1000) { st.counted = true; rec.i++; }
      this.pending.set(key, rec);
    }
  }

  private isViewable(st: SlotState, camera: THREE.PerspectiveCamera, cam: THREE.Vector3): boolean {
    const toCam = this.v.copy(cam).sub(st.center);
    const dist = toCam.length();
    if (dist > 220 || toCam.dot(st.normal) / dist < 0.26) return false; // behind or > 75° off-axis
    if (!this.frustum.containsPoint(st.center) && !st.samples.some((p) => this.frustum.containsPoint(p))) return false;
    // On-screen size (bounding box of projected corners, clamped to the screen)
    let minX = 1, minY = 1, maxX = -1, maxY = -1;
    for (let i = 1; i < 5; i++) {
      const p = this.v.copy(st.samples[i]).project(camera);
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
    }
    const area = ((Math.min(1, maxX) - Math.max(-1, minX)) * (Math.min(1, maxY) - Math.max(-1, minY))) / 4 / 0.64; // corners are inset 80%
    if (!(area >= 0.015)) return false;
    // >= 3 of 5 points on screen and unoccluded
    let seen = 0;
    for (const s of st.samples) {
      if (!this.frustum.containsPoint(s)) continue;
      const dx = s.x - cam.x, dy = s.y - cam.y, dz = s.z - cam.z;
      const d = Math.hypot(dx, dy, dz);
      if (raycastMap(this.boxes, [cam.x, cam.y, cam.z], [dx / d, dy / d, dz / d], d) >= d - 0.35) seen++;
      if (seen >= 3) return true;
    }
    return false;
  }

  private flush(beacon: boolean) {
    if (!this.pending.size) return;
    const items = [...this.pending.values()].map((r) => ({ ...r, ms: Math.round(r.ms) }));
    this.pending.clear();
    const body = JSON.stringify({ session: this.session, items });
    if (beacon && navigator.sendBeacon) {
      navigator.sendBeacon('/api/impressions', new Blob([body], { type: 'application/json' }));
    } else {
      fetch('/api/impressions', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true })
        .catch(() => { /* drop on network error */ });
    }
  }
}
