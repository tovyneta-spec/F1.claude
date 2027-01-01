import * as THREE from 'three';
import type { Track } from '@v10/track';
import { landscapeOf, seaAt, terrainHeight, type Setting } from '../landscape';
import { crownGeometry, foliageMaterial, IMPOSTOR, impostorMaterial, treeGeometry } from './foliage';
import { GrassField } from './grass';
import { fbm } from '../pbr';
import { HORIZON } from '../sky';
import { nearStand } from './facilities';
import { clearance, groundY, inPitArea, mergeGeometries, placed, projectPoint, rng } from './common';

/** Altura del terreno visible en (x, z), coherente con la malla del terreno. */
export function terrainY(track: Track, x: number, z: number): number {
  const p = projectPoint(track, x, z);
  return terrainHeight(track, p, x, z, groundY(track, x, z)) - 0.25;
}

export interface Scenery {
  group: THREE.Group;
  /** Árboles en 3D cerca de la cámara e impostores lejos (por celdas). */
  update(camera: THREE.Camera): void;
}

const CELL = 400;
const NEAR = 450; // m a los que un bosquete pasa a impostores (× densidad)

/** Arboleda lejana con impostores, gramíneas junto a los paseos y la sierra de fondo. */
export function buildScenery(track: Track, density = 1, blocked: (x: number, z: number) => boolean = () => false): Scenery {
  const nearDist = NEAR * Math.sqrt(density);
  const group = new THREE.Group();
  group.name = 'paisaje';
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < track.n; i++) {
    minX = Math.min(minX, track.px[i]); maxX = Math.max(maxX, track.px[i]);
    minZ = Math.min(minZ, track.pz[i]); maxZ = Math.max(maxZ, track.pz[i]);
  }
  const look = landscapeOf(track);
  const rand = rng(2025);
  // Árboles altos solo lejos de la pista (plano: «árboles altos solo en zonas lejanas»), en bosquetes.
  const cells = new Map<string, { kind: number; m: THREE.Matrix4 }[]>();
  const M = 650;
  const clump = (x: number, z: number) => Math.sin(x * 0.006 + 1.3) * Math.cos(z * 0.0075 - 0.4) + Math.sin(x * 0.017 + z * 0.013) * 0.5;
  let count = 0;
  for (let k = 0; k < 40000 && count < look.amount * density; k++) {
    const x = minX - M + rand() * (maxX - minX + 2 * M), z = minZ - M + rand() * (maxZ - minZ + 2 * M);
    if (clump(x, z) < look.clumps) continue;
    if (clearance(track, x, z) < 45 || blocked(x, z)) continue;
    const y = terrainY(track, x, z);
    if (look.sea !== null && y < look.sea + 4) continue;
    const kind = rand() < look.mix ? 0 : 1;
    const sc = 0.8 + rand() * 0.6;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28), new THREE.Vector3(sc, sc, sc));
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push({ kind, m });
    count++;
  }
  const lite = density < 1, geos = look.trees.map((k) => treeGeometry(k, lite)), treeMat = foliageMaterial();
  // Impostor: dos planos cruzados, con su mitad de la textura; cada celda, una sola malla
  const impGeos = [0, 1].map((k) => {
    const a = new THREE.PlaneGeometry(IMPOSTOR.w, IMPOSTOR.h); a.translate(0, IMPOSTOR.h / 2, 0);
    const g = mergeGeometries([a, a.clone().rotateY(Math.PI / 2)]), uv = g.getAttribute('uv'), n = g.getAttribute('normal');
    for (let i = 0; i < uv.count; i++) { uv.setX(i, uv.getX(i) / 2 + k / 2); n.setXYZ(i, 0, 1, 0); }
    return g;
  });
  const impMat = impostorMaterial(look.trees, look.land === 'sierra' ? undefined : 0.012), shadowMat = new THREE.MeshBasicMaterial({ map: impMat.map, alphaTest: 0.35, side: THREE.DoubleSide, colorWrite: false, depthWrite: false }), tone = new THREE.Color();
  const chunks: { center: THREE.Vector3; near: THREE.Object3D[]; far: THREE.Object3D[]; shade: THREE.Object3D[] }[] = [];
  for (const [key, list] of cells) {
    const [ix, iz] = key.split(',').map(Number);
    const center = new THREE.Vector3((ix + 0.5) * CELL, 0, (iz + 0.5) * CELL);
    const near: THREE.Object3D[] = [], far: THREE.Object3D[] = [], shade: THREE.Object3D[] = [];
    for (const kind of [0, 1]) {
      const items = list.filter((t) => t.kind === kind);
      if (!items.length) continue;
      const a = new THREE.InstancedMesh(geos[kind], treeMat, items.length);
      items.forEach((t, k) => { a.setMatrixAt(k, t.m); const v = t.m.elements[12] * 0.37 % 1; a.setColorAt(k, tone.setHSL(0.17 + 0.1 * Math.abs(v), 0.22, 0.8)); });
      a.receiveShadow = true;
      a.userData.sinAO = true; // la oclusión (0,6 m) no se aprecia en árboles a más de 45 m
      a.computeBoundingSphere();
      near.push(a);
      group.add(a);
      // Su sombra: la silueta del impostor, cuatro triángulos por árbol en vez de cien tarjetas
      const sh = new THREE.InstancedMesh(impGeos[kind], shadowMat, items.length);
      sh.instanceMatrix = a.instanceMatrix; sh.castShadow = true; sh.userData.sinAO = true; sh.computeBoundingSphere();
      shade.push(sh); group.add(sh);
    }
    const f = new THREE.Mesh(mergeGeometries(list.map((t) => impGeos[t.kind].clone().applyMatrix4(t.m))), impMat);
    f.userData.sinAO = true;
    far.push(f);
    group.add(f);
    chunks.push({ center, near, far, shade });
  }

  // Gramíneas y flores nativas cada 80–100 m junto a los paseos (detrás de las barreras, matas bajas)
  const tuft = crownGeometry(5, 31, 0.8);
  const tufts: THREE.Matrix4[] = [];
  const tuftCol: THREE.Color[] = [];
  const grassCols = [0x8c9a58, 0xa8995c, 0x7a9450, 0xb8a66f];
  const flowerCols = [0xd48a70, 0xd6b058, 0xe6e4d8, 0xa48abf];
  for (let s = 0; s < track.length; s += 85 + rand() * 15) {
    for (const side of [1, -1]) {
      const i = track.indexAt(s);
      const e = (side > 0 ? track.barrierL[i] : track.barrierR[i]) + 5 + rand() * 4;
      const p = track.pointAt(s, side * e);
      if (clearance(track, p.pos.x, p.pos.z) < 3 || inPitArea(track, s, side) || nearStand(track, s, side) || blocked(p.pos.x, p.pos.z)) continue;
      for (let k = 0; k < 14; k++) {
        const x = p.pos.x + (rand() - 0.5) * 7, z = p.pos.z + (rand() - 0.5) * 7;
        const flower = rand() < 0.3;
        const sc = flower ? 0.45 : 0.6 + rand() * 0.6;
        tufts.push(new THREE.Matrix4().compose(new THREE.Vector3(x, terrainY(track, x, z), z), new THREE.Quaternion(), new THREE.Vector3(sc, flower ? 0.6 : sc, sc)));
        tuftCol.push(new THREE.Color(flower ? flowerCols[Math.floor(rand() * 4)] : grassCols[Math.floor(rand() * 4)]));
      }
    }
  }
  const tm = new THREE.InstancedMesh(tuft, foliageMaterial(), tufts.length);
  tufts.forEach((m, k) => { tm.setMatrixAt(k, m); tm.setColorAt(k, tuftCol[k]); });
  tm.receiveShadow = true;
  group.add(tm);

  group.add(buildSierra(look));

  const wind = { value: 0 }, grass = density >= 0.5 ? new GrassField(track, density === 1 ? 700 : 260, wind) : null;
  if (grass) group.add(grass.mesh);

  return {
    group,
    update(camera) {
      wind.value = performance.now() / 1000;
      grass?.update(camera);
      const cp = camera.position;
      for (const ch of chunks) {
        const d = Math.hypot(cp.x - ch.center.x, cp.z - ch.center.z);
        const near = d < nearDist + CELL * 0.7;
        for (const o of ch.near) o.visible = near;
        for (const o of ch.shade) o.visible = near && d < nearDist * 0.3 + CELL * 0.5;
        for (const o of ch.far) o.visible = !near;
      }
    },
  };
}

