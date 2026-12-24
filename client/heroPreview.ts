// Live 3D hero showcase for the menu (its own tiny renderer + scene).
import * as THREE from 'three';
import { Character } from './character.ts';

export class HeroPreview {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 20);
  private char: Character | null = null;
  private hero = -1;
  private t = 0;
  private running = false;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x3a3050, 2.2));
    const key = new THREE.DirectionalLight(0xffffff, 3);
    key.position.set(2, 3, -3);
    const rim = new THREE.DirectionalLight(0x29e3ff, 4);
    rim.position.set(-2, 2, 3);
    this.scene.add(key, rim);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.75, 48), new THREE.MeshBasicMaterial({ color: 0x29e3ff, transparent: true, opacity: 0.18 }));
    disc.rotation.x = -Math.PI / 2;
    this.scene.add(disc);
    this.camera.position.set(0, 1.3, -3.6);
    this.camera.lookAt(0, 1.02, 0);
  }

  show(hero: number, color = 0xffd400) {
    if (hero === this.hero) return;
    this.hero = hero;
    if (this.char) this.scene.remove(this.char.root);
    this.char = new Character(new THREE.Color(color), hero);
    this.scene.add(this.char.root);
    if (!this.running) { this.running = true; this.loop(); }
  }

  private loop = () => {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    if (this.canvas.offsetParent === null) return; // hidden: skip rendering
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (this.canvas.width !== Math.floor(w * this.renderer.getPixelRatio())) {
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
    }
    this.t += 1 / 60;
    if (this.char) {
      // idle: slow turn + breathing, aiming slightly up
      this.char.update(1 / 60, { x: 0, y: 0, z: 0, yaw: Math.sin(this.t * 0.6) * 0.55, pitch: 0.05 + Math.sin(this.t * 1.3) * 0.03, crouch: false, ground: true, alive: true });
    }
    this.renderer.render(this.scene, this.camera);
  };
}
