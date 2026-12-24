// Interactive world props: pickups, explosive barrels, jump-pad effects, explosions.
import * as THREE from 'three';
import type { MapDef, PickupKind, Vec3 } from '../shared/map.ts';

const PICKUP_COLOR: Record<PickupKind, number> = { health: 0x5dff6e, ammo: 0xffd400, overcharge: 0xff6a1a, speed: 0x29e3ff };

function hazardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#b3261e';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#1b1b1b';
  g.fillRect(0, 44, 128, 40);
  g.fillStyle = '#ffd400';
  for (let x = -40; x < 160; x += 24) {
    g.beginPath(); g.moveTo(x, 84); g.lineTo(x + 12, 84); g.lineTo(x + 52, 44); g.lineTo(x + 40, 44); g.fill();
  }
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(0, 10, 128, 4); g.fillRect(0, 114, 128, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function pickupMesh(kind: PickupKind): THREE.Group {
  const g = new THREE.Group();
  const col = PICKUP_COLOR[kind];
  const glow = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.4 });
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.25 });
  if (kind === 'health') {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), white));
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.14, 0.52), glow);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.52, 0.52), glow);
    g.add(a, b);
  } else if (kind === 'ammo') {
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.36, 0.38), new THREE.MeshStandardMaterial({ color: 0x4a5a32, roughness: 0.7 })));
    const band = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.08, 0.4), glow);
    g.add(band);
  } else if (kind === 'overcharge') {
    g.add(new THREE.Mesh(new THREE.OctahedronGeometry(0.36), glow));
  } else {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.6, 4), glow);
    cone.rotation.x = Math.PI / 2;
    g.add(cone);
  }
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.55, 0.75, 32),
    new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.name = 'ring';
  g.add(ring);
  return g;
}

interface Particle { m: THREE.Mesh; v: THREE.Vector3; life: number; max: number; spin: number }
interface Blast { flash: THREE.Mesh; light: THREE.PointLight; t: number }

export class Props {
  private scene: THREE.Scene;
  private pickups: { g: THREE.Group; ring: THREE.Object3D; base: Vec3 }[] = [];
  private barrels: THREE.Mesh[] = [];
  private padRings: { m: THREE.Mesh; phase: number; top: number }[] = [];
  private particles: Particle[] = [];
  private blasts: Blast[] = [];
  private debrisGeo = new THREE.BoxGeometry(0.12, 0.12, 0.12);
  private smokeGeo = new THREE.SphereGeometry(0.5, 8, 6);

  private owned: THREE.Object3D[] = [];
  private barrelMat = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.55, metalness: 0.3 });
  private barrelGeo = new THREE.CylinderGeometry(0.4, 0.4, 1.1, 16);
  private ringGeo = new THREE.RingGeometry(0.7, 0.95, 4, 1);

  constructor(scene: THREE.Scene) {
    this.scene = scene;
  }

  /** Rebuild pickups / barrels / pad rings for a map. */
  setMap(map: MapDef) {
    const scene = this.scene;
    for (const o of this.owned) scene.remove(o);
    this.owned = [];
    this.pickups = [];
    this.barrels = [];
    this.padRings = [];
    const keep = <T extends THREE.Object3D>(o: T) => { scene.add(o); this.owned.push(o); return o; };
    for (const p of map.pickups) {
      const g = pickupMesh(p.kind);
      g.position.set(p.pos[0], p.pos[1] + 0.7, p.pos[2]);
      keep(g);
      this.pickups.push({ g, ring: g.getObjectByName('ring')!, base: p.pos });
    }
    for (const b of map.barrels) {
      const m = new THREE.Mesh(this.barrelGeo, this.barrelMat);
      m.position.set(b.pos[0], b.pos[1] + 0.55, b.pos[2]);
      m.castShadow = true;
      m.receiveShadow = true;
      keep(m);
      this.barrels.push(m);
    }
    for (const pad of map.pads) {
      for (let i = 0; i < 2; i++) {
        const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({
          color: 0x29e3ff, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
        }));
        m.rotation.x = -Math.PI / 2;
        m.rotation.z = Math.PI / 4;
        m.position.set(pad.x, pad.top, pad.z);
        keep(m);
        this.padRings.push({ m, phase: i * 0.5, top: pad.top });
      }
    }
  }

  update(dt: number, hiddenPickups: ReadonlySet<number>, destroyedBarrels: ReadonlySet<number>) {
    const t = performance.now() / 1000;
    this.pickups.forEach((p, i) => {
      p.g.visible = !hiddenPickups.has(i);
      p.g.rotation.y = t * 1.6;
      p.g.position.y = p.base[1] + 0.7 + Math.sin(t * 2.4 + i) * 0.12;
      p.ring.position.y = -0.65 - Math.sin(t * 2.4 + i) * 0.12;
    });
    this.barrels.forEach((m, i) => { m.visible = !destroyedBarrels.has(i); });
    for (const r of this.padRings) {
      const k = (t * 0.9 + r.phase) % 1;
      r.m.position.y = r.top + 0.05 + k * 2.2;
      r.m.scale.setScalar(1 - k * 0.45);
      (r.m.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.v.y -= (p.spin ? 18 : -1.5) * dt; // debris falls, smoke rises
      p.m.position.addScaledVector(p.v, dt);
      p.m.rotation.x += p.spin * dt;
      const k = Math.max(0, p.life / p.max);
      const mat = p.m.material as THREE.MeshStandardMaterial;
      mat.opacity = k;
      if (!p.spin) p.m.scale.setScalar(1 + (1 - k) * 2.5);
      if (p.life <= 0) {
        this.scene.remove(p.m);
        mat.dispose();
        this.particles.splice(i, 1);
      }
    }
    for (let i = this.blasts.length - 1; i >= 0; i--) {
      const b = this.blasts[i];
      b.t += dt;
      const k = b.t / 0.35;
      b.flash.scale.setScalar(1 + k * 5);
      (b.flash.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - k);
      b.light.intensity = Math.max(0, 60 * (1 - k));
      if (k >= 1) {
        this.scene.remove(b.flash, b.light);
        (b.flash.material as THREE.Material).dispose();
        this.blasts.splice(i, 1);
      }
    }
  }

  explode(at: Vec3) {
    const flash = new THREE.Mesh(
      new THREE.SphereGeometry(0.8, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    flash.position.set(...at);
    const light = new THREE.PointLight(0xff8a30, 60, 18);
    light.position.set(...at);
    this.scene.add(flash, light);
    this.blasts.push({ flash, light, t: 0 });
    for (let i = 0; i < 18; i++) {
      const debris = i < 12;
      const mat = new THREE.MeshStandardMaterial({
        color: debris ? 0x2a2a2a : 0x6a6a72, emissive: debris ? 0xff5a10 : 0x000000, emissiveIntensity: 0.6,
        transparent: true, opacity: 1, depthWrite: !debris ? false : true,
      });
      const m = new THREE.Mesh(debris ? this.debrisGeo : this.smokeGeo, mat);
      m.position.set(at[0], at[1], at[2]);
      const a = Math.random() * Math.PI * 2, up = debris ? 6 + Math.random() * 8 : 1 + Math.random() * 2;
      const sp = debris ? 4 + Math.random() * 6 : 0.6 + Math.random();
      const life = debris ? 1.2 : 1.6 + Math.random();
      this.scene.add(m);
      this.particles.push({ m, v: new THREE.Vector3(Math.cos(a) * sp, up, Math.sin(a) * sp), life, max: life, spin: debris ? 8 + Math.random() * 10 : 0 });
    }
  }
}
