import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { getMap, type Box, type BoxKind, type MapDef, type Vec3 } from '../shared/map.ts';
import type { TimeOfDay } from '../shared/protocol.ts';
import { CAMOS } from '../shared/modes.ts';
import { GROUND_KINDS, NO_SHADOW, TILE, materialFor, skylineTexture } from './textures.ts';
import { Character } from './character.ts';
import { Post, type Quality } from './post.ts';
import { Snowfall, buildDecor, buildMountains, snowCaps, type DecorHandle } from './landscape.ts';
import { RoyaleScene } from './royale.ts';

function labelSprite(text: string, color: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.font = '700 30px "Chakra Petch", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(0,0,0,0.8)';
  g.strokeText(text, 128, 32);
  g.fillStyle = color;
  g.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: true, transparent: true, toneMapped: false }));
  s.scale.set(2, 0.5, 1);
  return s;
}

function canvasTex(size: number, draw: (g: CanvasRenderingContext2D, n: number) => void, srgb = true): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d')!, size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Star-burst muzzle flash. */
const FLASH_TEX = canvasTex(128, (g, n) => {
  const grd = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grd.addColorStop(0, 'rgba(255,255,230,1)');
  grd.addColorStop(0.25, 'rgba(255,210,90,0.9)');
  grd.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = grd;
  g.translate(n / 2, n / 2);
  for (let i = 0; i < 7; i++) {
    g.rotate((Math.PI * 2) / 7);
    g.beginPath();
    g.moveTo(-n * 0.05, 0); g.lineTo(0, -n * 0.5); g.lineTo(n * 0.05, 0);
    g.fill();
  }
  g.beginPath(); g.arc(0, 0, n * 0.22, 0, Math.PI * 2); g.fill();
});
/** Soft round spark / glow. */
const GLOW_TEX = canvasTex(64, (g, n) => {
  const grd = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,220,140,0.8)');
  grd.addColorStop(1, 'rgba(255,160,40,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, n, n);
});
/** Bullet hole decal. */
const HOLE_TEX = canvasTex(64, (g, n) => {
  const grd = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  grd.addColorStop(0, 'rgba(10,10,12,1)');
  grd.addColorStop(0.3, 'rgba(25,25,28,0.95)');
  grd.addColorStop(0.55, 'rgba(60,60,64,0.5)');
  grd.addColorStop(1, 'rgba(80,80,80,0)');
  g.fillStyle = grd;
  g.beginPath(); g.arc(n / 2, n / 2, n / 2, 0, Math.PI * 2); g.fill();
});
/** Procedural clouds (fbm-ish blobs). */
function cloudTexture(): THREE.CanvasTexture {
  return canvasTex(1024, (g, n) => {
    g.clearRect(0, 0, n, n);
    let seed = 11;
    const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 160; i++) {
      const x = r() * n, y = r() * n, rad = 30 + r() * 120;
      for (const [ox, oy] of [[0, 0], [n, 0], [-n, 0], [0, n], [0, -n]]) {
        const grd = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
        grd.addColorStop(0, `rgba(255,255,255,${0.10 + r() * 0.12})`);
        grd.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grd;
        g.beginPath(); g.arc(x + ox, y + oy, rad, 0, Math.PI * 2); g.fill();
      }
    }
  });
}

