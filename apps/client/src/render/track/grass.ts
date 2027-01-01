import * as THREE from 'three';
import type { Track } from '@v10/track';
import { groundPoint } from '../trackMesh';
import { rng } from './common';
import { ground } from '../pbr';

/**
 * Hierba en relieve junto a la pista. Solo existe alrededor de la cámara: un anillo de tramos de 6 m que
 * se rellenan al avanzar, dentro de la escapatoria de césped (nunca sobre el asfalto ni la grava).
 */
const STEP = 6, AHEAD = 15, BACK = 3, SLOTS = AHEAD + BACK + 1;

export class GrassField {
  readonly mesh: THREE.InstancedMesh;
  private readonly slot = new Int32Array(SLOTS).fill(-1);
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly count: number;

  constructor(private track: Track, private per: number, wind: { value: number }) {
    const pos: number[] = [], nor: number[] = [], h: number[] = [], idx: number[] = [], r = rng(3);
    // Mata: nueve briznas curvadas de dos tramos
    for (let b = 0; b < 9; b++) {
      const a = r() * 6.283, d = r() * 0.11, w = 0.007 + r() * 0.006, H = 0.07 + r() * 0.085, lean = 0.02 + r() * 0.07, cx = Math.cos(a), cz = Math.sin(a), bx = Math.cos(b * 2.4) * d, bz = Math.sin(b * 2.4) * d, o = pos.length / 3;
      for (const [t, k] of [[0, 1], [0.55, 0.8], [1, 0]]) for (const s of k ? [-1, 1] : [0]) { pos.push(bx + cx * lean * t * t - cz * w * s * k, H * t, bz + cz * lean * t * t + cx * w * s * k); nor.push(cx * 0.25, 1, cz * 0.25); h.push(t); }
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('alto', new THREE.Float32BufferAttribute(h, 1)); g.setIndex(idx);
    const mat = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.85 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uViento = wind; sh.uniforms.uTinte = { value: ground.grass };
      sh.vertexShader = 'attribute float alto; varying float vAlto; varying float vTono; uniform float uViento;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 raiz = instanceMatrix[3].xyz; vAlto = alto; vTono = fract(raiz.x * 7.31 + raiz.z * 3.77);
        transformed *= 1.0 - smoothstep(62.0, 86.0, distance(raiz, cameraPosition));
        transformed.x += sin(uViento * 1.7 + raiz.x * 0.35 + raiz.z * 0.22) * 0.02 * alto * alto;`);
      sh.fragmentShader = 'uniform vec3 uTinte; varying float vAlto; varying float vTono;\n' + sh.fragmentShader
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = mix(vec3(0.05, 0.062, 0.022), mix(vec3(0.15, 0.175, 0.062), vec3(0.27, 0.235, 0.12), smoothstep(0.7, 1.0, vTono)), vAlto) * (0.8 + 0.4 * vTono) * uTinte;');
    };
    this.count = per * SLOTS * 2;
    this.mesh = new THREE.InstancedMesh(g, mat, this.count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.userData.sinAO = true; this.mesh.name = 'hierba';
    (this.mesh.instanceMatrix.array as Float32Array).fill(0);
  }

  update(camera: THREE.Camera) {
    const t = this.track, pr = { i: 0, s: 0, d: 0, dist: 0 };
    t.project(camera.position.x, camera.position.z, pr);
    this.mesh.visible = pr.dist < 80 && camera.position.y - t.py[pr.i] < 45;
    if (!this.mesh.visible) return;
    const cells = Math.floor(t.length / STEP), e = camera.matrixWorld.elements, fwd = -e[8] * t.tx[pr.i] - e[10] * t.tz[pr.i] >= 0, c0 = Math.floor(pr.s / STEP);
    this.mesh.instanceMatrix.clearUpdateRanges();
    let dirty = false;
    for (let k = fwd ? -BACK : -AHEAD; k <= (fwd ? AHEAD : BACK); k++) {
      const c = (((c0 + k) % cells) + cells) % cells, j = c % SLOTS;
      if (this.slot[j] === c) continue;
      this.slot[j] = c; dirty = true;
      this.fill(j, c);
      this.mesh.instanceMatrix.addUpdateRange(j * this.per * 2 * 16, this.per * 2 * 16);
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Borde exterior de línea y piano, mirando también las muestras vecinas (el piano nace y muere en punta). */
  private edge(sg: number, i: number) {
    const t = this.track; let e = 0;
    for (let k = -3; k <= 3; k++) { const j = (i + k + t.n) % t.n; e = Math.max(e, sg > 0 ? t.wL[j] + t.curbL[j] : t.wR[j] + t.curbR[j]); }
    return e;
  }

  private fill(j: number, cell: number) {
    const t = this.track, r = rng(cell * 7919 + 13);
    for (let side = 0; side < 2; side++) {
      const sg = side ? -1 : 1, i0 = t.indexAt(cell * STEP), base = (j * 2 + side) * this.per;
      const kind = (sg > 0 ? t.runoffL : t.runoffR)[i0], next = (sg > 0 ? t.runoffL : t.runoffR)[t.indexAt((cell + 1) * STEP % t.length)], ok = kind === 'grass' && next === 'grass';
      for (let k = 0; k < this.per; k++) {
        const i = t.indexAt((cell + r()) * STEP % t.length), near = r(), a = r() * 6.283, sc = 0.75 + r() * 0.6;
        const edge = this.edge(sg, i) + 0.22, wall = (sg > 0 ? t.barrierL[i] : t.barrierR[i]) - 0.3;
        // Más densa junto al borde de la pista, que es lo que se ve de cerca
        const d = edge + near * near * 13;
        if (!ok || d > wall) this.m.makeScale(0, 0, 0);
        else { groundPoint(t, i, sg * d, this.p); this.p.x += t.tx[i] * (r() - 0.5); this.p.z += t.tz[i] * (r() - 0.5); this.m.compose(this.p, this.q.setFromAxisAngle(this.up, a), this.s.set(sc, sc * (0.7 + near * 0.8), sc)); }
        this.mesh.setMatrixAt(base + k, this.m);
      }
    }
  }
}
