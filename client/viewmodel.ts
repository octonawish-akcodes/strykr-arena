import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

type BoxFn = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => THREE.Mesh;

interface GunModel { group: THREE.Group; muzzleZ: number; sightY: number; kick: number; foreZ: number; ejects: boolean }

const dark = new THREE.MeshStandardMaterial({ color: 0x2c3247, roughness: 0.42, metalness: 0.55 });
const mid = new THREE.MeshStandardMaterial({ color: 0x59648c, roughness: 0.5, metalness: 0.35 });
const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.75 });
const glow = (c: number) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 2.2 });
const sleeve = new THREE.MeshStandardMaterial({ color: 0x2f3546, roughness: 0.9 });
const glove = new THREE.MeshStandardMaterial({ color: 0x1b1d24, roughness: 0.65 });
const accentMat = new THREE.MeshStandardMaterial({ color: 0xffd400, roughness: 0.5 });
const brass = new THREE.MeshStandardMaterial({ color: 0xd8a640, roughness: 0.3, metalness: 0.9 });

/** Apply a weapon camo to the first-person guns (null = factory finish). */
export function setCamo(color: number | null, shine: boolean) {
  mid.color.setHex(color ?? 0x59648c);
  dark.color.setHex(color === null ? 0x2c3247 : new THREE.Color(color).multiplyScalar(0.45).getHex());
  mid.emissive.setHex(shine && color !== null ? color : 0x000000);
  mid.emissiveIntensity = shine ? 0.25 : 0;
  mid.metalness = shine ? 0.7 : 0.35;
}

/** Sleeve accent follows your team colour. */
export function setArmAccent(color: number) { accentMat.color.setHex(color); }
/** Sleeves + hands follow your hero's outfit. */
export function setArmStyle(jacket: number, skin: number) { sleeve.color.setHex(jacket); glove.color.setHex(skin); }

const rgeo = new Map<string, THREE.BufferGeometry>();
function rounded(w: number, h: number, d: number) {
  const k = `${w}|${h}|${d}`;
  let g = rgeo.get(k);
  if (!g) { g = new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.22); rgeo.set(k, g); }
  return g;
}

function model(build: (box: BoxFn) => Omit<GunModel, 'group'>): GunModel {
  const group = new THREE.Group();
  const box: BoxFn = (w, h, d, m, x, y, z) => {
    const mesh = new THREE.Mesh(rounded(w, h, d), m);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  return { group, ...build(box) };
}

const FLASH_TEX = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,235,1)');
  grd.addColorStop(0.3, 'rgba(255,205,90,0.9)');
  grd.addColorStop(1, 'rgba(255,110,20,0)');
  g.fillStyle = grd;
  g.translate(64, 64);
  for (let i = 0; i < 6; i++) {
    g.rotate(Math.PI / 3);
    g.beginPath(); g.moveTo(-5, 0); g.lineTo(0, -64); g.lineTo(5, 0); g.fill();
  }
  g.beginPath(); g.arc(0, 0, 26, 0, Math.PI * 2); g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();

interface Shell { m: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3; life: number }

