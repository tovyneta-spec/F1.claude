import * as THREE from 'three';
import type { Track } from '@v10/track';
import { clipOffset } from '../trackMesh';
import { concreteTexture, fenceTexture, labelTexture, stoneTexture, tyreWallTexture } from '../textures';
import { box, groundY, mergeGeometries, placeAt, placed, themeColor, themeName } from './common';

const STEP = 2; // muestras de pista entre vértices de los muros
const SKIRT = 2.5; // cimiento bajo el suelo: tapa el hueco con el terreno en los taludes

interface WallSpec {
  include: (i: number) => boolean;
  height: number;
  thick: number;
  /** Altura de la franja superior con el color del sector (0 = todo el muro se tiñe). */
  band: number;
}

/**
 * Muro continuo a lo largo de la barrera de un lado: cara interior, superior y
 * exterior. Color por vértice: el del sector temático en la franja superior.
 */
function wall(track: Track, side: 1 | -1, spec: WallSpec): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const white = new THREE.Color(1, 1, 1);
  const n = track.n;
  let prev = -1;
  // Perfil transversal (d relativo hacia fuera, altura, v, ¿franja?)
  const H = spec.height, T = spec.thick, b = spec.band;
  const prof: [number, number, number, boolean][] = b > 0
    ? [[0, -SKIRT, 0, false], [0, 0, 0, false], [0, H - b, (H - b) / H, false], [0, H - b, (H - b) / H, true], [0, H, 1, true], [T, H, 1, true], [T, 0, 0, false], [T, -SKIRT, 0, false]]
    : [[0, -SKIRT, 0, true], [0, 0, 0, true], [0, H, 1, true], [T, H, 1, true], [T, 0, 0, true], [T, -SKIRT, 0, true]];
  // Pares de vértices que forman cara (índices del perfil)
  const faces = b > 0 ? [[0, 1], [1, 2], [3, 4], [4, 5], [5, 6], [6, 7]] : [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]];
  for (let k = 0; k <= n; k += STEP) {
    const i = k % n;
    if (!spec.include(i)) { prev = -1; continue; }
    const e = side > 0 ? track.barrierL[i] : track.barrierR[i];
    const d0 = clipOffset(track, i, side * e);
    const lx = track.tz[i], lz = -track.tx[i];
    const x0 = track.px[i] + lx * d0, z0 = track.pz[i] + lz * d0;
    const y0 = groundY(track, x0, z0);
    const tc = themeColor(track, track.s[i]);
    const base = pos.length / 3;
    for (const [dd, h, v, band] of prof) {
      pos.push(x0 + lx * side * dd, y0 + h - 0.05, z0 + lz * side * dd);
      uv.push(track.s[i] / 4, v);
      const c = band ? tc : white;
      col.push(c.r, c.g, c.b);
    }
    if (prev >= 0) {
      for (const [a, c] of faces) {
        const p0 = prev + a, p1 = prev + c, q0 = base + a, q1 = base + c;
        if (side > 0) idx.push(p0, q0, p1, p1, q0, q1); else idx.push(p0, p1, q0, p1, q1, q0);
      }
    }
    prev = base;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Valla sobre la barrera (malla con transparencia), de `h` metros. */
function fence(track: Track, side: 1 | -1, include: (i: number) => boolean, base: (i: number) => number, h: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let prev = -1;
  for (let k = 0; k <= track.n; k += STEP) {
    const i = k % track.n;
    if (!include(i)) { prev = -1; continue; }
    const e = side > 0 ? track.barrierL[i] : track.barrierR[i];
    const d0 = clipOffset(track, i, side * (e + 0.3));
    const x = track.px[i] + track.tz[i] * d0, z = track.pz[i] - track.tx[i] * d0;
    const y = groundY(track, x, z) + base(i);
    const v = pos.length / 3;
    pos.push(x, y, z, x, y + h, z);
    uv.push(track.s[i] / 1.5, 0, track.s[i] / 1.5, h / 1.5);
    if (prev >= 0) idx.push(prev, v, prev + 1, prev + 1, v, v + 1);
    prev = v;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Barreras de hormigón y de neumáticos, vallas, carteles de distancia y placas de curva. */
export function buildFurniture(track: Track, profile: Float64Array): THREE.Group {
  const group = new THREE.Group();
  group.name = 'mobiliario';
  const mk = (g: THREE.BufferGeometry, m: THREE.Material, shadows = true) => {
    if (!g.index || g.index.count === 0) return;
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = shadows; mesh.receiveShadow = true;
    if (m.transparent) mesh.userData.sinAO = true;
    group.add(mesh);
  };
  const concrete = new THREE.MeshStandardMaterial({ map: concreteTexture(), vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
  const stone = new THREE.MeshStandardMaterial({ map: stoneTexture(), vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  const tyres = new THREE.MeshStandardMaterial({ map: tyreWallTexture(), vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.5 });
  for (const side of [1, -1] as const) {
    const type = side > 0 ? track.barrierTL : track.barrierTR;
    const cantil = (i: number) => themeName(track, track.s[i]) === 'Cantil';
    mk(wall(track, side, { include: (i) => type[i] === 1 && !cantil(i), height: 1.05, thick: 0.5, band: 0.22 }), concrete);
    // Cantil: muro de piedra más alto con vetas de cobre
    mk(wall(track, side, { include: (i) => type[i] === 1 && cantil(i), height: 2.4, thick: 0.9, band: 0.18 }), stone);
    mk(wall(track, side, { include: (i) => type[i] === 0, height: 0.95, thick: 1.0, band: 0 }), tyres);
    // Vallas: sobre todas las barreras salvo el muro de roca del cantil
    const tn = track.meta.tunnel, inTunnel = (i: number) => !!tn && track.s[i] > tn.from - 1 && track.s[i] < tn.to + 1;
    mk(fence(track, side, (i) => !(type[i] === 1 && cantil(i)) && !inTunnel(i), (i) => (type[i] === 1 ? 1.05 : 0.95), 3.2), fenceMat, false);
  }
  group.add(distanceBoards(track, profile));
  group.add(cornerPlates(track));
  return group;
}

/** Carteles de 300, 200 y 100 m antes de las frenadas fuertes, por el exterior de la curva. */
function distanceBoards(track: Track, profile: Float64Array): THREE.Group {
  const g = new THREE.Group();
  const mats = [300, 200, 100].map((m) => new THREE.MeshStandardMaterial({ map: labelTexture(String(m), '#f4f6f7', '#172b36', 256, 128, '#172b36'), roughness: 0.7 }));
  const panel = new THREE.PlaneGeometry(2.2, 1.1);
  const postGeo: THREE.BufferGeometry[] = [];
  const boards: THREE.BufferGeometry[][] = [[], [], []]; // un solo objeto por distancia
  for (const c of track.meta.corners ?? []) {
    const ia = track.indexAt(c.from), ic = track.indexAt(c.apex);
    let vmax = 0;
    for (let k = 0; k < 450; k++) vmax = Math.max(vmax, profile[(ia - k + track.n) % track.n]);
    const vmin = profile[ic];
    if ((vmax - vmin) * 3.6 < 70) continue; // solo frenadas de más de 70 km/h
    const side = track.curvature[ic] > 0 ? -1 : 1; // exterior de la curva
    [300, 200, 100].forEach((m, k) => {
      const s = (c.from - m + track.length) % track.length;
      const i = track.indexAt(s);
      const e = side > 0 ? track.barrierL[i] : track.barrierR[i];
      const p = placeAt(track, s, side * (e + 0.75)); // asoman por encima de la valla
      // mirando a los coches que llegan
      boards[k].push(placed(panel, p.pos.clone().add(new THREE.Vector3(0, 4.7, 0)), p.yaw + Math.PI));
      postGeo.push(placed(box(0.12, 4.2, 0.12), p.pos, p.yaw, 0x485f69));
    });
  }
  boards.forEach((b, k) => { if (b.length) { const m = new THREE.Mesh(mergeGeometries(b), mats[k]); m.castShadow = true; g.add(m); } });
  if (postGeo.length) g.add(new THREE.Mesh(mergeGeometries(postGeo), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.4 })));
  return g;
}

/** Placas T1–T18 de gran formato, con el color de su sector, por el exterior del vértice. */
function cornerPlates(track: Track): THREE.Group {
  const g = new THREE.Group();
  const corners = track.meta.corners ?? [];
  if (!corners.length) return g;
  // Todas las placas en una sola textura (una fila por curva)
  const rows = corners.length, atlas = document.createElement('canvas');
  atlas.width = 256; atlas.height = 128 * rows;
  const ctx = atlas.getContext('2d')!;
  const panels: THREE.BufferGeometry[] = [];
  const posts: THREE.BufferGeometry[] = [];
  corners.forEach((c, row) => {
    const ic = track.indexAt(c.apex);
    const side = track.curvature[ic] > 0 ? -1 : 1;
    const s = (c.from + track.length - 10) % track.length;
    const i = track.indexAt(s);
    const e = side > 0 ? track.barrierL[i] : track.barrierR[i];
    const p = placeAt(track, s, side * (e + 4));
    const col = '#' + themeColor(track, c.apex).getHexString();
    ctx.drawImage(labelTexture(c.name, col, '#ffffff', 256, 128).image as HTMLCanvasElement, 0, row * 128);
    const panel = new THREE.PlaneGeometry(5, 2.5);
    const uv = panel.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setY(k, (rows - 1 - row + uv.getY(k)) / rows);
    // De cara a los coches que llegan, girada 30° hacia la pista
    const yaw = p.yaw + Math.PI - side * 0.5;
    panels.push(placed(panel, p.pos.clone().add(new THREE.Vector3(0, 5.6, 0)), yaw));
    for (const dx of [-2, 2]) {
      const off = new THREE.Vector3(dx, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      posts.push(placed(box(0.15, 4.4, 0.15), p.pos.clone().add(off), 0, 0x2b3a42));
    }
  });
  const map = new THREE.CanvasTexture(atlas);
  map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const m = new THREE.Mesh(mergeGeometries(panels), new THREE.MeshStandardMaterial({ map, roughness: 0.6 }));
  m.castShadow = true;
  g.add(m);
  if (posts.length) g.add(new THREE.Mesh(mergeGeometries(posts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })));
  return g;
}
