import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

const MAX = 11;

/**
 * Desenfoque de movimiento de cámara: con la profundidad se sabe dónde estaba cada punto en el fotograma
 * anterior y se promedia a lo largo de ese recorrido. Los coches quedan fuera: se mueven con la cámara y
 * tratarlos como decorado los emborronaría.
 */
export class MotionBlurPass extends Pass {
  /** Coches (posición sobre el suelo) que no se desenfocan. */
  readonly cars: THREE.Vector4[] = Array.from({ length: MAX }, () => new THREE.Vector4());
  private count = 0;
  private readonly prev = new THREE.Matrix4();
  private readonly now = new THREE.Matrix4();
  private readonly lastPos = new THREE.Vector3(1e9, 0, 0);
  private lastT = 0;
  private readonly mat: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor(private readonly camera: THREE.PerspectiveCamera, samples: number) {
    super();
    this.mat = new THREE.ShaderMaterial({
      defines: { N: samples, MAX }, depthTest: false, depthWrite: false,
      uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, uInv: { value: new THREE.Matrix4() }, uPrev: { value: new THREE.Matrix4() }, uCars: { value: this.cars }, uCount: { value: 0 }, uK: { value: 0 }, uCam: { value: new THREE.Vector3() } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform highp sampler2D tDepth; uniform mat4 uInv, uPrev; uniform vec4 uCars[MAX]; uniform int uCount; uniform float uK; uniform vec3 uCam; varying vec2 vUv;
        // Posición relativa a la cámara: con coordenadas de kilómetros faltaría precisión
        vec3 punto(vec2 uv) { vec4 p = uInv * vec4(vec3(uv, texture2D(tDepth, uv).r) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
        bool coche(vec3 p) { for (int k = 0; k < MAX; k++) { if (k >= uCount) break; vec3 d = p - uCars[k].xyz; if (d.y > 0.05 && d.y < 1.7 && dot(d.xz, d.xz) < 9.6) return true; } return false; }
        void main() {
          vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = c;
          vec3 p = punto(vUv);
          if (length(p) < 1.4 || coche(p)) return;
          vec4 q = uPrev * vec4(p, 1.0);
          if (q.w <= 0.0) return;
          vec2 v = (vUv - (q.xy / q.w * 0.5 + 0.5)) * uK;
          float l = length(v); if (l < 0.0008) return;
          v *= min(1.0, 0.035 / l);
          float ruido = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), n = 1.0;
          for (int k = 0; k < N; k++) {
            vec2 u = vUv + v * ((float(k) + ruido) / float(N) - 0.5);
            if (u.x < 0.0 || u.x > 1.0 || u.y < 0.0 || u.y > 1.0) continue;
            vec3 o = punto(u);
            if (length(o) < 1.4 || coche(o)) continue; // el coche no se corre sobre el fondo
            c += texture2D(tDiffuse, u); n += 1.0;
          }
          gl_FragColor = c / n;
        }`,
    });
    this.quad = new FullScreenQuad(this.mat);
  }

  setCars(list: Iterable<{ x: number; y: number; z: number }>) {
    this.count = 0;
    for (const p of list) if (this.count < MAX) this.cars[this.count++].set(p.x, p.y, p.z, 0);
  }

  override render(r: THREE.WebGLRenderer, write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget) {
    const cam = this.camera, u = this.mat.uniforms, t = performance.now(), dt = Math.min(0.2, Math.max(0.004, (t - this.lastT) / 1000)), pos = u.uCam.value.setFromMatrixPosition(cam.matrixWorld) as THREE.Vector3;
    // Todo relativo a la cámara de ahora: solo giro en la vista actual y desplazamiento en la anterior
    this.now.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const move = pos.distanceTo(this.lastPos), cut = move > Math.max(3, dt * 130) || t - this.lastT > 400;
    T.makeTranslation(pos.x, pos.y, pos.z);
    u.uInv.value.multiplyMatrices(this.now, T).invert();
    u.uPrev.value.multiplyMatrices(this.prev, T);
    // Obturación fija de 1/90 s: el efecto es igual a 30 que a 144 FPS
    u.uK.value = cut ? 0 : Math.min(1, 1 / 90 / dt);
    for (let k = 0; k < this.count; k++) this.cars[k].set(this.cars[k].x - pos.x, this.cars[k].y - pos.y, this.cars[k].z - pos.z, 0);
    u.uCount.value = this.count;
    u.tDiffuse.value = read.texture; u.tDepth.value = read.depthTexture;
    this.prev.copy(this.now); this.lastPos.copy(pos); this.lastT = t;
    r.setRenderTarget(this.renderToScreen ? null : write);
    this.quad.render(r);
  }
  override dispose() { this.mat.dispose(); this.quad.dispose(); }
}
const T = new THREE.Matrix4();
