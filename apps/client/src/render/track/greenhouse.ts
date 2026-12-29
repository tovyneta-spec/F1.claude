import * as THREE from 'three';
import type { Track } from '@v10/track';
import { box, groundY, mergeGeometries, placed, rng } from './common';
import { planted, treeGeometry } from './foliage';
import { lum, rib, vault, waterMaterial, type Batch, type Frame } from './vault';

/** Recorrido de la salida de boxes en (s, d) de la pista: sale del carril, serpentea y vuelve al muro antes de T1. */
const LANE: [number, number][] = [[132, 16.5], [150, 17], [172, 24], [194, 36], [224, 46], [256, 34], [288, 44], [322, 42], [348, 30], [368, 18.5], [388, 14.5], [410, 13.4]];
const GLASS_FROM = 0.16, GLASS_TO = 0.86;

/** Invernadero Invertido: túnel de cristal sobre la salida de boxes, con árboles colgados del techo. Solo decorado. */
export function buildGreenhouse(track: Track, group: THREE.Group, batch: Batch, uTime: { value: number }) {
  const side = track.meta.pits!.side, Z = 'invernadero';
  const curve = new THREE.CatmullRomCurve3(LANE.map(([s, d]) => { const p = track.pointAt(s, side * d).pos; return new THREE.Vector3(p.x, 0, p.z); }), false, 'centripetal');
  const M = 110, frames: Frame[] = [];
  for (let k = 0; k <= M; k++) {
    const t = k / M, p = curve.getPointAt(t), d = curve.getTangentAt(t);
    p.y = groundY(track, p.x, p.z);
    const u = Math.max(0, Math.min(1, (t - GLASS_FROM) / (GLASS_TO - GLASS_FROM))), wide = Math.sin(Math.PI * u) ** 0.6;
    frames.push({ p, n: new THREE.Vector3(d.z, 0, -d.x).normalize(), half: 5 + 6.5 * wide, h: 6.5 + 7 * wide });
  }
  // Calzada: cristal oscuro con bordes de luz
  const ribbon = (a: number, b: number, lift: number, color: THREE.Color | number) => {
    const pos: number[] = [], idx: number[] = [];
    frames.forEach((f, k) => {
      for (const o of [a, b]) { const x = f.p.x + f.n.x * o, z = f.p.z + f.n.z * o; pos.push(x, f.p.y + lift, z); }
      if (k) { const v = k * 2; idx.push(v - 2, v, v - 1, v - 1, v, v + 1); }
    });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const n = g.attributes.normal; for (let k = 0; k < n.count; k++) n.setXYZ(k, 0, 1, 0);
    return placed(g, new THREE.Vector3(), 0, color);
  };
  const road = new THREE.Mesh(ribbon(-3, 3, 0.06, 0x1d3a44), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.35, side: THREE.DoubleSide }));
  road.receiveShadow = true; group.add(road);
  batch.glow(Z, ribbon(-3.25, -3, 0.08, lum(0x35d6c2, 1.5)), ribbon(3, 3.25, 0.08, lum(0x35d6c2, 1.5)));

  const inside = frames.slice(Math.round(M * GLASS_FROM), Math.round(M * GLASS_TO) + 1);
  // Suelo ajardinado
  const floor: THREE.BufferGeometry[] = [];
  inside.forEach((f, k) => {
    if (k % 3 === 0) batch.add(Z, rib(f, 0.3, 0.26, k % 6 ? 0xf4f6f7 : 0x2f9c8f));
    if (k % 6 === 3) batch.glow(Z, rib(f, 0.08, 0.14, lum(k % 12 === 3 ? 0x5ff0d0 : 0xffb0d8, 1.9), 0.32));
    if (k) {
      const e = inside[k - 1];
      const g = new THREE.BufferGeometry(), c: number[] = [];
      for (const [fr, o] of [[e, -1], [f, -1], [e, 1], [f, -1], [f, 1], [e, 1]] as [Frame, number][]) c.push(fr.p.x + fr.n.x * o * fr.half, fr.p.y + 0.03, fr.p.z + fr.n.z * o * fr.half);
      g.setAttribute('position', new THREE.Float32BufferAttribute(c, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: 18 }, (_, q) => (q % 3 === 1 ? 1 : 0)), 3));
      floor.push(placed(g, new THREE.Vector3(), 0, 0x4d7a3f));
    }
  });
  batch.add(Z, ...floor);
  const glass = new THREE.Mesh(vault(inside, 0.12), new THREE.MeshStandardMaterial({ color: 0xc8f5e6, transparent: true, opacity: 0.15, roughness: 0.05, metalness: 0.25, side: THREE.DoubleSide, depthWrite: false }));
  glass.userData.sinAO = true; group.add(glass);

  const rand = rng(31), hanging = [0, 1].map((k) => treeGeometry(k, true).clone().rotateX(Math.PI)); // copa hacia abajo
  const petal = new THREE.SphereGeometry(0.5, 7, 4); petal.scale(0.55, 0.16, 1); petal.translate(0, 0, 0.55); petal.rotateX(-0.5);
  const flowerCol = [0xff7a5c, 0xffc24a, 0xff8fd0, 0x5ff0e0, 0xb58bff];
  const ponds: THREE.BufferGeometry[] = [];
  const spot = (f: Frame, o: number, y: number) => f.p.clone().addScaledVector(f.n, o).setY(f.p.y + y);
  for (let k = 6; k < inside.length - 6; k += 3) {
    const f = inside[k], sd = (k / 3) % 2 ? 1 : -1, off = Math.min(f.half - 2.4, 7.2);
    const roofAt = (o: number) => 1.2 + (f.h - 1.2) * Math.sqrt(Math.max(0, 1 - (o / f.half) ** 2));
    // Árbol colgante a un lado; flor gigante o estanque al otro
    batch.leaf(Z, planted(hanging[(k / 3) % 3 === 0 ? 1 : 0], spot(f, sd * off * 0.72, roofAt(off * 0.72)), rand() * 6, 0.72));
    if (k % 2) {
      const h = 3.2 + rand() * 2.4, c = lum(flowerCol[k % 5], 1.35), base = spot(f, -sd * off, 0), yaw = rand() * 6;
      batch.add(Z, placed(new THREE.CylinderGeometry(0.09, 0.14, h, 6).translate(0, h / 2, 0), base, 0, 0x3f7a3a));
      for (let q = 0; q < 6; q++) batch.glow(Z, placed(petal, base.clone().setY(base.y + h), yaw + (q * Math.PI) / 3, c, 2.2));
      batch.glow(Z, placed(new THREE.SphereGeometry(0.35, 8, 6), base.clone().setY(base.y + h + 0.1), 0, lum(0xfff0b0, 1.8)));
    } else {
      const g = new THREE.CircleGeometry(1, 20); g.rotateX(-Math.PI / 2); g.scale(1.9, 1, 2.6);
      ponds.push(placed(g, spot(f, -sd * off, 0.12), Math.atan2(-f.n.z, f.n.x), 0xffffff));
    }
    // Hojas suspendidas de hilos
    for (let q = 0; q < 3; q++) {
      const o = (rand() * 2 - 1) * off, top = roofAt(o), len = Math.min(1 + rand() * 1.4, top - 6);
      if (len < 0.4) continue;
      batch.add(Z, placed(box(0.03, len, 0.03, 0, -len, 0), spot(f, o, top), 0, 0x8fb39a), placed(new THREE.OctahedronGeometry(0.45, 0).scale(0.5, 1, 0.15), spot(f, o, top - len), rand() * 6, [0x6fb35a, 0x9ad06a, 0x3f9a7a][q]));
    }
  }
  const wm = new THREE.Mesh(mergeGeometries(ponds), waterMaterial(uTime)); wm.userData.sinAO = true; group.add(wm);

  // Final del carril: valla cerrada con galones junto al muro (las paradas no forman parte del juego)
  const last = frames[M], gy = Math.atan2(-last.n.z, last.n.x);
  for (let q = 0; q < 6; q++) {
    batch.add(Z, placed(box(1.05, 0.5, 0.15, (q - 2.5) * 1.05, 0.55, 0), last.p, gy, q % 2 ? 0xf4f6f7 : 0xdd7157));
  }
  for (const x of [-3.2, 3.2]) batch.add(Z, placed(box(0.2, 1.3, 0.2, x, 0, 0), last.p, gy, 0x2b3135));

  return { blocked: (x: number, z: number) => frames.some((f) => Math.hypot(x - f.p.x, z - f.p.z) < 18) };
}
