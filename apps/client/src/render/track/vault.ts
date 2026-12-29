import * as THREE from 'three';
import { weathered } from '../pbr';
import { mergeGeometries, placed } from './common';
import { foliageMaterial } from './foliage';

/** Corte de una bóveda: centro en el suelo, dirección lateral, semiancho y altura. */
export interface Frame { p: THREE.Vector3; n: THREE.Vector3; half: number; h: number }

const SEG = 18, FOOT = 1.2;
/** Punto del arco a la fracción t (0..1), separado `off` metros hacia fuera. */
function arcPoint(f: Frame, t: number, off: number, out: THREE.Vector3): THREE.Vector3 {
  const a = Math.PI * t;
  const y = t === 0 || t === 1 ? 0 : FOOT + Math.sin(a) * (f.h - FOOT + off);
  return out.copy(f.p).addScaledVector(f.n, Math.cos(a) * (f.half + off)).setY(f.p.y + y);
}

const v = new THREE.Vector3();
/** Bóveda continua a lo largo de los cortes (uv: metros recorridos, fracción del arco). */
export function vault(frames: Frame[], off: number): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  let dist = 0;
  frames.forEach((f, k) => {
    if (k) dist += f.p.distanceTo(frames[k - 1].p);
    for (let j = 0; j <= SEG; j++) { arcPoint(f, j / SEG, off, v); pos.push(v.x, v.y, v.z); uv.push(dist, j / SEG); }
    if (k) for (let j = 0; j < SEG; j++) { const b = k * (SEG + 1) + j, a = b - SEG - 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Costilla: aro de sección rectangular (canto `depth` hacia fuera, ancho `w` a lo largo). */
export function rib(f: Frame, depth: number, w: number, color: THREE.Color | number, off = 0): THREE.BufferGeometry {
  const dir = new THREE.Vector3(-f.n.z, 0, f.n.x);
  const pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= SEG; j++) {
    for (const [o, s] of [[off, -1], [off, 1], [off + depth, 1], [off + depth, -1]]) {
      arcPoint(f, j / SEG, o, v).addScaledVector(dir, (s * w) / 2);
      pos.push(v.x, v.y, v.z);
    }
    if (j) for (let q = 0; q < 4; q++) { const a = (j - 1) * 4 + q, b = (j - 1) * 4 + ((q + 1) % 4); idx.push(a, b, a + 4, b, b + 4, a + 4); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const flat = g.toNonIndexed();
  flat.computeVertexNormals();
  return placed(flat, new THREE.Vector3(), 0, color);
}

const SHADOW_ONLY = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });

/** Reúne piezas por zona en una malla opaca y otra luminosa: pocas llamadas y se descartan por zonas. */
export class Batch {
  private readonly solid = new Map<string, THREE.BufferGeometry[]>();
  private readonly light = new Map<string, THREE.BufferGeometry[]>();
  private readonly green = new Map<string, THREE.BufferGeometry[]>();
  private static push(m: Map<string, THREE.BufferGeometry[]>, k: string, g: THREE.BufferGeometry[]) { const l = m.get(k); if (l) l.push(...g); else m.set(k, [...g]); }
  /** Vegetación de tarjetas (textura de hojas con recorte). */
  leaf(zone: string, ...g: THREE.BufferGeometry[]) { Batch.push(this.green, zone, g); }
  add(zone: string, ...g: THREE.BufferGeometry[]) { Batch.push(this.solid, zone, g); }
  /** Piezas que brillan: su color puede pasar de 1. */
  glow(zone: string, ...g: THREE.BufferGeometry[]) { Batch.push(this.light, zone, g); }
  build(group: THREE.Group, shadow: (zone: string) => boolean) {
    const mat = weathered(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.08, side: THREE.DoubleSide }), 0.45);
    const lit = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    for (const [zone, l] of this.solid) {
      const m = new THREE.Mesh(mergeGeometries(l), mat);
      m.name = zone; m.castShadow = shadow(zone); m.receiveShadow = true; m.userData.sinAO = true;
      group.add(m);
    }
    for (const [zone, l] of this.green) {
      const m = new THREE.Mesh(mergeGeometries(l), foliageMaterial());
      m.name = `${zone} (hojas)`; m.receiveShadow = true; m.userData.sinAO = true;
      group.add(m);
      if (!shadow(zone)) continue;
      // La sombra la da un volumen sencillo por copa: hoja a hoja costaba más que el resto de la escena
      const blobs: THREE.BufferGeometry[] = [], c = new THREE.Vector3(), s = new THREE.Vector3();
      for (const g of l) { g.computeBoundingBox(); g.boundingBox!.getCenter(c); g.boundingBox!.getSize(s); if (s.y > 1) blobs.push(new THREE.IcosahedronGeometry(0.41, 1).scale(s.x, s.y, s.z).translate(c.x, c.y, c.z)); }
      if (!blobs.length) continue;
      const sh = new THREE.Mesh(mergeGeometries(blobs), SHADOW_ONLY);
      sh.name = `${zone} (sombra)`; sh.castShadow = true; sh.userData.sinAO = true;
      group.add(sh);
    }
    for (const [zone, l] of this.light) {
      const m = new THREE.Mesh(mergeGeometries(l), lit);
      m.name = `${zone} (luz)`; m.userData.sinAO = true;
      group.add(m);
    }
  }
}

/** Color luminoso: `k` > 1 hace que brille con el bloom. */
export const lum = (c: number, k = 1.6) => new THREE.Color(c).multiplyScalar(k);

/** Agua opaca con ondas y reflejo del cielo. */
export function waterMaterial(uTime: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0x17808f, roughness: 0.12, metalness: 0.25, vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uAgua = uTime;
    sh.vertexShader = 'varying vec3 vAgua;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vAgua = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = 'uniform float uAgua; varying vec3 vAgua;\n' + sh.fragmentShader
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec2 w = vAgua.xz * 0.6; float t = uAgua, lejos = 1.0 - smoothstep(20.0, 160.0, length(vViewPosition));
        vec2 dn = vec2(cos(w.x * 0.9 + w.y * 0.35 + t * 1.4) + 0.6 * cos(w.x * 2.3 - w.y * 1.7 - t * 2.1), cos(w.y * 1.1 - w.x * 0.4 + t * 1.1) + 0.6 * cos(w.y * 2.6 + w.x * 1.5 + t * 1.8));
        normal = normalize(normal + (viewMatrix * vec4(dn.x * 0.06, 0.0, dn.y * 0.06, 0.0)).xyz * lejos);`)
      // Brillo propio donde el color de vértice pasa de 1 (luz del túnel vista bajo el agua)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(0.1, 0.75, 0.85) * max(vColor.g - 1.0, 0.0);');
  };
  return m;
}
