import * as THREE from 'three';
import type { Track } from '@v10/track';
import { terrainRise } from '../trackMesh';
import { nearStand } from './facilities';
import { clearance, groundY, inPitArea, mergeGeometries, placed, projectPoint, rng } from './common';

/** Altura del terreno visible en (x, z), coherente con la malla del terreno. */
export function terrainY(track: Track, x: number, z: number): number {
  const p = projectPoint(track, x, z);
  return groundY(track, x, z) + terrainRise(p.dist, x, z) - 0.25;
}

/** Árbol de bajo coste: tronco y dos conos (pino) o esfera achatada (encina), con color por vértice. */
export function treeGeometry(kind: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.25, 0.35, 3, 5); trunk.translate(0, 1.5, 0);
  parts.push(placed(trunk, new THREE.Vector3(), 0, 0x5a4330));
  if (kind === 0) {
    const a = new THREE.ConeGeometry(2.6, 6, 7); a.translate(0, 5.5, 0);
    const b = new THREE.ConeGeometry(1.8, 4.5, 7); b.translate(0, 8.5, 0);
    parts.push(placed(a, new THREE.Vector3(), 0, 0x2f5a35), placed(b, new THREE.Vector3(), 0, 0x386b3e));
  } else {
    const c = new THREE.IcosahedronGeometry(3.2, 0); c.scale(1, 0.8, 1); c.translate(0, 5, 0);
    parts.push(placed(c, new THREE.Vector3(), 0, 0x4f6f34));
  }
  return mergeGeometries(parts);
}

/** Textura de los impostores: siluetas pintadas, pino a la izquierda y encina a la derecha. */
function impostorTexture(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#5a4330'; ctx.fillRect(28, 96, 8, 32); ctx.fillRect(92, 96, 8, 32);
  ctx.fillStyle = '#2f5a35'; ctx.beginPath(); ctx.moveTo(32, 20); ctx.lineTo(60, 104); ctx.lineTo(4, 104); ctx.fill();
  ctx.fillStyle = '#386b3e'; ctx.beginPath(); ctx.moveTo(32, 0); ctx.lineTo(52, 60); ctx.lineTo(12, 60); ctx.fill();
  ctx.fillStyle = '#4f6f34'; ctx.beginPath(); ctx.ellipse(96, 62, 30, 34, 0, 0, Math.PI * 2); ctx.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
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
  const cx = (minX + maxX) / 2, cz = (minZ + maxZ) / 2;
  const rand = rng(2025);
  // Árboles altos solo lejos de la pista (plano: «árboles altos solo en zonas lejanas»), en bosquetes.
  const cells = new Map<string, { kind: number; m: THREE.Matrix4 }[]>();
  const M = 650;
  const clump = (x: number, z: number) => Math.sin(x * 0.006 + 1.3) * Math.cos(z * 0.0075 - 0.4) + Math.sin(x * 0.017 + z * 0.013) * 0.5;
  let count = 0;
  for (let k = 0; k < 40000 && count < 6500 * density; k++) {
    const x = minX - M + rand() * (maxX - minX + 2 * M), z = minZ - M + rand() * (maxZ - minZ + 2 * M);
    if (clump(x, z) < 0.15) continue;
    if (clearance(track, x, z) < 45 || blocked(x, z)) continue;
    const kind = rand() < 0.6 ? 0 : 1;
    const sc = 0.8 + rand() * 0.6;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, terrainY(track, x, z), z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28), new THREE.Vector3(sc, sc, sc));
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key)!.push({ kind, m });
    count++;
  }
  const geos = [treeGeometry(0), treeGeometry(1)];
  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true });
  // Impostor: dos planos cruzados, con su mitad de la textura; cada celda, una sola malla
  const impGeos = [0, 1].map((k) => {
    const a = new THREE.PlaneGeometry(6, 12); a.translate(0, 6, 0);
    const g = mergeGeometries([a, a.clone().rotateY(Math.PI / 2)]), uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) / 2 + k / 2);
    return g;
  });
  const impMat = new THREE.MeshStandardMaterial({ map: impostorTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1 });
  const chunks: { center: THREE.Vector3; near: THREE.Object3D[]; far: THREE.Object3D[] }[] = [];
  for (const [key, list] of cells) {
    const [ix, iz] = key.split(',').map(Number);
    const center = new THREE.Vector3((ix + 0.5) * CELL, 0, (iz + 0.5) * CELL);
    const near: THREE.Object3D[] = [], far: THREE.Object3D[] = [];
    for (const kind of [0, 1]) {
      const items = list.filter((t) => t.kind === kind);
      if (!items.length) continue;
      const a = new THREE.InstancedMesh(geos[kind], treeMat, items.length);
      items.forEach((t, k) => { a.setMatrixAt(k, t.m); });
      a.castShadow = true; a.receiveShadow = true;
      a.userData.sinAO = true; // la oclusión (0,6 m) no se aprecia en árboles a más de 45 m
      a.computeBoundingSphere();
      near.push(a);
      group.add(a);
    }
    const f = new THREE.Mesh(mergeGeometries(list.map((t) => impGeos[t.kind].clone().applyMatrix4(t.m))), impMat);
    f.userData.sinAO = true;
    far.push(f);
    group.add(f);
    chunks.push({ center, near, far });
  }

  // Gramíneas y flores nativas cada 80–100 m junto a los paseos (detrás de las barreras, matas bajas)
  const tuft = new THREE.ConeGeometry(0.5, 1.1, 5); tuft.translate(0, 0.55, 0);
  const tufts: THREE.Matrix4[] = [];
  const tuftCol: THREE.Color[] = [];
  const grassCols = [0x9aa65a, 0xb7a25c, 0x7e9b52, 0xc9b26f];
  const flowerCols = [0xdd7157, 0xd5a12b, 0xf4f6f7, 0x9b6fc4];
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
  const tm = new THREE.InstancedMesh(tuft, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), tufts.length);
  tufts.forEach((m, k) => { tm.setMatrixAt(k, m); tm.setColorAt(k, tuftCol[k]); });
  tm.receiveShadow = true;
  group.add(tm);

  group.add(buildSierra(cx, cz, Math.hypot(maxX - minX, maxZ - minZ) / 2 + 1500));

  return {
    group,
    update(camera) {
      const cp = camera.position;
      for (const ch of chunks) {
        const d = Math.hypot(cp.x - ch.center.x, cp.z - ch.center.z);
        const near = d < nearDist + CELL * 0.7;
        for (const o of ch.near) { o.visible = near; o.castShadow = d < nearDist * 0.55 + CELL * 0.5; }
        for (const o of ch.far) o.visible = !near;
      }
    },
  };
}

