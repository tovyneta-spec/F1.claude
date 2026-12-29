import * as THREE from 'three';
import { Track } from '@v10/track';
import { newSample } from '@v10/physics';
import { checkerTexture, curbTexture, wideCurbTexture } from './textures';
import { groundMaterial, worn } from './pbr';

const LIFT = 0.015; // separación visual sobre la superficie física

const proj = { i: 0, s: 0, d: 0, dist: 0 };
/** ¿El punto a `d` metros del eje en el índice `i` pertenece a ese tramo (y no a otro más cercano)? */
function ownsAt(track: Track, i: number, d: number): boolean {
  const x = track.px[i] + track.tz[i] * d, z = track.pz[i] - track.tx[i] * d;
  track.project(x, z, proj);
  let ds = Math.abs(track.s[proj.i] - track.s[i]);
  ds = Math.min(ds, track.length - ds);
  return ds < Math.abs(d) + 15;
}

/** Desplazamiento lateral `d` limitado para no cruzar el centro de una curva ni invadir otro tramo. */
export function clipOffset(track: Track, i: number, d: number): number {
  const kap = track.curvature[i];
  if (d * kap > 0) d = Math.sign(d) * Math.min(Math.abs(d), 0.9 / Math.abs(kap));
  if (!ownsAt(track, i, d)) {
    let lo = 0, hi = d;
    for (let it = 0; it < 12; it++) { const m = (lo + hi) / 2; if (ownsAt(track, i, m)) lo = m; else hi = m; }
    d = lo;
  }
  return d;
}

const _smp = newSample();
/** Punto del suelo a `d` metros del eje en la muestra i. */
export function groundPoint(track: Track, i: number, d: number, out = new THREE.Vector3()): THREE.Vector3 {
  const x = track.px[i] + track.tz[i] * d, z = track.pz[i] - track.tx[i] * d;
  track.sample(x, z, _smp);
  return out.set(x, _smp.height, z);
}

/**
 * Tira a lo largo de la pista entre dos desplazamientos laterales (asimétricos).
 * `uWidth`: escala transversal de la textura (si no, 0..1). Opcional: color por vértice.
 */
export function strip(track: Track, d0: (i: number) => number, d1: (i: number) => number, include: (i: number) => boolean, lift: number, vScale: number, uWidth?: number, color?: (i: number) => THREE.Color, clip = true) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], col: number[] = [];
  const smp = newSample();
  const n = track.n;
  let prevOk = false, base = 0;
  for (let k = 0; k <= n; k++) {
    const i = k % n;
    const ok = include(i);
    if (ok) {
      const lx = track.tz[i], lz = -track.tx[i];
      const a = d0(i), b = d1(i);
      for (const [side, d] of [[0, clip ? clipOffset(track, i, a) : a], [1, clip ? clipOffset(track, i, b) : b]] as const) {
        const x = track.px[i] + lx * d, z = track.pz[i] + lz * d;
        track.sample(x, z, smp);
        pos.push(x, smp.height + lift, z);
        uv.push(uWidth ? d / uWidth : side, (k === n ? track.length : track.s[i]) / vScale);
        if (color) { const c = color(i); col.push(c.r, c.g, c.b); }
      }
      const v = pos.length / 3 - 2;
      // Caras hacia arriba: el orden depende de si la tira va de derecha a izquierda.
      if (prevOk) {
        if (a < b) idx.push(base, v, base + 1, base + 1, v, v + 1);
        else idx.push(base, base + 1, v, base + 1, v + 1, v);
      }
      base = v;
    }
    prevOk = ok;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const W = (track: Track, s: number) => (i: number) => (s > 0 ? track.wL[i] : track.wR[i]);
const C = (track: Track, s: number) => (i: number) => (s > 0 ? track.curbL[i] : track.curbR[i]);
const B = (track: Track, s: number) => (i: number) => (s > 0 ? track.barrierL[i] : track.barrierR[i]);

/** Asfalto, líneas, pianos, escapatorias, línea de meta, parrilla y terreno. */
export function buildTrackMeshes(track: Track, terrainStep = 8): THREE.Group {
  const group = new THREE.Group();
  group.name = 'superficie';
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
    if (!g.index || g.index.count === 0) return;
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    group.add(mesh);
  };

  const asphaltMat = groundMaterial('ASFALTO', 1.9, {}, true);
  // Subdividido a lo ancho: con un solo cuadrilátero, donde cambia el peralte el asfalto asoma sobre las líneas
  const COLS = 6;
  const at = (k: number) => (i: number) => -track.wR[i] + ((track.wL[i] + track.wR[i]) * k) / COLS;
  for (let k = 0; k < COLS; k++) add(strip(track, at(k), at(k + 1), () => true, LIFT, 14, 14), asphaltMat);
  // Las marcas pintadas ganan siempre al asfalto en profundidad
  const paint = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 };

  const lineMat = worn(new THREE.MeshStandardMaterial({ color: 0xe9e8e2, roughness: 0.6, ...paint }), 0.8);
  for (const s of [-1, 1]) {
    const w = W(track, s);
    add(strip(track, (i) => s * (w(i) - 0.05), (i) => s * (w(i) - 0.3), () => true, LIFT + 0.004, 10), lineMat);
  }

  // Pianos: normal (1,2 m) y ancho (2 m, con franja verde exterior)
  const curbMat = worn(new THREE.MeshStandardMaterial({ map: curbTexture(), roughness: 0.62 }));
  const wideMat = worn(new THREE.MeshStandardMaterial({ map: wideCurbTexture(), roughness: 0.62 }));
  for (const s of [-1, 1]) {
    const w = W(track, s), c = C(track, s);
    add(strip(track, (i) => s * w(i), (i) => s * (w(i) + c(i)), (i) => c(i) > 0 && c(i) < 1.5, LIFT + 0.01, 6), curbMat);
    add(strip(track, (i) => s * w(i), (i) => s * (w(i) + c(i)), (i) => c(i) >= 1.5, LIFT + 0.01, 6), wideMat);
  }

  // Escapatorias hasta la barrera. Se dibujan por encima del terreno (malla gruesa y suavizada).
  const over = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 };
  const mats: Record<string, THREE.Material> = {
    grass: groundMaterial('HIERBA', 3, over, true),
    gravel: groundMaterial('GRAVA', 1.8, over),
    asphalt: groundMaterial('ASFALTO', 1.9, { color: new THREE.Color(1.7, 1.66, 1.6), ...over }),
  };
  for (const s of [-1, 1]) {
    const w = W(track, s), c = C(track, s), b = B(track, s);
    const runoff = s > 0 ? track.runoffL : track.runoffR;
    for (const mat of ['grass', 'gravel', 'asphalt']) {
      add(strip(track, (i) => s * (w(i) + c(i)), (i) => s * Math.max(w(i) + c(i), b(i)), (i) => runoff[i] === mat, LIFT - 0.005, 8, 8), mats[mat]);
    }
  }

  // Línea de meta (ajedrezada) y parrilla pintada
  const finish = new THREE.MeshStandardMaterial({ map: checkerTexture(8, '#111111', '#f2f2f2'), roughness: 0.6, ...paint });
  add(strip(track, (i) => -track.wR[i], (i) => track.wL[i], (i) => i <= 1 || i === track.n - 1, LIFT + 0.006, 2, 2, undefined, false), finish);
  group.add(gridBoxes(track));
  group.add(buildTerrain(track, groundMaterial('HIERBA', 3), terrainStep));
  return group;
}