/** Sierra de fondo: relieve con crestas y barrancos, iluminado por el sol y velado por la distancia. */
function buildSierra(look: Setting): THREE.Mesh {
  const { cx, cz } = look, r0 = look.reach + 1500, bearing = Math.atan2(look.dir[1], look.dir[0]);
  const seg = 640, rings = look.peaks > 1.5 ? 38 : 26, W = 512, H = 128, a1 = fbm(W, H, 9, 7, 401, 0.45), a2 = fbm(W, H, 40, 4, 402, 0.5), hs = new Float32Array((seg + 1) * (rings + 1)), pos: number[] = [], col: number[] = [], idx: number[] = [];
  const at = (f: Float32Array, u: number, v: number) => { const x = u * W, y = v * (H - 1), i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, g = (a: number, b: number) => f[Math.min(H - 1, b) * W + (a % W)]; return (g(i, j) * (1 - fx) + g(i + 1, j) * fx) * (1 - fy) + (g(i, j + 1) * (1 - fx) + g(i + 1, j + 1) * fx) * fy; };
  const ridge = (a: number) => 190 + 130 * Math.sin(a * 3 + 0.7) + 80 * Math.sin(a * 7 + 2.1) + 40 * Math.sin(a * 17);
  for (let j = 0; j <= rings; j++) for (let k = 0; k <= seg; k++) {
    const u = (k % seg) / seg, t = j / rings, n = 1 - Math.abs(at(a1, u, t) * 2 - 1) * 1.7, env = Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.03));
    const a = u * Math.PI * 2, r = r0 + t * 2600;
    let y = Math.max(0, ridge(a + t * 1.3) * look.peaks * env * (0.35 + 0.95 * Math.max(0, n)) + (at(a2, u, t) - 0.5) * 95 * env * Math.min(1, look.peaks)) - 20;
    // Picos altos: aristas y canales finos, para que la nieve no quede lisa
    if (look.peaks > 1.5) y += (1 - Math.abs(at(a2, u, t) * 2 - 1) * 1.6) * 190 * env * Math.min(1, y / 260);
    if (look.land === 'isla') { const da = Math.atan2(Math.sin(a - bearing), Math.cos(a - bearing)), cone = Math.hypot(da * 2.1, (t - 0.5) * 2.2); y = y * 0.7 + 760 * Math.pow(Math.max(0, 1 - cone), 1.5) * (0.8 + 0.3 * n); }
    if (look.sea !== null) { const w = seaAt(look, cx + Math.cos(a) * r, cz + Math.sin(a) * r); y = y * (1 - w) + (look.sea - 30) * w; }
    hs[j * (seg + 1) + k] = y;
  }
  const sun = new THREE.Vector3(0.31, 0.41, -0.86).normalize(), n = new THREE.Vector3(), c = new THREE.Color(), haze = HORIZON, wood = new THREE.Color(look.wood), dry = new THREE.Color(look.dry), rock = new THREE.Color(look.rock), snow = new THREE.Color(0.92, 0.95, 1);
  for (let j = 0; j <= rings; j++) for (let k = 0; k <= seg; k++) {
    const a = (k / seg) * Math.PI * 2, t = j / rings, r = r0 + t * 2600, h = (q: number, w: number) => hs[Math.min(rings, Math.max(0, w)) * (seg + 1) + ((q + seg) % seg)];
    const da = (h(k + 1, j) - h(k - 1, j)) / ((r * Math.PI * 4) / seg), dr = (h(k, j + 1) - h(k, j - 1)) / (5200 / rings), y = h(k, j), slope = Math.hypot(da, dr), sp = at(a2, (k % seg) / seg, t);
    n.set(-dr * Math.cos(a) + da * Math.sin(a), 1, -dr * Math.sin(a) - da * Math.cos(a)).normalize();
    c.copy(wood).lerp(dry, THREE.MathUtils.smoothstep(sp + y / 900, 0.45, 0.75)).lerp(rock, THREE.MathUtils.smoothstep(slope + y / 700, 0.55, 1.1));
    c.lerp(snow, THREE.MathUtils.smoothstep(y + (sp - 0.5) * 420 - Math.max(0, slope - 0.5) * 620, look.snow - 40, look.snow + 50));
    c.multiplyScalar(0.42 + 1.75 * Math.max(0, n.dot(sun)));
    c.lerp(haze, 0.2 + 0.3 * t);
    pos.push(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r); col.push(c.r, c.g, c.b);
  }
  for (let j = 0; j < rings; j++) for (let k = 0; k < seg; k++) { const a = j * (seg + 1) + k, b = a + 1, d = a + seg + 1; idx.push(a, b, d, b, d + 1, d); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  // La luz y la distancia ya van en el color
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  m.name = 'sierra'; m.userData.sinAO = true;
  return m;
}
