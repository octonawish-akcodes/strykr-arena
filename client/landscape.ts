// Landscape + props: procedural mountain ranges, snow caps on every exposed surface,
// snowfall, and visual-only decor (radar dome, masts, dishes, energy beam, rocks).
import * as THREE from 'three';
import type { Box, Decor, MapDef } from '../shared/map.ts';

// ---------------------------------------------------------------- noise
function hash(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x: number, y: number, oct = 5) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; }
  return s;
}
/** Ridged noise for sharp mountain crests. */
function ridged(x: number, y: number) {
  let s = 0, a = 0.55, f = 1;
  for (let i = 0; i < 5; i++) { const n = 1 - Math.abs(vnoise(x * f, y * f) * 2 - 1); s += a * n * n; f *= 2.1; a *= 0.5; }
  return s;
}

/** Mountain ring around the arena: flat inside `inner`, rising to snowy peaks. */
export function buildMountains(inner: number, outer: number, snowy: boolean): THREE.Mesh {
  const size = outer * 2 + 200, seg = 200;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const d = Math.max(Math.abs(x), Math.abs(z)) * 0.7 + Math.hypot(x, z) * 0.3;
    const t = THREE.MathUtils.smoothstep(d, inner + 40, inner + 260);
    const foot = THREE.MathUtils.smoothstep(d, inner, inner + 40) * 6 * fbm(x * 0.05, z * 0.05); // snowy foothills
    const h = foot + t * (25 + 120 * ridged(x * 0.005, z * 0.005) + 18 * fbm(x * 0.03, z * 0.03));
    pos.setY(i, h - 0.3);
  }
  geo.computeVertexNormals();
  const nonIndexed = geo.toNonIndexed(); // flat-shaded facets
  nonIndexed.computeVertexNormals();
  const p2 = nonIndexed.attributes.position as THREE.BufferAttribute;
  const n2 = nonIndexed.attributes.normal as THREE.BufferAttribute;
  const col: number[] = [];
  const rockC = new THREE.Color(0x5f6878), rockDark = new THREE.Color(0x3c424e), snow = new THREE.Color(0xf1f5fb), pine = new THREE.Color(0x2f4a3a);
  const c = new THREE.Color();
  for (let i = 0; i < p2.count; i += 3) {
    // colour per triangle: snow on flat/high faces, rock on steep faces, a few dark pines low down
    const y = (p2.getY(i) + p2.getY(i + 1) + p2.getY(i + 2)) / 3;
    const ny = (n2.getY(i) + n2.getY(i + 1) + n2.getY(i + 2)) / 3;
    const x = p2.getX(i), z = p2.getZ(i);
    if (snowy && (ny > 0.8 || y < 6 || y > 105 + hash(x, z) * 30)) c.copy(snow).multiplyScalar(0.92 + hash(x, z) * 0.08);
    else if (y < 28 && ny > 0.6 && hash(x * 3, z * 3) > 0.55) c.copy(pine);
    else c.copy(rockC).lerp(rockDark, hash(x, z));
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  }
  nonIndexed.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.Mesh(nonIndexed, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.92 }));
  mesh.receiveShadow = true;
  return mesh;
}

/** Thin snow layers on every exposed top surface (not indoors, not under other geometry). */
export function snowCaps(boxes: readonly Box[]): Box[] {
  const skip = new Set(['snow', 'snowpile', 'clip', 'trim', 'pad', 'water', 'railing', 'grate']);
  const solids = boxes.filter((b) => !skip.has(b.kind) || b.kind === 'grate');
  const caps: Box[] = [];
  for (const b of boxes) {
    if (skip.has(b.kind)) continue;
    const w = b.max[0] - b.min[0], d = b.max[2] - b.min[2];
    if (w * d < 0.3 || b.max[1] < 0.2) continue;
    const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2;
    // covered by something above (indoor floors, under roofs)?
    const covered = solids.some((o) => o !== b && o.min[1] >= b.max[1] - 0.01 && o.min[1] < b.max[1] + 12
      && cx > o.min[0] && cx < o.max[0] && cz > o.min[2] && cz < o.max[2]);
    if (covered) continue;
    caps.push({ min: [b.min[0] - 0.02, b.max[1], b.min[2] - 0.02], max: [b.max[0] + 0.02, b.max[1] + 0.06, b.max[2] + 0.02], kind: 'snowpile' });
  }
  return caps;
}

