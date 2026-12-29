import * as THREE from 'three';
import { mergeGeometries, rng } from './common';

/**
 * Árboles y arbustos de tarjetas: ramas con hojas pintadas en una textura con recorte. La textura es
 * casi gris y el color va en los vértices, así un solo material sirve para toda la vegetación.
 */
const N = 512;
let atlas: HTMLCanvasElement | null = null;
/** Cuadrantes: hojas (arriba izda.), acículas (arriba dcha.) y corteza (abajo). */
function atlasCanvas(): HTMLCanvasElement {
  if (atlas) return atlas;
  const c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d')!, r = rng(77), H = N / 2;
  g.lineCap = 'round';
  // Rama frondosa: las hojas de fuera, más claras
  for (let k = 0; k < 620; k++) {
    const t = k / 620, a = r() * 6.283, d = Math.pow(r(), 0.85) * 118 * (0.72 + 0.28 * Math.sin(a * 7 + 1)), x = H / 2 + Math.cos(a) * d, y = H / 2 + Math.sin(a) * d * 0.94;
    const v = 84 + t * 120 + r() * 46 - (y / H) * 30, l = 5 + r() * 6;
    g.save(); g.translate(x, y); g.rotate(a + (r() - 0.5) * 2.2);
    g.fillStyle = `rgb(${v * 1.02},${v},${v * 0.86})`; g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(0, -l * 0.62, l, 0); g.quadraticCurveTo(0, l * 0.62, -l, 0); g.fill();
    g.strokeStyle = `rgba(255,255,230,.16)`; g.lineWidth = 0.8; g.beginPath(); g.moveTo(-l, 0); g.lineTo(l, 0); g.stroke();
    g.restore();
  }
  // Rama de conífera, de izquierda (tronco) a derecha (punta)
  for (let k = 0; k < 30; k++) for (const s of [-1, 1]) {
    const x0 = H + 8 + k * 7.4, len = 96 * Math.sin(Math.PI * Math.min(1, 0.2 + k / 33)) * (0.75 + r() * 0.35), x1 = x0 + len * 0.55, y1 = H / 2 + s * len;
    for (let q = 0; q < 40; q++) {
      const t = q / 40, x = x0 + (x1 - x0) * t, y = H / 2 + (y1 - H / 2) * t, v = 88 + t * 82 + r() * 44, a = Math.atan2(y1 - H / 2, x1 - x0) + (q % 2 ? 0.75 : -0.75), l = 11 * (1 - t * 0.5);
      g.strokeStyle = `rgb(${v * 0.96},${v},${v * 0.92})`; g.lineWidth = 1.8; g.beginPath(); g.moveTo(x, y); g.lineTo(Math.min(N - 3, x + Math.cos(a) * l), y + Math.sin(a) * l); g.stroke();
    }
  }
  // Corteza
  g.fillStyle = '#a79a8c'; g.fillRect(0, H + 8, N, H - 8);
  for (let k = 0; k < 1500; k++) { const x = r() * N, y = H + 10 + r() * (H - 10), v = 60 + r() * 150; g.fillStyle = `rgba(${v},${v * 0.94},${v * 0.86},.5)`; g.fillRect(x, y, 1 + r() * 4, 8 + r() * 34); }
  // El borde de cada recorte conserva el color de la hoja (si no, los mipmaps oscurecen el contorno)
  const im = g.getImageData(0, 0, N, H), d = im.data;
  for (let k = 0; k < d.length; k += 4) if (d[k + 3] < 8) { d[k] = 128; d[k + 1] = 130; d[k + 2] = 112; d[k + 3] = 1; }
  g.putImageData(im, 0, 0);
  return (atlas = c);
}

let mat: THREE.MeshStandardMaterial | null = null;
export function foliageMaterial(): THREE.MeshStandardMaterial {
  if (mat) return mat;
  const t = new THREE.CanvasTexture(atlasCanvas()); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return (mat = leafy(new THREE.MeshStandardMaterial({ map: t, vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.82 })));
}

/** Las dos caras de la hoja se iluminan igual y dejan pasar algo de luz a contraluz. */
function leafy(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <opaque_fragment>', `
        #if NUM_DIR_LIGHTS > 0
          outgoingLight += diffuseColor.rgb * vec3(1.0, 1.05, 0.5) * directionalLights[0].color * 0.055 * pow(max(dot(normalize(vViewPosition), -directionalLights[0].direction), 0.0), 3.0);
        #endif
        #include <opaque_fragment>`);
  };
  return m;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** Tarjeta de `w`×`h` con recorte `u0,v0,u1,v1`, orientada, con normal y color propios. */