/** Recuadros de parrilla (20 puestos al tresbolillo, 8 m entre puestos). */
function gridBoxes(track: Track): THREE.Mesh {
  const pos: number[] = [], idx: number[] = [];
  const quad = (pts: THREE.Vector3[]) => { const b = pos.length / 3; for (const p of pts) pos.push(p.x, p.y + LIFT + 0.006, p.z); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  const P = (s: number, d: number) => { const p = track.pointAt(s, d); return groundPoint(track, p.i, 0, new THREE.Vector3()).set(p.pos.x, p.pos.y, p.pos.z); };
  for (let slot = 0; slot < 20; slot++) {
    const s0 = track.meta.gridStart - slot * 8 + 1.2;
    const d = slot % 2 === 0 ? -2.2 : 2.2;
    const bar = (sa: number, sb: number, da: number, db: number) => quad([P(sa, da), P(sb, da), P(sb, db), P(sa, db)]);
    bar(s0, s0 + 0.2, d - 1.3, d + 1.3);
    bar(s0 - 1.2, s0, d - 1.3, d - 1.1);
    bar(s0 - 1.2, s0, d + 1.1, d + 1.3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, worn(new THREE.MeshStandardMaterial({ color: 0xe9e8e2, roughness: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), 0.8));
  m.receiveShadow = true;
  return m;
}

/** Altura del terreno lejano (faldas de la sierra): la usan el terreno y la vegetación. */
export function terrainRise(dist: number, x: number, z: number): number {
  const far = Math.max(0, dist - 120);
  return far * far * 0.00012 + Math.sin(x * 0.011) * Math.cos(z * 0.009) * Math.min(1, far / 200) * 6;
}

/** Terreno alrededor (malla de alturas suavizada a partir de la superficie del circuito). */
function buildTerrain(track: Track, mat: THREE.Material, step: number): THREE.Mesh {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < track.n; i++) {
    minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]);
    minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]);
  }
  const M = 700;
  minX -= M; maxX += M; minZ -= M; maxZ += M;
  const nx = Math.ceil((maxX - minX) / step) + 1, nz = Math.ceil((maxZ - minZ) / step) + 1;
  const h = new Float32Array(nx * nz);
  const near = new Uint8Array(nx * nz);
  const smp = newSample();
  const q = { i: 0, s: 0, d: 0, dist: 0 };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = minX + i * step, z = minZ + j * step;
    track.sample(x, z, smp);
    track.project(x, z, q);
    h[j * nx + i] = smp.height + terrainRise(q.dist, x, z);
    near[j * nx + i] = q.dist <= track.maxEdge(q.i) + 2 * step ? 1 : 0;
  }
  const raw = h.slice();
  for (let pass = 0; pass < 3; pass++) {
    const t = h.slice();
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      h[k] = (t[k] * 4 + t[k - 1] + t[k + 1] + t[k - nx] + t[k + nx]) / 8;
    }
  }
  // Junto a la pista el terreno queda por debajo de la superficie más baja de alrededor.
  for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const k = j * nx + i;
    if (!near[k]) continue;
    let lo = Infinity;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) lo = Math.min(lo, raw[k + dj * nx + di]);
    h[k] = Math.min(h[k], lo - 0.2);
  }
  const pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    pos[k * 3] = minX + i * step; pos[k * 3 + 1] = h[k] - 0.25; pos[k * 3 + 2] = minZ + j * step;
    uv[k * 2] = (i * step) / 8; uv[k * 2 + 1] = (j * step) / 8;
  }
  const idx: number[] = [];
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.name = 'terreno';
  m.receiveShadow = true;
  return m;
}