/** Falling snow that follows the camera. */
export class Snowfall {
  points: THREE.Points;
  private vel: Float32Array;
  private readonly R = 40;
  private readonly H = 26;
  constructor(count = 4500) {
    const pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * this.R * 2;
      pos[i * 3 + 1] = Math.random() * this.H;
      pos[i * 3 + 2] = (Math.random() - 0.5) * this.R * 2;
      this.vel[i] = 1.2 + Math.random() * 1.6;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const g = c.getContext('2d')!;
    const grd = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 32, 32);
    const tex = new THREE.CanvasTexture(c);
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      size: 0.13, map: tex, transparent: true, depthWrite: false, opacity: 0.9, color: 0xffffff,
    }));
    this.points.frustumCulled = false;
  }
  update(dt: number, cam: THREE.Vector3) {
    const p = this.points.geometry.attributes.position as THREE.BufferAttribute;
    const a = p.array as Float32Array;
    const t = performance.now() / 1000;
    const R = this.R;
    for (let i = 0; i < this.vel.length; i++) {
      const j = i * 3;
      a[j + 1] -= this.vel[i] * dt;
      a[j] += Math.sin(t * 0.7 + i) * 0.4 * dt + 0.6 * dt;
      a[j + 2] += Math.cos(t * 0.5 + i * 1.3) * 0.3 * dt;
      // keep the volume centred on the camera
      if (a[j + 1] < cam.y - 4) a[j + 1] += this.H;
      if (a[j] - cam.x > R) a[j] -= 2 * R; else if (a[j] - cam.x < -R) a[j] += 2 * R;
      if (a[j + 2] - cam.z > R) a[j + 2] -= 2 * R; else if (a[j + 2] - cam.z < -R) a[j + 2] += 2 * R;
      if (a[j + 1] > cam.y + this.H) a[j + 1] -= this.H;
    }
    p.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- decor props

const mats = {
  white: new THREE.MeshStandardMaterial({ color: 0xeef2f6, roughness: 0.35, metalness: 0.1 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x8a94a4, roughness: 0.4, metalness: 0.7 }),
  red: new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff2020, emissiveIntensity: 3 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 0.6, metalness: 0.4 }),
};

function rockMesh(d: Decor): THREE.Mesh {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const seed = d.seed ?? 1;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const k = 0.78 + 0.4 * hash(x * 3 + seed, z * 3 + y * 7 + seed * 1.7);
    pos.setXYZ(i, x * k, Math.max(-0.1, y) * k, z * k);
  }
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals();
  const n = flat.attributes.normal as THREE.BufferAttribute;
  const col: number[] = [];
  const rockC = new THREE.Color(0x7d838d), snow = new THREE.Color(0xf3f6fb);
  for (let i = 0; i < n.count; i += 3) {
    const up = (n.getY(i) + n.getY(i + 1) + n.getY(i + 2)) / 3;
    const c = up > 0.55 ? snow : rockC.clone().multiplyScalar(0.8 + hash(i, seed) * 0.35);
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  }
  flat.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.Mesh(flat, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 }));
  m.scale.set(d.size, d.h ?? d.size, d.size * 0.9);
  m.position.set(d.pos[0], d.pos[1], d.pos[2]);
  m.rotation.y = seed * 1.3;
  m.castShadow = m.receiveShadow = true;
  return m;
}

export interface DecorHandle { group: THREE.Group; update(t: number): void }