function card(w: number, h: number, uv: number[], m: THREE.Matrix4, n: THREE.Vector3, k: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h).toNonIndexed(), a = g.attributes.uv, c = new Float32Array(18).fill(k);
  for (let i = 0; i < a.count; i++) a.setXY(i, uv[0] + a.getX(i) * (uv[2] - uv[0]), uv[1] + a.getY(i) * (uv[3] - uv[1]));
  g.applyMatrix4(m);
  for (let i = 0; i < 6; i++) g.attributes.normal.setXYZ(i, n.x, n.y, n.z);
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
const LEAF = [0.004, 0.504, 0.496, 0.996], NEEDLE = [0.504, 0.504, 0.996, 0.996];
const bark = (g: THREE.BufferGeometry) => {
  const q = g.toNonIndexed(), a = q.attributes.uv, n = a.count, c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a.setXY(i, a.getX(i) * 0.9 + 0.05, 0.03 + a.getY(i) * 0.4); c[i * 3] = 0.42; c[i * 3 + 1] = 0.34; c[i * 3 + 2] = 0.27; }
  q.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return q;
};
const tint = (g: THREE.BufferGeometry, hex: number) => { const c = new THREE.Color(hex), a = g.attributes.color; for (let i = 0; i < a.count; i++) a.setXYZ(i, a.getX(i) * c.r, a.getY(i) * c.g, a.getZ(i) * c.b); return g; };

/** Copa redondeada (radio ~1, centro en el origen) para árboles y arbustos: gris, se tiñe al colocarla. */
export function crownGeometry(cards: number, seed: number, flat = 0.8): THREE.BufferGeometry {
  const r = rng(seed), out: THREE.BufferGeometry[] = [], blobs = Array.from({ length: 5 }, (_, k) => V(Math.cos(k * 1.3) * 0.42 * (k ? 1 : 0), (r() - 0.4) * 0.5, Math.sin(k * 1.3) * 0.42 * (k ? 1 : 0)));
  for (let k = 0; k < cards; k++) {
    const y = 1 - (2 * (k + 0.5)) / cards, a = k * 2.39996 + r() * 0.5, h = Math.sqrt(1 - y * y), dir = V(Math.cos(a) * h, y, Math.sin(a) * h), b = blobs[k % 5];
    const p = b.clone().addScaledVector(dir, 0.42 + r() * 0.3), s = 0.85 + r() * 0.4;
    const m = new THREE.Matrix4().compose(V(p.x, p.y * flat, p.z), new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 1.5, r() * 6.283, r() * 6.283)), V(1, 1, 1));
    out.push(card(s, s, LEAF, m, p.clone().add(V(0, 0.35, 0)).normalize(), 0.62 + 0.42 * (p.y * 0.5 + 0.5)));
  }
  return mergeGeometries(out);
}

const cache = new Map<string, THREE.BufferGeometry>();
/** Árbol con tronco: 0 = pino, 1 = encina. Mide unos 10-11 m. `lite`: la mitad de tarjetas. */
export function treeGeometry(kind: number, lite = false): THREE.BufferGeometry {
  const key = `${kind}${lite}`, hit = cache.get(key); if (hit) return hit;
  const r = rng(kind + 5), parts: THREE.BufferGeometry[] = [];
  if (kind === 0) {
    parts.push(bark(new THREE.CylinderGeometry(0.06, 0.3, 10.4, 5).translate(0, 5.2, 0)));
    const tiers = lite ? 8 : 13, per = lite ? 5 : 6;
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1), y = 1.7 + f * 8.6, len = (3.1 * Math.pow(1 - f, 0.85) + 0.55) * (0.88 + r() * 0.24);
      for (let k = 0; k < per; k++) {
        const a = (k / per) * 6.283 + t * 1.9 + r() * 0.4, droop = -0.32 - r() * 0.2 + f * 0.75;
        const m = new THREE.Matrix4().makeTranslation(0, y, 0).multiply(new THREE.Matrix4().makeRotationY(a)).multiply(new THREE.Matrix4().makeRotationZ(droop)).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2 + (r() - 0.5) * 0.9)).multiply(new THREE.Matrix4().makeTranslation(len / 2, 0, 0));
        parts.push(tint(card(len, len * 0.95, NEEDLE, m, V(Math.cos(a), 0.75, -Math.sin(a)).normalize(), 0.7 + 0.45 * f), 0x7d9a62));
      }
    }
  } else {
    parts.push(bark(new THREE.CylinderGeometry(0.2, 0.42, 4.2, 6).translate(0, 2.1, 0)));
    for (let k = 0; k < 4; k++) parts.push(bark(new THREE.CylinderGeometry(0.06, 0.17, 3.2, 4).translate(0, 1.6, 0).rotateZ(0.7).rotateY(k * 1.6).translate(0, 3.2, 0)));
    parts.push(tint(crownGeometry(lite ? 44 : 76, 12).scale(3.6, 3.5, 3.6).translate(0, 6.6, 0), 0x86a052));
  }
  const g = mergeGeometries(parts); cache.set(key, g);
  return g;
}