/** First-person weapons + arms, rendered in their own scene so they never clip walls. */
export class Viewmodel {
  group = new THREE.Group();
  private guns: GunModel[];
  private current = 0;
  private flash: THREE.Sprite;
  private light: THREE.PointLight;
  private armR = new THREE.Group();
  private armL = new THREE.Group();
  private shells: Shell[] = [];
  private shellGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.026, 8);
  private scene: THREE.Scene;
  private recoil = 0;
  private flashT = 0;
  adsT = 0;
  private reloadT = 0;
  private bobT = 0;
  private swayX = 0;
  private swayY = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.guns = [
      // 0 — VOLT AR
      model((b) => {
        b(0.07, 0.09, 0.42, mid, 0, 0, 0);
        b(0.035, 0.035, 0.34, dark, 0, 0.012, -0.36);
        b(0.06, 0.06, 0.18, dark, 0, -0.005, -0.25);
        b(0.045, 0.13, 0.07, dark, 0, -0.1, -0.04).rotation.x = 0.25;
        b(0.04, 0.1, 0.05, dark, 0, -0.08, 0.12).rotation.x = -0.3;
        b(0.055, 0.08, 0.17, mid, 0, -0.01, 0.27);
        b(0.03, 0.035, 0.08, dark, 0, 0.065, -0.02);
        b(0.02, 0.012, 0.36, dark, 0, 0.05, -0.05); // top rail
        b(0.008, 0.008, 0.4, glow(0xffd400), 0.036, 0.02, -0.02);
        b(0.012, 0.012, 0.012, glow(0xff3b30), 0, 0.088, -0.02);
        return { muzzleZ: -0.54, sightY: 0.088, kick: 1, foreZ: -0.25, ejects: true };
      }),
      // 1 — HORNET SMG
      model((b) => {
        b(0.065, 0.085, 0.3, mid, 0, 0, 0);
        b(0.03, 0.03, 0.16, dark, 0, 0.01, -0.22);
        b(0.04, 0.2, 0.05, dark, 0, -0.13, -0.06);
        b(0.04, 0.1, 0.05, dark, 0, -0.08, 0.08).rotation.x = -0.3;
        b(0.03, 0.03, 0.18, dark, 0, -0.01, 0.22);
        b(0.025, 0.03, 0.05, dark, 0, 0.058, -0.05);
        b(0.05, 0.05, 0.1, dark, 0, -0.04, -0.16); // fore grip block
        b(0.008, 0.008, 0.28, glow(0x29e3ff), 0.034, 0.02, 0);
        b(0.012, 0.012, 0.012, glow(0x29e3ff), 0, 0.08, -0.05);
        return { muzzleZ: -0.31, sightY: 0.08, kick: 0.6, foreZ: -0.16, ejects: true };
      }),
      // 2 — LONGBOLT sniper
      model((b) => {
        b(0.07, 0.09, 0.5, mid, 0, 0, 0.02);
        b(0.03, 0.03, 0.62, dark, 0, 0.012, -0.52);
        b(0.06, 0.06, 0.3, dark, 0, 0.09, -0.02);
        b(0.075, 0.075, 0.05, dark, 0, 0.09, -0.17);
        b(0.07, 0.07, 0.04, dark, 0, 0.09, 0.13);
        b(0.04, 0.12, 0.06, dark, 0, -0.1, 0.0).rotation.x = 0.15;
        b(0.06, 0.1, 0.22, mid, 0, -0.02, 0.33);
        b(0.05, 0.015, 0.015, dark, 0.05, 0.02, 0.08);
        b(0.008, 0.008, 0.45, glow(0xff3d9a), 0.036, 0.02, 0.02);
        return { muzzleZ: -0.84, sightY: 0.09, kick: 2.2, foreZ: -0.3, ejects: true };
      }),
      // 3 — BREACHER shotgun
      model((b) => {
        b(0.08, 0.1, 0.36, mid, 0, 0, 0.02);
        b(0.045, 0.045, 0.46, dark, 0, 0.02, -0.38);
        b(0.035, 0.035, 0.4, dark, 0, -0.03, -0.34);
        b(0.065, 0.065, 0.17, wood, 0, -0.03, -0.3);
        b(0.06, 0.11, 0.22, wood, 0, -0.03, 0.3);
        b(0.012, 0.012, 0.012, glow(0xff8a3d), 0, 0.05, -0.6);
        b(0.008, 0.008, 0.32, glow(0xff8a3d), 0.042, 0.02, 0.02);
        return { muzzleZ: -0.62, sightY: 0.05, kick: 2, foreZ: -0.3, ejects: false };
      }),
    ];
    for (const g of this.guns) { g.group.visible = false; this.group.add(g.group); }
    this.guns[0].group.visible = true;

    // Arms: gloves on the grip and fore-end, sleeves running back out of view
    const arm = (g: THREE.Group, side: number) => {
      const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
        const mesh = new THREE.Mesh(geo, m);
        mesh.position.set(x, y, z);
        g.add(mesh);
        return mesh;
      };
      add(rounded(0.075, 0.08, 0.1), glove, 0, 0, 0); // hand
      add(rounded(0.026, 0.06, 0.026), glove, side * -0.035, 0.025, -0.035); // thumb
      // forearm runs back, down and outward so it enters the screen from the bottom corner
      const fore = add(rounded(0.095, 0.095, 0.5), sleeve, side * 0.06, -0.08, 0.27);
      fore.rotation.set(0.42, side * 0.32, 0);
      const cuff = add(rounded(0.1, 0.1, 0.05), accentMat, side * 0.02, -0.02, 0.06);
      cuff.rotation.set(0.42, side * 0.32, 0);
      this.group.add(g);
    };
    arm(this.armR, 1);
    arm(this.armL, -1);

    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: FLASH_TEX, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false,
    }));
    this.flash.visible = false;
    this.group.add(this.flash);
    this.light = new THREE.PointLight(0xffc040, 0, 2);
    this.group.add(this.light);
    this.group.scale.setScalar(0.7);
    scene.add(this.group);
  }

  /** Mouse movement this frame, for weapon sway. */
  look(dx: number, dy: number) {
    this.swayX = Math.max(-0.04, Math.min(0.04, this.swayX - dx * 0.00012));
    this.swayY = Math.max(-0.04, Math.min(0.04, this.swayY + dy * 0.00012));
  }

  kick(weapon: number) {
    const g = this.guns[weapon];
    this.recoil = Math.min(this.recoil + 0.6 * g.kick, 2.2);
    this.flashT = weapon === 2 || weapon === 3 ? 0.07 : 0.045;
    this.flash.material.rotation = Math.random() * Math.PI;
    this.flash.scale.setScalar((weapon === 3 ? 0.42 : weapon === 2 ? 0.36 : 0.26) * (0.85 + Math.random() * 0.3));
    if (g.ejects) {
      const m = new THREE.Mesh(this.shellGeo, brass);
      m.position.copy(this.group.position).add(new THREE.Vector3(0.03, 0.03, -0.02));
      m.rotation.z = Math.PI / 2;
      this.scene.add(m);
      this.shells.push({
        m, life: 0.7,
        v: new THREE.Vector3(0.55 + Math.random() * 0.3, 0.6 + Math.random() * 0.3, 0.15),
        spin: new THREE.Vector3(Math.random() * 20, Math.random() * 20, 15),
      });
    }
  }

  update(
    dt: number, weapon: number, speed: number, grounded: boolean, aiming: boolean, reloading: boolean,
    switching: number, // 0..1 (1 = just started switching)
  ) {
    if (weapon !== this.current) {
      this.guns[this.current].group.visible = false;
      this.guns[weapon].group.visible = true;
      this.current = weapon;
    }
    const g = this.guns[weapon];
    this.flash.position.set(0, 0.012, g.muzzleZ - 0.03);
    this.light.position.set(0, 0, g.muzzleZ - 0.05);
    // Hands: right on the grip, left on the fore-end (slides back while reloading)
    this.armR.position.set(0.01, -0.1, 0.1);
    this.armR.rotation.set(0, 0, 0);
    this.armL.position.set(-0.015, -0.05, g.foreZ + this.reloadT * 0.18);
    this.armL.rotation.set(0, 0, 0.2);

    this.adsT += ((aiming ? 1 : 0) - this.adsT) * Math.min(1, dt * 14);
    this.reloadT += ((reloading ? 1 : 0) - this.reloadT) * Math.min(1, dt * 10);
    this.recoil *= Math.exp(-dt * 12);
    this.swayX *= Math.exp(-dt * 8);
    this.swayY *= Math.exp(-dt * 8);
    const moving = grounded ? Math.min(speed / 8.5, 1.5) : 0;
    this.bobT += dt * (6 + speed);
    const bob = (1 - this.adsT * 0.85) * moving;
    const sway = 1 - this.adsT * 0.8;

    const hipX = 0.2, hipY = -0.2, hipZ = -0.52;
    const adsX = 0, adsY = -g.sightY * 0.7, adsZ = -0.34;
    const k = this.adsT;
    this.group.position.set(hipX + (adsX - hipX) * k, hipY + (adsY - hipY) * k, hipZ + (adsZ - hipZ) * k);
    this.group.position.x += Math.cos(this.bobT) * 0.012 * bob + this.swayX * sway;
    this.group.position.y += Math.abs(Math.sin(this.bobT)) * 0.014 * bob - this.reloadT * 0.08 - switching * 0.25 + this.swayY * sway
      + (grounded ? 0 : 0.012);
    this.group.position.z += this.recoil * 0.04;
    this.group.rotation.set(
      this.recoil * 0.05 - this.reloadT * 0.7 - switching * 0.6 + this.swayY * 2 * sway,
      this.swayX * 2.5 * sway,
      this.reloadT * 0.4 + this.swayX * 1.5 * sway,
    );

    this.flashT -= dt;
    const on = this.flashT > 0;
    this.flash.visible = on;
    this.light.intensity = on ? 4 : 0;

    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.life -= dt;
      s.v.y -= 4 * dt;
      s.m.position.addScaledVector(s.v, dt);
      s.m.rotation.x += s.spin.x * dt; s.m.rotation.y += s.spin.y * dt;
      if (s.life <= 0) { this.scene.remove(s.m); this.shells.splice(i, 1); }
    }
  }
}
