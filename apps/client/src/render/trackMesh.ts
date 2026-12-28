import * as THREE from 'three';
import { Track } from '@v10/track';
import { newSample } from '@v10/physics';
import { asphaltTexture, curbTexture, grassTexture, gravelTexture } from './textures';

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

/** Construye una tira a lo largo de la pista entre dos desplazamientos laterales. */
function strip(track: Track, d0: (i: number) => number, d1: (i: number) => number, include: (i: number) => boolean, lift: number, vScale: number, uWidth?: number) {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const smp = newSample();
  const n = track.n;
  const owns = (i: number, d: number) => ownsAt(track, i, d);
  let prevOk = false, base = 0;
  for (let k = 0; k <= n; k++) {
    const i = k % n;
    const ok = include(i);
    if (ok) {
      const lx = track.tz[i], lz = -track.tx[i];
      // En el interior de una curva cerrada, un desplazamiento mayor que el radio
      // cruza el centro de la curva y los triángulos se solapan en abanico: se
      // limita al 90 % del radio (la superficie física no cambia).
      // Además, donde dos tramos del circuito pasan cerca (la horquilla), cada
      // margen se recorta para no invadir el del otro tramo: si no, los dos se
      // cruzan a alturas distintas y se ven a trozos.
      const kap = track.curvature[i];
      const lim = (d: number) => {
        if (d * kap > 0) d = Math.sign(d) * Math.min(Math.abs(d), 0.9 / Math.abs(kap));
        if (!owns(i, d)) {
          let lo = 0, hi = d;
          for (let it = 0; it < 12; it++) { const m = (lo + hi) / 2; if (owns(i, m)) lo = m; else hi = m; }
          d = lo;
        }
        return d;
      };
      for (const [side, d] of [[0, lim(d0(i))], [1, lim(d1(i))]] as const) {
        const x = track.px[i] + lx * d, z = track.pz[i] + lz * d;
        track.sample(x, z, smp);
        pos.push(x, smp.height + lift, z);
        uv.push(uWidth ? (d / uWidth) : side, (k === n ? track.length : track.s[i]) / vScale);
      }
      const v = pos.length / 3 - 2;
      // Caras hacia arriba: el orden depende de si la tira va de derecha a izquierda.
      if (prevOk) {
        if (d0(i) < d1(i)) idx.push(base, v, base + 1, base + 1, v, v + 1);
        else idx.push(base, base + 1, v, base + 1, v + 1, v);
      }
      base = v;
    }
    prevOk = ok;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildTrackMeshes(track: Track): THREE.Group {
  const group = new THREE.Group();
  const CW = Track.CURB_WIDTH, RW = Track.RUNOFF_WIDTH;
  const hw = (i: number) => track.halfWidth[i];

  const asphalt = asphaltTexture();
  const asphaltMat = new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.92, metalness: 0 });
  const road = new THREE.Mesh(strip(track, (i) => -hw(i), (i) => hw(i), () => true, LIFT, 14, 14), asphaltMat);
  road.receiveShadow = true;
  group.add(road);

  const lineMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f0, roughness: 0.6 });
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(strip(track, (i) => s * (hw(i) - 0.05), (i) => s * (hw(i) - 0.3), () => true, LIFT + 0.004, 10), lineMat);
    m.receiveShadow = true;
    group.add(m);
  }

  const curbMat = new THREE.MeshStandardMaterial({ map: curbTexture(), roughness: 0.55 });
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(strip(track, (i) => s * hw(i), (i) => s * (hw(i) + CW), (i) => (s > 0 ? track.curbL[i] : track.curbR[i]) === 1, LIFT + 0.01, 6), curbMat);
    m.receiveShadow = true;
    group.add(m);
  }

  // Los márgenes se dibujan siempre por encima del terreno (que es una malla
  // gruesa y suavizada y, si no, asoma a trozos donde dos tramos se acercan).
  const over = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 };
  const terrainMat = new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 1 });
  const mats: Record<string, THREE.Material> = {
    grass: new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 1, ...over }),
    gravel: new THREE.MeshStandardMaterial({ map: gravelTexture(), roughness: 1, ...over }),
    asphalt: new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.95, color: 0xb8b8b8, ...over }),
    curb: curbMat,
  };
  for (const s of [-1, 1]) {
    for (const mat of ['grass', 'gravel', 'asphalt']) {
      const inner = (i: number) => s * (hw(i) + ((s > 0 ? track.curbL[i] : track.curbR[i]) ? CW : 0));
      const g = strip(track, inner, (i) => s * (hw(i) + CW + RW), (i) => (s > 0 ? track.runoffL[i] : track.runoffR[i]) === mat, LIFT - 0.005, 8, 8);
      if (g.index && g.index.count > 0) { const m = new THREE.Mesh(g, mats[mat]); m.receiveShadow = true; group.add(m); }
    }
  }

  group.add(buildTerrain(track, terrainMat));
  return group;
}