export function buildDecor(list: readonly Decor[]): DecorHandle {
  const group = new THREE.Group();
  const anim: ((t: number) => void)[] = [];
  for (const d of list) {
    const [x, y, z] = d.pos;
    if (d.type === 'rock') { group.add(rockMesh(d)); continue; }
    if (d.type === 'dome') {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(d.size, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.62), new THREE.MeshStandardMaterial({ color: d.color ?? 0xeef2f6, roughness: 0.3, metalness: 0.15 }));
      dome.position.set(x, y + d.size * 0.35, z);
      dome.castShadow = dome.receiveShadow = true;
      const panels = new THREE.Mesh(new THREE.SphereGeometry(d.size * 1.004, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), new THREE.MeshBasicMaterial({ color: 0x9fb2c8, wireframe: true, transparent: true, opacity: 0.35 }));
      panels.position.copy(dome.position);
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(d.size * 0.86, d.size * 0.9, 0.8, 40), mats.steel);
      ring.position.set(x, y + 0.4, z);
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8), mats.red);
      beacon.position.set(x, y + d.size * 1.35 + 0.1, z);
      group.add(dome, panels, ring, beacon);
      anim.push((t) => { (beacon.material as THREE.MeshStandardMaterial).emissiveIntensity = 1 + 3 * Math.max(0, Math.sin(t * 3)); });
      continue;
    }
    if (d.type === 'mast') {
      const h = d.h ?? 8, w = d.size;
      for (const [ox, oz] of [[-w, -w], [w, -w], [0, w]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, h, 6), mats.steel);
        leg.position.set(x + ox * (0.5 + 0.0), y + h / 2, z + oz * 0.6);
        leg.castShadow = true;
        group.add(leg);
      }
      for (let k = 1; k < h; k += 1.4) {
        const brace = new THREE.Mesh(new THREE.TorusGeometry(w * 0.85 * (1 - k / h * 0.3), 0.035, 4, 3), mats.steel);
        brace.rotation.x = Math.PI / 2;
        brace.position.set(x, y + k, z);
        group.add(brace);
      }
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 6), mats.red);
      tip.position.set(x, y + h + 0.15, z);
      group.add(tip);
      anim.push((t) => { (tip.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.sin(t * 2.4 + x) > 0 ? 4 : 0.4; });
      continue;
    }
    if (d.type === 'dish') {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, d.h ?? 1.4, 8), mats.dark);
      post.position.set(x, y + (d.h ?? 1.4) / 2, z);
      const dish = new THREE.Mesh(new THREE.SphereGeometry(d.size, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.32), mats.white);
      dish.material.side = THREE.DoubleSide;
      dish.position.set(x, y + (d.h ?? 1.4) + 0.2, z);
      dish.rotation.set(-2.2, 0.6, 0);
      dish.castShadow = true;
      group.add(post, dish);
      continue;
    }
    if (d.type === 'beam') {
      const h = d.h ?? 40;
      const col = d.color ?? 0x4fd8ff;
      const outer = new THREE.Mesh(new THREE.CylinderGeometry(d.size * 2.2, d.size * 2.2, h, 24, 1, true),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      const core = new THREE.Mesh(new THREE.CylinderGeometry(d.size, d.size, h, 16, 1, true),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(2.5), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      outer.position.set(x, y + h / 2, z);
      core.position.copy(outer.position);
      const light = new THREE.PointLight(col, 40, 22, 1.6);
      light.position.set(x, y + 1.2, z);
      group.add(outer, core, light);
      anim.push((t) => {
        (outer.material as THREE.MeshBasicMaterial).opacity = 0.14 + 0.06 * Math.sin(t * 4);
        light.intensity = 34 + 10 * Math.sin(t * 4);
      });
      continue;
    }
    if (d.type === 'searchlight') {
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.32, 0.5, 12), mats.dark);
      head.rotation.x = Math.PI / 2;
      head.position.set(x, y + 1.3, z);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(3, 22, 24, 1, true),
        new THREE.MeshBasicMaterial({ color: 0xfff4d0, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      const pivot = new THREE.Group();
      pivot.position.copy(head.position);
      cone.position.set(0, -11, 0);
      pivot.add(cone);
      group.add(head, pivot);
      anim.push((t) => { pivot.rotation.set(-1.25, Math.sin(t * 0.35) * 1.4 + 2.4, 0); });
    }
  }
  return { group, update: (t) => { for (const f of anim) f(t); } };
}
