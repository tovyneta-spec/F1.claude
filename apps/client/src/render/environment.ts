import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

/** Renderer, cielo de atardecer, sol con sombras y mapa de entorno. */
export class Environment {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly sun: THREE.DirectionalLight;
  private readonly sunDir = new THREE.Vector3();

  constructor(container: HTMLElement) {
    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.setSize(window.innerWidth, window.innerHeight);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.85;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(r.domElement);
    this.renderer = r;

    // Sol bajo de atardecer
    const elevation = 5, azimuth = 160;
    const phi = THREE.MathUtils.degToRad(90 - elevation), theta = THREE.MathUtils.degToRad(azimuth);
    this.sunDir.setFromSphericalCoords(1, phi, theta);

    const sky = new Sky();
    sky.scale.setScalar(20000);
    const u = sky.material.uniforms;
    u.turbidity.value = 9;
    u.rayleigh.value = 2.8;
    u.mieCoefficient.value = 0.006;
    u.mieDirectionalG.value = 0.86;
    u.sunPosition.value.copy(this.sunDir);
    this.scene.add(sky);

    // Mapa de entorno a partir del cielo (reflejos)
    const pmrem = new THREE.PMREMGenerator(r);
    const envScene = new THREE.Scene();
    envScene.add(sky.clone());
    this.scene.environment = pmrem.fromScene(envScene, 0.02).texture;
    this.scene.environmentIntensity = 0.6;

    this.scene.fog = new THREE.FogExp2(0xc9a98a, 0.00042);

    const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x4a3b2a, 0.5);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffc48a, 3.2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    const sc = sun.shadow.camera;
    sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40; sc.near = 1; sc.far = 400;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    this.scene.add(sun, sun.target);
    this.sun = sun;

    window.addEventListener('resize', () => r.setSize(window.innerWidth, window.innerHeight));
  }

  /** La sombra sigue al foco de la cámara. */
  followShadow(focus: THREE.Vector3) {
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 200);
  }
}
