import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Livery } from '@v10/shared';
import type { CarGeometry, DriverGeometry, MatKey, WheelGeometry } from './carGeometry';
import { liveryMaterials } from './carMaterials';

/**
 * Coches fundidos: cada pieza lleva su color en los vértices y todas van en una
 * sola malla. Con 10 coches, lo caro no son los triángulos sino las llamadas de
 * dibujo, y cada una se repite por cada cascada de sombras.
 */
export interface Piece { geo: THREE.BufferGeometry; color?: THREE.ColorRepresentation; map?: THREE.Texture | null; at?: THREE.Matrix4 }

const pixels = new WeakMap<THREE.Texture, ImageData>();
function pixelsOf(t: THREE.Texture): ImageData {
  let d = pixels.get(t);
  if (!d) { const c = t.image as HTMLCanvasElement; d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height); pixels.set(t, d); }
  return d;
}

/** Une piezas en una malla con color por vértice (o solo posiciones y normales, para sombras). */
export function bake(pieces: Piece[], colors = true): THREE.BufferGeometry {
  const parts = pieces.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    if (p.at) g.applyMatrix4(p.at);
    const flip = !!p.at && p.at.determinant() < 0; // reflejo: se invierte el orden para que mire hacia fuera
    return { g, flip, n: g.getAttribute('position').count, p };
  });
  const total = parts.reduce((a, x) => a + x.n, 0);
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(colors ? total * 3 : 0);
  const c = new THREE.Color();
  let o = 0;
  for (const { g, flip, n, p } of parts) {
    const P = g.getAttribute('position'), N = g.getAttribute('normal'), U = g.getAttribute('uv'), img = p.map && colors ? pixelsOf(p.map) : null;
    c.set(p.color ?? 0xffffff);
    for (let k = 0; k < n; k++, o++) {
      const s = flip && k % 3 ? k + (k % 3 === 1 ? 1 : -1) : k;
      pos[o * 3] = P.getX(s); pos[o * 3 + 1] = P.getY(s); pos[o * 3 + 2] = P.getZ(s);
      nor[o * 3] = N.getX(s); nor[o * 3 + 1] = N.getY(s); nor[o * 3 + 2] = N.getZ(s);
      if (!colors) continue;
      if (img) {
        const x = Math.min(img.width - 1, Math.max(0, Math.floor(U.getX(s) * img.width))), y = Math.min(img.height - 1, Math.max(0, Math.floor((1 - U.getY(s)) * img.height)));
        const i = (y * img.width + x) * 4;
        c.setRGB(img.data[i] / 255, img.data[i + 1] / 255, img.data[i + 2] / 255, THREE.SRGBColorSpace);
      }
      col[o * 3] = c.r; col[o * 3 + 1] = c.g; col[o * 3 + 2] = c.b;
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (colors) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return mergeVertices(out, 1e-4);
}

const COLOR: Record<Exclude<MatKey, 'paint' | 'accent'>, number> = { carbon: 0x17181b, black: 0x0a0a0b, metal: 0x2a2b2f, glass: 0xd8dde4, light: 0x5a0808 };
const BAND = { soft: 0xe3262f, medium: 0xf2c230, hard: 0xeeeeee };

/** Matriz del brazo de suspensión unitario entre dos puntos (z a lo largo, x lo más horizontal posible). */
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
export function armMatrix(a: THREE.Vector3, b: THREE.Vector3, out: THREE.Matrix4): THREE.Matrix4 {
  Z.subVectors(b, a);
  const len = Z.length();
  Z.divideScalar(len);
  X.crossVectors(UP, Z);
  if (X.lengthSq() < 1e-6) X.set(1, 0, 0);
  X.normalize();
  Y.crossVectors(Z, X);
  return out.makeBasis(X, Y, Z.multiplyScalar(len)).setPosition(a);
}

export interface Geo { car: CarGeometry; wf: WheelGeometry; wr: WheelGeometry; driver: DriverGeometry }
export interface Corner { x: number; z: number; front: boolean; left: boolean }

const move = (v: THREE.Vector3) => new THREE.Matrix4().makeTranslation(v.x, v.y, v.z);
function wheelPieces(w: WheelGeometry, cap: number, compound: keyof typeof BAND, at: THREE.Matrix4): Piece[] {
  return [
    { geo: w.tyre, color: 0x161616, at }, { geo: w.band, color: BAND[compound], at }, { geo: w.rim, color: COLOR.metal, at }, { geo: w.cap, color: cap, at },
    { geo: w.disc, color: 0x2a2a2a, at }, { geo: w.caliper, color: 0x3a3b40, at }, { geo: w.drum, color: 0x111112, at },
  ];
}
const mirror = (left: boolean) => new THREE.Matrix4().makeScale(left ? 1 : -1, 1, 1);

/** Todo lo fijo menos la pintura (y, si `all`, también pintura, flap y ruedas), en coordenadas de suelo. */
function bodyPieces(g: Geo, l: Livery, corners: Corner[], radius: number, all: boolean): Piece[] {
  const lm = liveryMaterials(l), dr = g.driver, out: Piece[] = [];
  for (const [k, geo] of Object.entries(g.car.merged) as [MatKey, THREE.BufferGeometry][]) {
    if (k === 'paint') { if (all) out.push({ geo, map: lm.paint.map }); } else out.push({ geo, color: k === 'accent' ? l.second : COLOR[k] });
  }
  const head = move(dr.helmetPos), wheel = move(dr.wheelPos).multiply(new THREE.Matrix4().makeRotationX(-dr.wheelTilt));
  out.push({ geo: dr.helmet, map: lm.helmet.map, at: head }, { geo: dr.visor, color: 0x0d1118, at: head }, { geo: dr.suit, color: l.suit }, { geo: dr.wheel, color: COLOR.carbon, at: wheel }, { geo: dr.gloves, color: l.helmet[1], at: wheel });
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (const arm of g.car.arms) for (const side of [1, -1]) {
    const c = corners[(arm.front ? 0 : 2) + (side > 0 ? 0 : 1)];
    a.set(arm.inner.x * side, arm.inner.y, arm.inner.z);
    b.set(arm.outer.x * side + c.x, arm.outer.y + radius, arm.outer.z + c.z);
    out.push({ geo: g.car.arm, color: COLOR.carbon, at: armMatrix(a, b, new THREE.Matrix4()) });
  }
  if (all) {
    out.push({ geo: g.car.drsFlap, color: COLOR.carbon, at: move(g.car.drsPivot) }, { geo: g.car.light, color: COLOR.light });
    for (const c of corners) out.push(...wheelPieces(c.front ? g.wf : g.wr, l.second, 'medium', new THREE.Matrix4().makeTranslation(c.x, radius, c.z).multiply(mirror(c.left))));
  }
  return out;
}

const cache = new Map<string, THREE.BufferGeometry>();
function cached(key: string, make: () => THREE.BufferGeometry) {
  let g = cache.get(key);
  if (!g) cache.set(key, g = make());
  return g;
}

export const bakedBody = (g: Geo, l: Livery, corners: Corner[], radius: number, lod: number, all: boolean) => cached(`cuerpo|${lod}|${l.team}`, () => bake(bodyPieces(g, l, corners, radius, all)));
export const bakedWheel = (w: WheelGeometry, l: Livery, c: Corner, compound: keyof typeof BAND, lod: number) => cached(`rueda|${lod}|${l.second}|${c.front}|${c.left}|${compound}`, () => bake(wheelPieces(w, l.second, compound, mirror(c.left))));
/** Pinza y conducto de freno del coche cercano, en una sola pieza. */
export const bakedBrake = (w: WheelGeometry, front: boolean) => cached(`freno|${front}`, () => bake([{ geo: w.caliper, color: 0x3a3b40 }, { geo: w.drum, color: 0x111112 }]));
/** Silueta de la carrocería cercana: solo hace sombra (y oclusión), en una llamada en vez de quince. */
export const shadowBody = (g: Geo) => cached('sombra', () => {
  const dr = g.driver, head = move(dr.helmetPos);
  return bake([...Object.values(g.car.merged).map((geo) => ({ geo: geo! })), { geo: g.car.drsFlap, at: move(g.car.drsPivot) }, { geo: dr.helmet, at: head }, { geo: dr.suit }], false);
});

let mats: { body: THREE.MeshStandardMaterial; wheel: THREE.MeshStandardMaterial; brake: THREE.MeshStandardMaterial; shadow: THREE.MeshBasicMaterial } | null = null;
export const bakedMaterials = () => (mats ??= {
  body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.2 }),
  wheel: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0.15 }),
  brake: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.4 }),
  shadow: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
});