// Face definitions: normal, corner order (CCW from outside), and which world axes map to (u, v)
const FACES: { n: Vec3; corners: (b: Box) => Vec3[]; uv: [number, number] }[] = [
  { n: [1, 0, 0], corners: (b) => [[b.max[0], b.min[1], b.max[2]], [b.max[0], b.min[1], b.min[2]], [b.max[0], b.max[1], b.min[2]], [b.max[0], b.max[1], b.max[2]]], uv: [2, 1] },
  { n: [-1, 0, 0], corners: (b) => [[b.min[0], b.min[1], b.min[2]], [b.min[0], b.min[1], b.max[2]], [b.min[0], b.max[1], b.max[2]], [b.min[0], b.max[1], b.min[2]]], uv: [2, 1] },
  { n: [0, 1, 0], corners: (b) => [[b.min[0], b.max[1], b.max[2]], [b.max[0], b.max[1], b.max[2]], [b.max[0], b.max[1], b.min[2]], [b.min[0], b.max[1], b.min[2]]], uv: [0, 2] },
  { n: [0, -1, 0], corners: (b) => [[b.min[0], b.min[1], b.min[2]], [b.max[0], b.min[1], b.min[2]], [b.max[0], b.min[1], b.max[2]], [b.min[0], b.min[1], b.max[2]]], uv: [0, 2] },
  { n: [0, 0, 1], corners: (b) => [[b.min[0], b.min[1], b.max[2]], [b.max[0], b.min[1], b.max[2]], [b.max[0], b.max[1], b.max[2]], [b.min[0], b.max[1], b.max[2]]], uv: [0, 1] },
  { n: [0, 0, -1], corners: (b) => [[b.max[0], b.min[1], b.min[2]], [b.min[0], b.min[1], b.min[2]], [b.min[0], b.max[1], b.min[2]], [b.max[0], b.max[1], b.min[2]]], uv: [0, 1] },
];

/**
 * Merge many boxes into one BufferGeometry with world-space UVs, per-box tint colours
 * and a cheap baked "contact shadow": side faces darken towards their base.
 */