/** Marcas de goma: más oscuras en las zonas de frenada de la trazada ideal. */
export function rubberMarks(track: Track, offset: Float64Array, profile: Float64Array): THREE.Mesh {
  const n = track.n;
  const alpha = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const ahead = profile[(i + 60) % n];
    const brake = Math.max(0, Math.min(1, (profile[i] - ahead) / 18));
    alpha[i] = 0.08 + 0.45 * brake;
  }
  const t = alpha.slice();
  for (let i = 0; i < n; i++) { let s = 0; for (let k = -6; k <= 6; k++) s += t[(i + k + n) % n]; alpha[i] = s / 13; }
  const g = strip(track, (i) => offset[i] - 1.7, (i) => offset[i] + 1.7, () => true, LIFT + 0.003, 30, undefined, undefined, false);
  const cnt = g.attributes.position.count;
  const col = new Float32Array(cnt * 4);
  for (let v = 0; v < cnt; v++) {
    const i = Math.floor(v / 2) % n;
    col[v * 4] = 0.02; col[v * 4 + 1] = 0.02; col[v * 4 + 2] = 0.02; col[v * 4 + 3] = alpha[i];
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
  // Dos rodadas difuminadas, con vetas a lo largo
  mat.defines = { USE_UV: '' };
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
      float x = (vUv.x - 0.5) * 3.4, r = exp(-pow((abs(x) - 0.78) * 2.3, 2.0)) + 0.45 * exp(-x * x * 1.1);
      r *= 0.8 + 0.2 * sin(x * 31.0 + sin(vUv.y * 7.0) * 1.3) * sin(x * 13.0 + 1.0);
      diffuseColor.a *= clamp(r, 0.0, 1.0) * smoothstep(1.7, 1.25, abs(x));`);
  };
  const m = new THREE.Mesh(g, mat);
  m.renderOrder = 1;
  m.name = 'goma';
  return m;
}

/** Trazada ideal con color de frenada (verde / amarillo / rojo). */
export class RacingLine {
  readonly mesh: THREE.Mesh;
  private readonly colors: Float32Array;
  private readonly attr: THREE.BufferAttribute;
  constructor(private track: Track, public profile: Float64Array, offset?: Float64Array) {
    const off = offset ?? new Float64Array(track.n);
    const g = strip(track, (i) => off[i] - 0.4, (i) => off[i] + 0.4, () => true, LIFT + 0.006, 1, undefined, undefined, false);
    const n = g.attributes.position.count;
    this.colors = new Float32Array(n * 4);
    this.attr = new THREE.BufferAttribute(this.colors, 4);
    g.setAttribute('color', this.attr);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.renderOrder = 2;
  }

  /** Colorea los próximos 350 m según la frenada necesaria a la velocidad actual. */
  update(s: number, speed: number, brakeDecel = 32) {
    const t = this.track, n = t.n, c = this.colors;
    c.fill(0);
    const i0 = t.pointAt(s).i;
    for (let k = 0; k < 350; k++) {
      const i = (i0 + k) % n;
      const vAllow = Math.sqrt(this.profile[i] ** 2 + 2 * brakeDecel * k);
      const ratio = speed / vAllow;
      let r = 0.1, g = 0.85, b = 0.25;
      if (ratio > 1.0) { r = 0.95; g = 0.12; b = 0.1; } else if (ratio > 0.93) { r = 1; g = 0.8; b = 0.1; }
      const a = 0.5 * Math.min(1, Math.max(0, k - 6) / 14) * Math.min(1, (350 - k) / 60);
      for (const v of [i * 2, i * 2 + 1]) { c[v * 4] = r; c[v * 4 + 1] = g; c[v * 4 + 2] = b; c[v * 4 + 3] = a; }
    }
    this.attr.needsUpdate = true;
  }
}