/**
 * Impostores: cada árbol visto de lado, dibujado tarjeta a tarjeta con la misma textura
 * (en proyección ortogonal cada tarjeta es un paralelogramo, así que el dibujo es exacto).
 */
export function impostorMaterial(): THREE.MeshStandardMaterial {
  const src = atlasCanvas(), c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d')!, tmp = document.createElement('canvas'); tmp.width = tmp.height = 64; const tg = tmp.getContext('2d')!;
  for (const kind of [0, 1]) {
    const t = treeGeometry(kind), p = t.attributes.position, uv = t.attributes.uv, col = t.attributes.color, tris: { z: number; i: number }[] = [];
    for (let i = 0; i < p.count; i += 3) tris.push({ z: p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2), i });
    tris.sort((a, b) => a.z - b.z);
    const X = (i: number) => kind * 256 + 128 + p.getX(i) * 27, Y = (i: number) => 508 - p.getY(i) * 45;
    for (const { i } of tris) {
      const u = [0, 1, 2].map((k) => uv.getX(i + k) * N), v = [0, 1, 2].map((k) => (1 - uv.getY(i + k)) * N), x = [0, 1, 2].map((k) => X(i + k)), y = [0, 1, 2].map((k) => Y(i + k));
      const det = (u[1] - u[0]) * (v[2] - v[0]) - (u[2] - u[0]) * (v[1] - v[0]); if (Math.abs(det) < 1) continue;
      const A = ((x[1] - x[0]) * (v[2] - v[0]) - (x[2] - x[0]) * (v[1] - v[0])) / det, B = ((x[2] - x[0]) * (u[1] - u[0]) - (x[1] - x[0]) * (u[2] - u[0])) / det;
      const C = ((y[1] - y[0]) * (v[2] - v[0]) - (y[2] - y[0]) * (v[1] - v[0])) / det, D = ((y[2] - y[0]) * (u[1] - u[0]) - (y[1] - y[0]) * (u[2] - u[0])) / det;
      const u0 = Math.min(...u), v0 = Math.min(...v), w = Math.max(...u) - u0, h = Math.max(...v) - v0; if (w < 1 || h < 1) continue;
      // Teñir la muestra y pegarla solo dentro del triángulo
      const q = new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)); q.r = Math.min(1, q.r); q.g = Math.min(1, q.g); q.b = Math.min(1, q.b);
      tg.globalCompositeOperation = 'copy'; tg.drawImage(src, u0, v0, w, h, 0, 0, 64, 64); tg.globalCompositeOperation = 'multiply'; tg.fillStyle = `#${q.getHexString()}`; tg.fillRect(0, 0, 64, 64); tg.globalCompositeOperation = 'destination-in'; tg.drawImage(src, u0, v0, w, h, 0, 0, 64, 64);
      g.save(); g.beginPath(); g.moveTo(x[0], y[0]); g.lineTo(x[1], y[1]); g.lineTo(x[2], y[2]); g.clip();
      g.setTransform(A, C, B, D, x[0] - A * u[0] - B * v[0], y[0] - C * u[0] - D * v[0]); g.drawImage(tmp, 0, 0, 64, 64, u0, v0, w, h); g.restore();
    }
  }
  const im = g.getImageData(0, 0, 512, 512), d = im.data;
  for (let k = 0; k < d.length; k += 4) if (d[k + 3] < 8) { d[k] = 62; d[k + 1] = 78; d[k + 2] = 40; d[k + 3] = 1; }
  g.putImageData(im, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return leafy(new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.9 }));
}
/** Tamaño (m) del plano del impostor: el dibujo ocupa 256 px a 27 px/m y 508 px a 45 px/m. */
export const IMPOSTOR = { w: 256 / 27, h: 512 / 45 };

/** Copia colocada que multiplica el color de los vértices (conserva el sombreado de la copa). */
export function planted(g: THREE.BufferGeometry, pos: THREE.Vector3, yaw: number, scale = 1, color?: THREE.Color | number): THREE.BufferGeometry {
  const c = g.index ? g.toNonIndexed() : g.clone();
  c.applyMatrix4(new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw), V(scale, scale, scale)));
  if (color !== undefined) { const q = new THREE.Color(color), a = c.attributes.color; for (let i = 0; i < a.count; i++) a.setXYZ(i, a.getX(i) * q.r, a.getY(i) * q.g, a.getZ(i) * q.b); }
  return c;
}
