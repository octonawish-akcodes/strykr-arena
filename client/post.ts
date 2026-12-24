// Cinematic post-processing pipeline with quality presets.
//   low:    plain render (fastest)
//   medium: bloom + colour grade + FXAA
//   high:   + ground-truth ambient occlusion (GTAO) + SMAA
//   ultra:  high + full-res AO and 2x pixel ratio
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

/** Filmic colour grade: contrast, saturation, warm/cool split toning, vignette. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    saturation: { value: 1.14 },
    contrast: { value: 1.06 },
    vignette: { value: 0.32 },
    warmth: { value: 0.03 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float saturation; uniform float contrast; uniform float vignette; uniform float warmth;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb = mix(vec3(l), c.rgb, saturation);
      c.rgb = (c.rgb - 0.5) * contrast + 0.5;
      // split toning: warm highlights, cool shadows
      c.rgb += vec3(warmth, warmth * 0.4, -warmth) * smoothstep(0.35, 1.0, l);
      c.rgb += vec3(-warmth * 0.6, 0.0, warmth) * (1.0 - smoothstep(0.0, 0.35, l)) * 0.6;
      vec2 d = vUv - 0.5;
      c.rgb *= 1.0 - vignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      gl_FragColor = vec4(clamp(c.rgb, 0.0, 1.0), c.a);
    }`,
};

export class Post {
  quality: Quality = 'high';
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private bloom: UnrealBloomPass;
  private gtao: GTAOPass;
  private grade: ShaderPass;
  private output: OutputPass;
  private smaa: SMAAPass;
  private fxaa: FXAAPass;
  private renderer: THREE.WebGLRenderer;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer;
    const size = renderer.getSize(new THREE.Vector2());
    this.composer = new EffectComposer(renderer);
    this.renderPass = new RenderPass(scene, camera);
    this.gtao = new GTAOPass(scene, camera, size.x, size.y);
    this.gtao.blendIntensity = 0.85;
    this.gtao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.4, thickness: 1, scale: 1.1, samples: 12 });
    this.gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.45, 0.5, 2.6);
    this.grade = new ShaderPass(GradeShader);
    this.output = new OutputPass();
    this.smaa = new SMAAPass();
    this.fxaa = new FXAAPass();
    this.setQuality('high');
  }

  setQuality(q: Quality) {
    this.quality = q;
    const c = this.composer;
    for (const p of [...c.passes]) c.removePass(p);
    if (q === 'low') return;
    c.addPass(this.renderPass);
    if (q === 'high' || q === 'ultra') c.addPass(this.gtao);
    c.addPass(this.bloom);
    c.addPass(this.output);
    c.addPass(this.grade); // grade in display space (after tone mapping)
    c.addPass(q === 'medium' ? this.fxaa : this.smaa);
    this.resize();
  }

  /** Brighter, wider bloom at night so neon + billboards glow. */
  setNight(night: boolean) {
    // Threshold > 1 in HDR: only emissive / sun-bright pixels bloom, never lit white walls
    this.bloom.strength = night ? 0.7 : 0.45;
    this.bloom.threshold = night ? 1.1 : 2.6;
    this.grade.uniforms.warmth.value = night ? -0.01 : 0.03;
  }

  resize() {
    const size = this.renderer.getSize(new THREE.Vector2());
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(size.x, size.y);
    // AO at half resolution except on ultra
    if (this.quality === 'high') this.gtao.setSize(size.x * pr * 0.5, size.y * pr * 0.5);
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    if (this.quality === 'low') this.renderer.render(scene, camera);
    else this.composer.render();
  }
}