/** Terreno alrededor (malla de alturas suavizada a partir de la superficie del circuito). */
function buildTerrain(track: Track, mat: THREE.Material): THREE.Mesh {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < track.n; i++) {
    minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]);
    minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]);
  }
  const M = 400, step = 6;
  minX -= M; maxX += M; minZ -= M; maxZ += M;
  const nx = Math.ceil((maxX - minX) / step) + 1, nz = Math.ceil((maxZ - minZ) / step) + 1;
  const h = new Float32Array(nx * nz);
  const near = new Uint8Array(nx * nz);
  const smp = newSample();
  const q = { i: 0, s: 0, d: 0, dist: 0 };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = minX + i * step, z = minZ + j * step;
    track.sample(x, z, smp);
    h[j * nx + i] = smp.height;
    track.project(x, z, q);
    near[j * nx + i] = q.dist <= track.edge(q.i) + 2 * step ? 1 : 0;
  }
  const raw = h.slice();
  // Suavizado para eliminar pliegues entre tramos del circuito
  for (let pass = 0; pass < 3; pass++) {
    const t = h.slice();
    for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      h[k] = (t[k] * 4 + t[k - 1] + t[k + 1] + t[k - nx] + t[k + nx]) / 8;
    }
  }
  // Junto a la pista el terreno queda por debajo de la superficie más baja de
  // alrededor: donde dos tramos a distinta altura pasan cerca (la horquilla),
  // el suavizado lo subiría por encima del margen del tramo bajo.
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
  m.receiveShadow = true;
  return m;
}

/** Trazada con color de frenada (verde / amarillo / rojo). */
export class RacingLine {
  readonly mesh: THREE.Mesh;
  private readonly colors: Float32Array;
  private readonly attr: THREE.BufferAttribute;
  constructor(private track: Track, private profile: Float64Array) {
    const g = strip(track, () => -0.4, () => 0.4, () => true, LIFT + 0.006, 1);
    const n = g.attributes.position.count;
    this.colors = new Float32Array(n * 4);
    this.attr = new THREE.BufferAttribute(this.colors, 4);
    g.setAttribute('color', this.attr);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: true });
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
      const dist = k;
      const vAllow = Math.sqrt(this.profile[i] ** 2 + 2 * brakeDecel * dist);
      const ratio = speed / vAllow;
      let r = 0.1, g = 0.85, b = 0.25;
      if (ratio > 1.0) { r = 0.95; g = 0.12; b = 0.1; } else if (ratio > 0.93) { r = 1; g = 0.8; b = 0.1; }
      const a = 0.5 * Math.min(1, Math.max(0, k - 6) / 14) * Math.min(1, (350 - k) / 60);
      for (const v of [i * 2, i * 2 + 1]) { c[v * 4] = r; c[v * 4 + 1] = g; c[v * 4 + 2] = b; c[v * 4 + 3] = a; }
    }
    this.attr.needsUpdate = true;
  }
}