function mergeBoxes(list: readonly Box[], tile: number, groundOnlyTop: boolean, contactAo = true): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const c = new THREE.Color();
  for (const b of list) {
    c.set(b.tint ?? 0xffffff);
    const grounded = b.min[1] <= 0.05;
    for (let f = 0; f < 6; f++) {
      const face = FACES[f];
      if (groundOnlyTop && f !== 2) continue;
      if (f === 3 && b.min[1] <= 0.001) continue; // bottom face resting on the ground
      const base = pos.length / 3;
      const side = f !== 2 && f !== 3;
      for (const p of face.corners(b)) {
        pos.push(p[0], p[1], p[2]);
        nor.push(face.n[0], face.n[1], face.n[2]);
        uv.push(p[face.uv[0]] / tile, p[face.uv[1]] / tile);
        const ao = contactAo && side && p[1] === b.min[1] ? (grounded ? 0.5 : 0.75) : f === 3 ? 0.6 : 1;
        col.push(c.r * ao, c.g * ao, c.b * ao);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export interface Avatar {
  styleKey: string;
  baseColor: THREE.Color;
  char: Character;
  group: THREE.Group;
  label: THREE.Sprite;
  flash: THREE.Sprite;
  flashT: number;
  deadT: number;
}

interface Fx { obj: THREE.Object3D; life: number; max: number; mat: THREE.Material & { opacity: number }; vel?: THREE.Vector3 }

const SKY_VERT = 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }';
const SKY_FRAG = `
  uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunColor; uniform float sunSize;
  varying vec3 vDir;
  void main(){
    vec3 d = normalize(vDir);
    float h = clamp(d.y * 1.5 + 0.08, 0.0, 1.0);
    vec3 col = mix(bottom, top, pow(h, 0.8));
    float s = max(dot(d, normalize(sunDir)), 0.0);
    col += sunColor * (pow(s, 900.0 / sunSize) * 2.5 + pow(s, 12.0) * 0.35 + pow(s, 3.0) * 0.08);
    gl_FragColor = vec4(col, 1.0);
  }`;

export class World {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(90, 1, 0.05, 600);
  vmScene = new THREE.Scene();
  vmCamera = new THREE.PerspectiveCamera(65, 1, 0.01, 10);
  avatars = new Map<number, Avatar>();
  post: Post;
  private fx: Fx[] = [];
  private decals: THREE.Mesh[] = [];
  private decalMat = new THREE.MeshStandardMaterial({ map: HOLE_TEX, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.9 });
  private decalGeo = new THREE.PlaneGeometry(0.16, 0.16);
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private skyMat: THREE.ShaderMaterial;
  private clouds: THREE.Mesh;
  private skylineMat: THREE.MeshStandardMaterial;
  private sunOffset = new THREE.Vector3(35, 70, 22);
  private lamps: THREE.PointLight[] = [];
  tod: TimeOfDay = 'day';
  map: MapDef = getMap('downtown');
  private mapGroup = new THREE.Group();
  private hpMesh: THREE.Mesh;
  private hpBeam: THREE.Mesh;
  private snowfall = new Snowfall();
  private decor: DecorHandle | null = null;
  private cityGround!: THREE.Mesh;
  private sky!: THREE.Mesh;
  /** Battle-royale island scene (terrain, sea, trees, storm, loot), when the map has terrain. */
  royale: RoyaleScene | null = null;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.92;
    this.renderer.autoClear = false;
    container.appendChild(this.renderer.domElement);

    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    this.scene.background = new THREE.Color(0x2a3a66);
    this.scene.fog = new THREE.Fog(0x31426e, 70, 320);

    // Image-based lighting: soft studio reflections on metals, paint and water
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.45;
    this.vmScene.environment = env;
    this.vmScene.environmentIntensity = 0.8;

    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, fog: false, depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(0x3d6fd6) }, bottom: { value: new THREE.Color(0x31426e) },
        sunDir: { value: new THREE.Vector3(0.4, 0.8, 0.25) }, sunColor: { value: new THREE.Color(0xfff1d6) }, sunSize: { value: 1 },
      },
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
    });
    this.skyMat.depthTest = false;
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), this.skyMat);
    this.sky.renderOrder = -10;
    this.scene.add(this.sky);
    const cloudTex = cloudTexture();
    cloudTex.wrapS = cloudTex.wrapT = THREE.RepeatWrapping;
    cloudTex.repeat.set(3, 3);
    this.clouds = new THREE.Mesh(
      new THREE.SphereGeometry(470, 32, 12, 0, Math.PI * 2, 0, Math.PI * 0.42),
      new THREE.MeshBasicMaterial({ map: cloudTex, transparent: true, side: THREE.BackSide, fog: false, depthWrite: false, opacity: 0.9 }),
    );
    this.scene.add(this.clouds);

    this.hemi = new THREE.HemisphereLight(0xc4d4ff, 0x4a4250, 1.6);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff1d6, 3.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 200 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);
    this.followShadow(0, 0);

    this.scene.add(this.mapGroup);
    const tex = skylineTexture();
    this.skylineMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.4, roughness: 0.9 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.MeshStandardMaterial({ color: 0x23262e, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -3.6;
    this.scene.add(ground);
    this.cityGround = ground;
    this.snowfall.points.visible = false;
    this.scene.add(this.snowfall.points);
    // Hardpoint zone visuals (shown only in Hardpoint mode)
    this.hpMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(1, 1, 2.5, 48, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.hpBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.25, 0.25, 60, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.hpMesh.visible = this.hpBeam.visible = false;
    this.scene.add(this.hpMesh, this.hpBeam);
    this.setMap(this.map);

    this.vmScene.add(new THREE.HemisphereLight(0xc8d6ff, 0x30283a, 1.6));
    const vmSun = new THREE.DirectionalLight(0xffffff, 2.2);
    vmSun.position.set(1, 2, 1);
    this.vmScene.add(vmSun);

    this.post = new Post(this.renderer, this.scene, this.camera);
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Swap the whole level: geometry, skyline and lamps. */
  setMap(map: MapDef) {
    this.map = map;
    for (const c of [...this.mapGroup.children]) {
      this.mapGroup.remove(c);
      if (c instanceof THREE.Mesh) c.geometry.dispose();
    }
    for (const d of this.decals) this.scene.remove(d);
    this.decals = [];
    this.lamps = [];
    this.royale?.dispose(this.scene);
    this.royale = null;
    const open = !!map.terrain;
    this.camera.near = open ? 0.1 : 0.05;
    this.camera.far = open ? 1900 : 600;
    this.camera.updateProjectionMatrix();
    this.buildMap();
    this.buildSkyline();
    this.setTimeOfDay(this.tod);
  }

  /** Hardpoint zone marker; owner -1 neutral, 0/1 team, contested flashes red. */
  setHardpoint(hp: { x: number; y: number; z: number; r: number } | null, owner: number, contested: boolean) {
    this.hpMesh.visible = this.hpBeam.visible = !!hp;
    if (!hp) return;
    this.hpMesh.position.set(hp.x, hp.y + 1.25, hp.z);
    this.hpMesh.scale.set(hp.r, 1, hp.r);
    this.hpBeam.position.set(hp.x, hp.y + 30, hp.z);
    const col = contested ? (Math.floor(performance.now() / 250) % 2 ? 0xff3b4e : 0xffffff) : owner === 0 ? 0xffd400 : owner === 1 ? 0x29e3ff : 0xffffff;
    (this.hpMesh.material as THREE.MeshBasicMaterial).color.setHex(col);
    (this.hpBeam.material as THREE.MeshBasicMaterial).color.setHex(col);
  }

  private buildMap() {
    const aniso = this.renderer.capabilities.getMaxAnisotropy();
    const byKind = new Map<BoxKind, Box[]>();
    for (const b of this.map.boxes) {
      const l = byKind.get(b.kind);
      if (l) l.push(b); else byKind.set(b.kind, [b]);
    }
    // Snow maps: lay a thin snow cap on every exposed top surface
    if (this.map.theme?.snow) {
      const caps = snowCaps(this.map.boxes);
      byKind.set('snowpile', [...(byKind.get('snowpile') ?? []), ...caps]);
    }
    byKind.delete('clip'); // invisible colliders
    for (const [kind, list] of byKind) {
      const glowing = kind === 'trim' || kind === 'pad' || kind === 'water';
      const mesh = new THREE.Mesh(mergeBoxes(list, TILE[kind], GROUND_KINDS.has(kind), !glowing), materialFor(kind, aniso));
      mesh.castShadow = !NO_SHADOW.has(kind);
      mesh.receiveShadow = true;
      this.mapGroup.add(mesh);
    }
  }

  /** Non-colliding city backdrop outside the arena walls. */
  private buildSkyline() {
    this.decor = this.map.decor?.length ? buildDecor(this.map.decor) : null;
    if (this.decor) this.mapGroup.add(this.decor.group);
    this.snowfall.points.visible = !!this.map.theme?.snow;
    if (this.map.terrain) {
      this.cityGround.visible = false;
      this.royale = new RoyaleScene(this.map);
      this.scene.add(this.royale.group);
      return;
    }
    const mountains = this.map.theme?.backdrop === 'mountains';
    this.cityGround.visible = !mountains;
    if (mountains) {
      this.mapGroup.add(buildMountains(this.map.half + 2, this.map.skyline.outer + 200, !!this.map.theme?.snow));
      return;
    }
    const out: Box[] = [];
    let seed = 7;
    const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let a = 0; a < Math.PI * 2; a += 0.09) {
      const dist = this.map.skyline.inner + r() * (this.map.skyline.outer - this.map.skyline.inner);
      const w = 14 + r() * 22, d = 14 + r() * 22, h = 20 + r() * 60;
      const x = Math.cos(a) * dist, z = Math.sin(a) * dist;
      out.push({ min: [x - w / 2, 0, z - d / 2], max: [x + w / 2, h, z + d / 2], kind: 'concrete' });
    }
    this.mapGroup.add(new THREE.Mesh(mergeBoxes(out, 12, false, false), this.skylineMat));
    const heads = this.map.boxes.filter((b) => b.kind === 'trim' && b.max[0] - b.min[0] < 1.2 && b.min[1] > 3).slice(0, 6);
    for (const b of heads) {
      const l = new THREE.PointLight(0xffd9a0, 0, 26, 1.6);
      l.position.set((b.min[0] + b.max[0]) / 2, b.min[1] - 0.4, (b.min[2] + b.max[2]) / 2);
      this.mapGroup.add(l);
      this.lamps.push(l);
    }
  }

  /** Keep the shadow frustum centred on the player (snapped to texels to avoid shimmering). */
  followShadow(x: number, z: number) {
    const texel = 90 / this.sun.shadow.mapSize.x;
    const sx = Math.round(x / texel) * texel, sz = Math.round(z / texel) * texel;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx + this.sunOffset.x, this.sunOffset.y, sz + this.sunOffset.z);
    this.sun.target.updateMatrixWorld();
  }

  /** Lighting preset per match: day, sunset or night. Returns the billboard glow to use. */
  setTimeOfDay(tod: TimeOfDay): number {
    this.tod = tod;
    const P = {
      day: { top: 0x3f7fe0, bottom: 0xb6d2f0, fog: 0xb4cdea, near: 55, far: 290, hemiSky: 0xc8d8ff, hemiGround: 0x5a5060, hemi: 1.3, sun: 0xfff0d8, sunI: 3.2, off: [35, 70, 22], skyline: 0.1, lamps: 0, glow: 0.45, env: 0.5, clouds: 0.9, cloudTint: 0xffffff },
      sunset: { top: 0x26357a, bottom: 0xff9a5c, fog: 0xd98c6c, near: 70, far: 320, hemiSky: 0xffc8a0, hemiGround: 0x3a2a40, hemi: 1.2, sun: 0xff9850, sunI: 3.0, off: [80, 22, 12], skyline: 0.5, lamps: 25, glow: 0.75, env: 0.35, clouds: 0.85, cloudTint: 0xffb38a },
      night: { top: 0x040812, bottom: 0x18213d, fog: 0x141c34, near: 55, far: 240, hemiSky: 0x8a9ad0, hemiGround: 0x241e2c, hemi: 1.0, sun: 0xb8c8ff, sunI: 1.2, off: [-30, 60, 40], skyline: 1.0, lamps: 60, glow: 1.25, env: 0.25, clouds: 0.25, cloudTint: 0x8090c0 },
    }[tod];
    (this.skyMat.uniforms.top.value as THREE.Color).setHex(P.top);
    (this.skyMat.uniforms.bottom.value as THREE.Color).setHex(P.bottom);
    (this.skyMat.uniforms.sunColor.value as THREE.Color).setHex(tod === 'night' ? 0x9fb0e0 : P.sun);
    (this.skyMat.uniforms.sunDir.value as THREE.Vector3).set(P.off[0], P.off[1], P.off[2]).normalize();
    this.skyMat.uniforms.sunSize.value = tod === 'night' ? 0.6 : 1;
    (this.scene.background as THREE.Color).setHex(P.bottom);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.setHex(P.fog); fog.near = P.near; fog.far = P.far;
    if (this.map.terrain) { fog.near = 180; fog.far = tod === 'night' ? 700 : 1250; } // open island: long sightlines, hazy horizon
    this.hemi.color.setHex(P.hemiSky); this.hemi.groundColor.setHex(P.hemiGround); this.hemi.intensity = P.hemi;
    this.sun.color.setHex(P.sun); this.sun.intensity = P.sunI;
    this.sunOffset.set(P.off[0], P.off[1], P.off[2]);
    this.skylineMat.emissiveIntensity = P.skyline;
    this.scene.environmentIntensity = P.env;
    const cm = this.clouds.material as THREE.MeshBasicMaterial;
    cm.opacity = P.clouds;
    cm.color.setHex(P.cloudTint);
    for (const l of this.lamps) l.intensity = P.lamps;
    const trim = materialFor('trim', 1) as THREE.MeshStandardMaterial;
    trim.emissiveIntensity = tod === 'night' ? 4 : 3.4;
    (materialFor('pad', 1) as THREE.MeshStandardMaterial).emissiveIntensity = tod === 'night' ? 3 : 3.2;
    this.post?.setNight(tod === 'night');
    return P.glow;
  }

  setQuality(q: Quality) {
    const dpr = devicePixelRatio;
    this.renderer.setPixelRatio(q === 'ultra' ? Math.min(dpr, 2) : q === 'high' ? Math.min(dpr, 1.5) : q === 'medium' ? Math.min(dpr, 1.25) : 1);
    this.sun.castShadow = q !== 'low';
    const sm = q === 'ultra' ? 4096 : 2048;
    if (this.sun.shadow.mapSize.x !== sm) {
      this.sun.shadow.mapSize.set(sm, sm);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    this.post.setQuality(q);
    this.resize();
  }

  get anisotropy() { return this.renderer.capabilities.getMaxAnisotropy(); }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = this.vmCamera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.vmCamera.updateProjectionMatrix();
    this.post?.resize();
  }

  // ------------------------------------------------------------- avatars

  getAvatar(id: number, name: string, hero = 0): Avatar {
    let a = this.avatars.get(id);
    if (a && a.char.hero === hero) return a;
    if (a) { this.scene.remove(a.group); this.avatars.delete(id); } // hero changed: rebuild
    const color = new THREE.Color().setHSL((id * 0.618034) % 1, 0.65, 0.5);
    const char = new Character(color, hero);
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: FLASH_TEX, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
    flash.scale.setScalar(0.55);
    flash.visible = false;
    char.muzzle.add(flash);
    const label = labelSprite(name, '#' + color.clone().offsetHSL(0, 0, 0.2).getHexString());
    label.position.y = 2.25;
    char.root.add(label);
    this.scene.add(char.root);
    a = { styleKey: '', baseColor: color, char, group: char.root, label, flash, flashT: 0, deadT: 0 };
    this.avatars.set(id, a);
    return a;
  }

  /** Team colours + name tag colour (friend/enemy/clanmate) + level badge + weapon camo. */
  styleAvatar(a: Avatar, name: string, team: number, myTeam: number, level: number, clan = '', myClan = '', camo = 0) {
    const key = `${team}|${myTeam}|${level}|${name}|${clan}|${myClan}|${camo}`;
    if (key === a.styleKey) return;
    a.styleKey = key;
    const cm = CAMOS[camo];
    const gun = a.char.gunMat;
    gun.color.setHex(cm?.color ?? 0x1a1d26);
    gun.emissive.setHex(cm?.glow && cm.color ? cm.color : 0x000000);
    gun.emissiveIntensity = cm?.glow ? 0.4 : 0;
    a.char.accent.color.copy(team === 0 ? new THREE.Color(0xe8b818) : team === 1 ? new THREE.Color(0x1fa2d8) : a.baseColor);
    const friendly = team >= 0 && team === myTeam;
    const clanmate = !!clan && clan === myClan;
    const tagColor = clanmate ? '#7dffa0' : team < 0 ? '#' + a.baseColor.clone().offsetHSL(0, 0, 0.2).getHexString() : friendly ? '#7dc4ff' : '#ff6b6b';
    const old = a.label;
    a.label = labelSprite(`${clan ? `[${clan}] ` : ''}${name}${level > 0 ? ` · ${level}` : ''}`, tagColor);
    a.label.position.copy(old.position);
    a.group.remove(old);
    old.material.map?.dispose();
    old.material.dispose();
    a.group.add(a.label);
  }

  poseAvatar(
    a: Avatar, dt: number,
    s: { x: number; y: number; z: number; yaw: number; pitch: number; crouch: boolean; ground: boolean; alive: boolean },
    shield = false, overcharged = false,
  ) {
    // Keep dead bodies visible for a moment so the death animation plays
    a.deadT = s.alive ? 0 : a.deadT + dt;
    a.group.visible = s.alive || a.deadT < 1.4;
    a.label.visible = s.alive;
    a.char.update(dt, s);
    const m = a.char.accent;
    m.emissive.setHex(shield ? 0x29e3ff : overcharged ? 0xff6a1a : 0x000000);
    m.emissiveIntensity = shield || overcharged ? 0.6 + Math.sin(performance.now() / 120) * 0.3 : 0;
    a.label.position.y = s.crouch ? 1.75 : 2.25;
  }

  muzzleFlash(id: number) {
    const a = this.avatars.get(id);
    if (!a) return;
    a.flash.visible = true;
    a.flash.material.rotation = Math.random() * Math.PI;
    a.flashT = 0.05;
  }

  prune(keep: Set<number>) {
    for (const [id, a] of this.avatars) {
      if (keep.has(id)) continue;
      this.scene.remove(a.group);
      this.avatars.delete(id);
    }
  }

  // ------------------------------------------------------------- effects

  tracer(from: Vec3, to: Vec3, color = 0xffd400) {
    const geom = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...from), new THREE.Vector3(...to)]);
    const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, toneMapped: false });
    const line = new THREE.Line(geom, mat);
    this.scene.add(line);
    this.fx.push({ obj: line, life: 0.07, max: 0.07, mat });
  }

  /** Surface normal of the map box face nearest to a hit point. */
  private normalAt(p: Vec3): Vec3 | null {
    let best: Vec3 | null = null, bestD = 0.06;
    for (const b of this.map.boxes) {
      if (p[0] < b.min[0] - 0.05 || p[0] > b.max[0] + 0.05 || p[1] < b.min[1] - 0.05 || p[1] > b.max[1] + 0.05 || p[2] < b.min[2] - 0.05 || p[2] > b.max[2] + 0.05) continue;
      const cand: [number, Vec3][] = [
        [Math.abs(p[0] - b.min[0]), [-1, 0, 0]], [Math.abs(p[0] - b.max[0]), [1, 0, 0]],
        [Math.abs(p[1] - b.min[1]), [0, -1, 0]], [Math.abs(p[1] - b.max[1]), [0, 1, 0]],
        [Math.abs(p[2] - b.min[2]), [0, 0, -1]], [Math.abs(p[2] - b.max[2]), [0, 0, 1]],
      ];
      for (const [d, n] of cand) if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  /** Spark burst + bullet-hole decal on the surface that was hit. */
  impact(at: Vec3, decal = true) {
    const hitN = this.normalAt(at);
    const n = hitN ?? [0, 1, 0];
    const nv = new THREE.Vector3(...n);
    for (let i = 0; i < 6; i++) {
      const mat = new THREE.SpriteMaterial({ map: GLOW_TEX, color: 0xffd28a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false });
      const sp = new THREE.Sprite(mat);
      sp.scale.setScalar(0.06 + Math.random() * 0.05);
      sp.position.set(...at);
      const v = nv.clone().multiplyScalar(2 + Math.random() * 3).add(new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 2, (Math.random() - 0.5) * 4));
      this.scene.add(sp);
      this.fx.push({ obj: sp, life: 0.25 + Math.random() * 0.15, max: 0.4, mat, vel: v });
    }
    const puff = new THREE.SpriteMaterial({ map: GLOW_TEX, color: 0x9a9a9a, depthWrite: false, transparent: true, opacity: 0.5 });
    const ps = new THREE.Sprite(puff);
    ps.scale.setScalar(0.35);
    ps.position.set(at[0] + n[0] * 0.1, at[1] + n[1] * 0.1, at[2] + n[2] * 0.1);
    this.scene.add(ps);
    this.fx.push({ obj: ps, life: 0.5, max: 0.5, mat: puff, vel: nv.clone().multiplyScalar(0.6) });
    if (!decal || !hitN) return; // hit a player, not a wall
    const d = new THREE.Mesh(this.decalGeo, this.decalMat);
    d.position.set(at[0] + n[0] * 0.01, at[1] + n[1] * 0.01, at[2] + n[2] * 0.01);
    d.lookAt(d.position.clone().add(nv));
    d.rotateZ(Math.random() * Math.PI);
    d.scale.setScalar(0.8 + Math.random() * 0.5);
    this.scene.add(d);
    this.decals.push(d);
    if (this.decals.length > 160) this.scene.remove(this.decals.shift()!);
  }

  update(dt: number) {
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.life -= dt;
      f.mat.opacity = Math.max(0, f.life / f.max);
      if (f.vel) {
        f.vel.y -= 9 * dt;
        f.obj.position.addScaledVector(f.vel, dt);
      }
      if (f.life <= 0) {
        this.scene.remove(f.obj);
        if (f.obj instanceof THREE.Line) f.obj.geometry.dispose();
        f.mat.dispose();
        this.fx.splice(i, 1);
      }
    }
    for (const a of this.avatars.values()) {
      if (a.flashT > 0 && (a.flashT -= dt) <= 0) a.flash.visible = false;
    }
    this.clouds.rotation.y += dt * 0.004;
    this.sky.position.copy(this.camera.position);
    this.clouds.position.copy(this.camera.position);
    if (this.snowfall.points.visible) this.snowfall.update(dt, this.camera.position);
    this.decor?.update(performance.now() / 1000);
  }

  render() {
    this.renderer.clear();
    this.post.render(this.scene, this.camera);
    this.renderer.clearDepth();
    this.renderer.render(this.vmScene, this.vmCamera);
  }
}