/** Sierra de fondo: anillo de montañas con perspectiva aérea (más azuladas y claras en las cumbres). */
function buildSierra(cx: number, cz: number, r0: number): THREE.Mesh {
  const seg = 256, rings = 4;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const base = new THREE.Color(0x56664f), mid = new THREE.Color(0x7d8a92), top = new THREE.Color(0xa9b6c0);
  const ridge = (a: number) => 180 + 140 * Math.sin(a * 3 + 0.7) + 90 * Math.sin(a * 7 + 2.1) + 55 * Math.sin(a * 17) + 25 * Math.sin(a * 41);
  for (let j = 0; j <= rings; j++) {
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      const t = j / rings;
      const r = r0 + t * 2200;
      const h = Math.max(0, ridge(a + j * 0.4) * Math.sin(Math.PI * Math.min(1, t * 1.15 + 0.08)) * (0.6 + 0.5 * t)) - 20;
      pos.push(cx + Math.cos(a) * r, h, cz + Math.sin(a) * r);
      const c = base.clone().lerp(mid, Math.min(1, h / 250)).lerp(top, Math.max(0, (h - 250) / 250)).lerp(new THREE.Color(0xb7c3cc), t * 0.5);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < rings; j++) for (let k = 0; k < seg; k++) {
    const a = j * (seg + 1) + k, b = a + 1, c = a + seg + 1, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Sin iluminación: la perspectiva aérea ya va en el color (a contraluz del sol bajo saldría negra)
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  m.name = 'sierra';
  m.userData.sinAO = true;
  return m;
}
