import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { MotionBlurPass } from './motionBlur';
import { bakeSky, HORIZON } from './sky';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';

export type Quality = 'alta' | 'media' | 'baja';

/** Fracción de público y árboles, y escala de resolución interna, por calidad (PLAN §5). */
export const DENSITY: Record<Quality, number> = { alta: 1, media: 0.6, baja: 0.3 };
export const RES_SCALE: Record<Quality, number> = { alta: 1, media: 0.85, baja: 0.75 };

/** Tope de píxeles internos (millones): en pantallas Retina, el doble de densidad saldría carísimo. */
const MAX_MPIX: Record<Quality, number> = { alta: 3.7, media: 2.1, baja: 1.4 };

/** Gradación suave: algo más de contraste y saturación, con las luces cálidas. */
const GradeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      float l = dot(c.rgb, vec3(0.299, 0.587, 0.114));
      vec3 k = mix(vec3(l), c.rgb, 1.12);
      k = mix(k, k * k * (3.0 - 2.0 * k), 0.18);
      k *= mix(vec3(0.98, 1.0, 1.03), vec3(1.03, 1.0, 0.96), smoothstep(0.2, 0.8, l));
      gl_FragColor = vec4(k, c.a);
    }`,
};

/** Sombras por calidad (PLAN §5): cascadas, resolución y alcance. */
const SHADOWS: Record<Quality, { cascades: number; size: number; far: number }> = {
  alta: { cascades: 3, size: 4096, far: 600 },
  media: { cascades: 2, size: 2048, far: 350 },
  baja: { cascades: 1, size: 1024, far: 90 },
};

/** Renderer, cielo de tarde, sol con sombras en cascada, niebla y oclusión ambiental (alta). */
export class Environment {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  private readonly sunDir = new THREE.Vector3();
  private csm: CSM | null = null;
  private composer: EffectComposer | null = null;
  /** Desenfoque de movimiento (alta y media). */
  blur: MotionBlurPass | null = null;
  private fxaa: ShaderPass | null = null;
  private lastProj = '';
  private resScale = 1;
  private readonly prepared = new WeakSet<THREE.Material>();

  constructor(container: HTMLElement, readonly quality: Quality = 'alta', look?: { haze: [number, number, number]; clear: number }) {
    if (look) HORIZON.setRGB(...look.haze);
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    r.info.autoReset = false; // se cuenta el fotograma entero (sombras, escena y postproceso)
    this.resScale = RES_SCALE[quality];
    r.setPixelRatio(this.pixelRatio());
    r.setSize(window.innerWidth, window.innerHeight);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.05;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(r.domElement);
    this.renderer = r;

    // Sol de media tarde
    const elevation = 24, azimuth = 160;
    const phi = THREE.MathUtils.degToRad(90 - elevation), theta = THREE.MathUtils.degToRad(azimuth);
    this.sunDir.setFromSphericalCoords(1, phi, theta);

    // Cielo con nubes, calculado una vez; de él salen también los reflejos y la luz ambiente
    const sky = bakeSky(r, this.sunDir, quality === 'baja' ? 512 : 1024, look?.clear);
    this.scene.background = sky.background;
    this.scene.environment = sky.environment;
    this.scene.environmentIntensity = 0.85;

    // Calima del color del horizonte
    this.scene.fog = new THREE.FogExp2(HORIZON.getHex(), 0.00034);
    this.scene.add(new THREE.HemisphereLight(0xbcd2f0, 0x5d5a40, 0.35));
    window.addEventListener('resize', () => this.resize());
  }

  private pixelRatio() {
    const cap = Math.sqrt((MAX_MPIX[this.quality] * 1e6) / (window.innerWidth * window.innerHeight));
    return Math.min(window.devicePixelRatio, 2, cap) * this.resScale;
  }

  private resize() {
    const pr = this.pixelRatio();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer?.setPixelRatio(pr);
    this.composer?.setSize(window.innerWidth, window.innerHeight);
    this.resizeFxaa();
  }

  /** Escala de la resolución interna (resolución dinámica). */
  setResolution(scale: number) { this.resScale = scale; this.resize(); }

  /** Sombras en cascada para una cámara (se crea al conocer la cámara del juego). */
  attachCamera(camera: THREE.PerspectiveCamera) {
    const sh = SHADOWS[this.quality];
    this.csm = new CSM({
      camera, parent: this.scene, cascades: sh.cascades, maxFar: sh.far, mode: 'practical',
      shadowMapSize: sh.size, lightDirection: this.sunDir.clone().negate(), lightIntensity: 4.4,
      shadowBias: -0.0003, lightMargin: 120, lightNear: 1, lightFar: 2000,
    });
    for (const l of this.csm.lights) { l.shadow.normalBias = 0.03; l.color.setHex(0xffe2bd); }
    this.csm.fade = true;
    const comp = new EffectComposer(this.renderer);
    comp.addPass(new RenderPass(this.scene, camera));
    if (this.quality === 'alta') {
      const ao = new GTAOPass(this.scene, camera, window.innerWidth, window.innerHeight);
      ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1, scale: 1 });
      ao.blendIntensity = 0.85;
      // Vallas, público e impostores son recortes: en la pasada de normales saldrían macizos y mancharían la oclusión
      const pass = ao as unknown as { overrideVisibility(): void };
      const base = pass.overrideVisibility.bind(ao);
      pass.overrideVisibility = () => { base(); this.scene.traverse((o) => { if (o.userData.sinAO) o.visible = false; }); };
      comp.addPass(ao);
    }
    const w = window.innerWidth, h = window.innerHeight, pr = this.renderer.getPixelRatio();
    if (this.quality !== 'baja') {
      for (const rt of [comp.renderTarget1, comp.renderTarget2]) rt.depthTexture = new THREE.DepthTexture(rt.width, rt.height, THREE.UnsignedIntType);
      this.blur = new MotionBlurPass(camera, this.quality === 'alta' ? 10 : 6);
      comp.addPass(this.blur);
    }
    if (this.quality !== 'baja') comp.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.22, 0.5, 1.2));
    comp.addPass(new OutputPass());
    if (this.quality === 'alta') comp.addPass(new ShaderPass(GradeShader));
    if (this.quality === 'baja') {
      this.fxaa = new ShaderPass(FXAAShader);
      comp.addPass(this.fxaa);
      this.resizeFxaa();
    } else comp.addPass(new SMAAPass(w * pr, h * pr));
    this.composer = comp;
    this.prepare(this.scene);
  }

  private resizeFxaa() {
    const pr = this.renderer.getPixelRatio();
    this.fxaa?.material.uniforms.resolution.value.set(1 / (window.innerWidth * pr), 1 / (window.innerHeight * pr));
  }

  /** Prepara los materiales nuevos para las sombras en cascada (conserva sus propios sombreadores). */
  prepare(root: THREE.Object3D) {
    const csm = this.csm;
    if (!csm) return;
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) {
        if (this.prepared.has(mat) || !(mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshLambertMaterial || mat instanceof THREE.MeshPhongMaterial)) continue;
        this.prepared.add(mat);
        const own = mat.onBeforeCompile.bind(mat);
        // La clave distingue sombreadores propios: si no, three reutilizaría el programa de otro material
        const key = mat.onBeforeCompile.toString();
        mat.customProgramCacheKey = () => key;
        csm.setupMaterial(mat);
        const csmFn = mat.onBeforeCompile.bind(mat);
        mat.onBeforeCompile = (sh, r) => { own(sh, r); csmFn(sh, r); };
        mat.needsUpdate = true;
      }
    });
  }

  render(camera: THREE.PerspectiveCamera) {
    this.renderer.info.reset();
    // Las cascadas dependen de la proyección (el campo de visión cambia con la velocidad)
    const proj = `${camera.fov.toFixed(0)}|${camera.near}|${camera.aspect.toFixed(3)}`;
    if (proj !== this.lastProj) { this.lastProj = proj; this.csm?.updateFrustums(); }
    this.csm?.update();
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, camera);
  }
}
