import * as THREE from 'three';
import type { Track } from '@v10/track';
import { newSample } from '@v10/physics';

const _smp = newSample();
const _pr = { i: 0, s: 0, d: 0, dist: 0 };

/** Color del sector temático en el recorrido s (gris neutro si el circuito no tiene temas). */
export function themeColor(track: Track, s: number): THREE.Color {
  for (const t of track.meta.themes ?? []) {
    if (t.from <= t.to ? s >= t.from && s < t.to : s >= t.from || s < t.to) return new THREE.Color(t.color);
  }
  return new THREE.Color(0x8a9399);
}

export function themeName(track: Track, s: number): string {
  for (const t of track.meta.themes ?? []) if (t.from <= t.to ? s >= t.from && s < t.to : s >= t.from || s < t.to) return t.name;
  return '';
}

/** Altura del suelo (superficie física) en (x, z). */
export function groundY(track: Track, x: number, z: number): number {
  track.sample(x, z, _smp);
  return _smp.height;
}

/** Posición en el suelo a `d` metros del eje en el recorrido s, con el rumbo de la pista. */
export function placeAt(track: Track, s: number, d: number): { pos: THREE.Vector3; yaw: number; i: number } {
  const p = track.pointAt(s, d);
  return { pos: new THREE.Vector3(p.pos.x, groundY(track, p.pos.x, p.pos.z), p.pos.z), yaw: p.yaw, i: p.i };
}

/** Distancia libre (m) detrás de la barrera del tramo más cercano (negativa = dentro de la zona de pista). */
export function clearance(track: Track, x: number, z: number): number {
  track.project(x, z, _pr);
  const edge = _pr.d > 0 ? track.barrierL[_pr.i] : track.barrierR[_pr.i];
  return _pr.dist - edge;
}

/** ¿(s, lado) cae en la franja del carril y el edificio de boxes? (con margen a lo largo) */
export function inPitArea(track: Track, s: number, side: number, margin = 15): boolean {
  const p = track.meta.pits;
  if (!p || Math.sign(side) !== p.side) return false;
  const L = track.length, len = ((p.to - p.from) % L + L) % L;
  return (((s - p.from + margin) % L) + L) % L <= len + 2 * margin;
}

/** Recorrido y lado de un punto. */
export function projectPoint(track: Track, x: number, z: number) {
  track.project(x, z, _pr);
  return { ..._pr };
}

/** Generador aleatorio con semilla (la escena sale igual en todos los clientes). */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** Une geometrías no indexadas o indexadas en una sola (posición, normal, uv, color opcionales). */
export function mergeGeometries(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const parts = list.map((g) => (g.index ? g.toNonIndexed() : g));
  const total = parts.reduce((a, g) => a + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2), col = new Float32Array(total * 3);
  const hasColor = parts.some((g) => g.attributes.color);
  let o = 0;
  for (const g of parts) {
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    nor.set(g.attributes.normal.array as Float32Array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array as Float32Array, o * 2);
    if (hasColor) {
      if (g.attributes.color) col.set(g.attributes.color.array as Float32Array, o * 3);
      else col.fill(1, o * 3, (o + n) * 3);
    }
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (hasColor) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

/** Geometría colocada: copia transformada y teñida (para fundir en un solo objeto). */
export function placed(g: THREE.BufferGeometry, pos: THREE.Vector3, yaw: number, color?: THREE.Color | number | string, scale = 1, tilt = 0): THREE.BufferGeometry {
  const c = (g.index ? g.toNonIndexed() : g.clone());
  const m = new THREE.Matrix4().compose(pos, new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, 0, 'YXZ')), new THREE.Vector3(scale, scale, scale));
  c.applyMatrix4(m);
  if (color !== undefined) {
    const col = new THREE.Color(color);
    const n = c.attributes.position.count;
    const a = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) { a[k * 3] = col.r; a[k * 3 + 1] = col.g; a[k * 3 + 2] = col.b; }
    c.setAttribute('color', new THREE.BufferAttribute(a, 3));
  }
  return c;
}

/** Caja con la base en y = 0. */
export function box(w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y + h / 2, z);
  return g;
}
