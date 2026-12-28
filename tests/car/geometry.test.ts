import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { carConfig } from '../../config/car.config';
import { buildCarGeometry, buildWheelGeometry, buildDriverGeometry, type CarDims, type Part } from '../../apps/client/src/render/car/carGeometry';

const c = carConfig;
const dims: CarDims = { wheelbase: c.wheelbase, frontWeight: c.frontWeight, trackFront: c.trackFront, trackRear: c.trackRear, wheelRadius: c.wheel.radius, widthFront: c.wheel.widthFront, widthRear: c.wheel.widthRear };
const a = c.wheelbase * (1 - c.frontWeight), b = c.wheelbase * c.frontWeight;
const wheels = [
  { x: c.trackFront / 2, z: a, w: c.wheel.widthFront }, { x: -c.trackFront / 2, z: a, w: c.wheel.widthFront },
  { x: c.trackRear / 2, z: -b, w: c.wheel.widthRear }, { x: -c.trackRear / 2, z: -b, w: c.wheel.widthRear },
];

function positions(g: THREE.BufferGeometry): THREE.Vector3[] {
  const p = g.getAttribute('position'), out: THREE.Vector3[] = [];
  for (let i = 0; i < p.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(p, i));
  return out;
}
function triangles(g: THREE.BufferGeometry): [THREE.Vector3, THREE.Vector3, THREE.Vector3][] {
  const v = positions(g), idx = g.index ? Array.from(g.index.array) : v.map((_, i) => i), out: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [];
  for (let i = 0; i < idx.length; i += 3) out.push([v[idx[i]], v[idx[i + 1]], v[idx[i + 2]]]);
  return out;
}
/** Aristas abiertas (compartidas por un número de triángulos distinto de 2), por posición. */
function openEdges(g: THREE.BufferGeometry): number {
  const key = (p: THREE.Vector3) => `${Math.round(p.x * 1e6)},${Math.round(p.y * 1e6)},${Math.round(p.z * 1e6)}`;
  const count = new Map<string, number>();
  for (const t of triangles(g)) {
    const k = t.map(key);
    if (k[0] === k[1] || k[1] === k[2] || k[0] === k[2]) continue; // degenerado (punta de un abanico)
    for (let e = 0; e < 3; e++) { const [p, q] = [k[e], k[(e + 1) % 3]].sort(); const ek = `${p}|${q}`; count.set(ek, (count.get(ek) ?? 0) + 1); }
  }
  let open = 0;
  for (const n of count.values()) if (n !== 2) open++;
  return open;
}
/** Volumen con signo: positivo si las caras miran hacia fuera. */
function signedVolume(g: THREE.BufferGeometry): number {
  let v = 0;
  for (const [p, q, r] of triangles(g)) v += p.dot(new THREE.Vector3().crossVectors(q, r)) / 6;
  return v;
}

describe('coche generado por código', () => {
  const lods = [0, 1, 2].map((l) => ({ car: buildCarGeometry(dims, l), wf: buildWheelGeometry(c.wheel.radius, c.wheel.widthFront, l), wr: buildWheelGeometry(c.wheel.radius, c.wheel.widthRear, l), dr: buildDriverGeometry(l) }));
  const total = lods.map((g) => g.car.triangles + 2 * (g.wf.triangles + g.wr.triangles) + g.dr.triangles);

  test('presupuesto de triángulos: LOD0 ≈ 120 k, LOD1 ≈ 35 k, LOD2 ≈ 8 k (±30 %)', () => {
    console.log('triángulos por nivel:', total.map((t) => Math.round(t)));
    expect(total[0]).toBeGreaterThan(120e3 * 0.7); expect(total[0]).toBeLessThan(120e3 * 1.3);
    expect(total[1]).toBeGreaterThan(35e3 * 0.7); expect(total[1]).toBeLessThan(35e3 * 1.3);
    expect(total[2]).toBeGreaterThan(8e3 * 0.7); expect(total[2]).toBeLessThan(8e3 * 1.3);
  });

  test('medidas: 5,5 m de largo, 2 m de ancho, 0,95 m de alto', () => {
    const box = new THREE.Box3();
    for (const g of Object.values(lods[0].car.merged)) { g!.computeBoundingBox(); box.union(g!.boundingBox!); }
    for (const w of wheels) box.union(new THREE.Box3(new THREE.Vector3(w.x - w.w / 2, 0, w.z - c.wheel.radius), new THREE.Vector3(w.x + w.w / 2, 2 * c.wheel.radius, w.z + c.wheel.radius)));
    const size = box.getSize(new THREE.Vector3());
    console.log('caja del coche (m):', size.z.toFixed(3), '×', size.x.toFixed(3), '×', size.y.toFixed(3));
    expect(Math.abs(size.z - 5.5)).toBeLessThan(0.05);
    expect(size.x).toBeLessThanOrEqual(2.0 + 0.005);
    expect(size.x).toBeGreaterThan(1.95);
    expect(Math.abs(size.y - 0.95)).toBeLessThan(0.03);
    expect(box.min.y).toBeGreaterThanOrEqual(0); // nada por debajo del suelo
  });

  test('las piezas cerradas no tienen huecos y sus caras miran hacia fuera', () => {
    for (const l of [0, 2]) {
      const closed: Part[] = lods[l].car.parts.filter((p) => p.closed);
      expect(closed.length).toBeGreaterThanOrEqual(l === 0 ? 18 : 12);
      for (const p of closed) {
        expect.soft(openEdges(p.geo), `${p.name} (LOD${l}): aristas abiertas`).toBe(0);
        expect.soft(signedVolume(p.geo), `${p.name} (LOD${l}): volumen`).toBeGreaterThan(0);
      }
    }
  });

  test('la carrocería y los alerones no se meten en las ruedas (ni con la dirección a tope)', () => {
    const lock = c.steering.maxAngle;
    for (const p of lods[0].car.parts) {
      for (const v of positions(p.geo)) {
        for (const [k, w] of wheels.entries()) {
          const steer = k < 2 ? [-lock, 0, lock] : [0];
          for (const s of steer) {
            // Punto en los ejes de la rueda girada
            const dx = v.x - w.x, dz = v.z - w.z;
            const lx = dx * Math.cos(s) - dz * Math.sin(s), lz = dx * Math.sin(s) + dz * Math.cos(s);
            const rr = Math.hypot(v.y - c.wheel.radius, lz);
            const inside = Math.abs(lx) < w.w / 2 + 0.005 && rr < c.wheel.radius + 0.005;
            if (inside) throw new Error(`${p.name} entra en la rueda ${k} (${v.x.toFixed(2)}, ${v.y.toFixed(2)}, ${v.z.toFixed(2)})`);
          }
        }
      }
    }
  });
});
