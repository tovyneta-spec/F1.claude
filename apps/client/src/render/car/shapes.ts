import * as THREE from 'three';

/**
 * Tubo a lo largo de una curva, con sección elíptica variable (halo, soportes).
 * `radius(f)` devuelve [semieje horizontal, semieje vertical] para f ∈ [0, 1].
 */
export function sweep(curve: THREE.Curve<THREE.Vector3>, radius: (f: number) => [number, number], ns: number, nr: number, caps = true): THREE.BufferGeometry {
  const frames = curve.computeFrenetFrames(ns, false);
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(), nrm = new THREE.Vector3();
  for (let i = 0; i <= ns; i++) {
    const f = i / ns;
    curve.getPointAt(f, p);
    const t = frames.tangents[i];
    // Marco estable: un eje lo más horizontal posible y el otro lo más vertical posible
    side.crossVectors(up, t);
    if (side.lengthSq() < 1e-6) side.copy(frames.normals[i]);
    side.normalize();
    nrm.crossVectors(t, side).normalize();
    const [ra, rb] = radius(f);
    for (let j = 0; j <= nr; j++) {
      const a = (j / nr) * Math.PI * 2;
      const c = Math.cos(a) * ra, s = Math.sin(a) * rb;
      pos.push(p.x + side.x * c + nrm.x * s, p.y + side.y * c + nrm.y * s, p.z + side.z * c + nrm.z * s);
      uv.push(f, j / nr);
    }
  }
  const row = nr + 1;
  for (let i = 0; i < ns; i++) for (let j = 0; j < nr; j++) {
    const a = i * row + j, b = a + 1, c = a + row, d = c + 1;
    idx.push(a, b, c, b, d, c); // caras hacia fuera
  }
  if (caps) {
    for (const [i, flip] of [[0, true], [ns, false]] as const) {
      const center = pos.length / 3;
      curve.getPointAt(i / ns, p);
      pos.push(p.x, p.y, p.z); uv.push(0, 0);
      for (let j = 0; j < nr; j++) { const a = i * row + j; if (flip) idx.push(center, a, a + 1); else idx.push(center, a + 1, a); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Placa con contorno 2D (en metros), extruida con espesor y bisel suave.
 * plane 'zy': contorno (z, y), espesor en x centrado en `offset`.
 * plane 'xz': contorno (x, z), espesor en y.
 */
export function plate(outline: [number, number][], thickness: number, plane: 'zy' | 'xz' | 'xy', offset: number, bevel = 0.003, curveSegs = 2): THREE.BufferGeometry {
  const shape = new THREE.Shape(outline.map(([a, b]) => new THREE.Vector2(a, b)));
  const depth = Math.max(0.0005, thickness - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: curveSegs, curveSegments: 6 });
  g.translate(0, 0, -depth / 2);
  if (plane === 'xy') {
    g.translate(0, 0, offset);
  } else if (plane === 'zy') {
    // Forma en (z, y), extrusión en x
    g.applyMatrix4(new THREE.Matrix4().set(0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1)); // giro (det = +1)
    g.translate(offset, 0, 0);
  } else {
    // Forma en (x, z), extrusión en y
    g.applyMatrix4(new THREE.Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1)); // giro (det = +1)
    g.translate(0, offset, 0);
  }
  g.computeVertexNormals();
  return g;
}

/** Contorno de un rectángulo con esquinas redondeadas (para placas). */
export function roundedRect(a0: number, b0: number, a1: number, b1: number, r: number, seg = 4): [number, number][] {
  const pts: [number, number][] = [];
  const corner = (ca: number, cb: number, start: number) => {
    for (let i = 0; i <= seg; i++) { const t = start + (i / seg) * (Math.PI / 2); pts.push([ca + Math.cos(t) * r, cb + Math.sin(t) * r]); }
  };
  corner(a1 - r, b0 + r, -Math.PI / 2);
  corner(a1 - r, b1 - r, 0);
  corner(a0 + r, b1 - r, Math.PI / 2);
  corner(a0 + r, b0 + r, Math.PI);
  return pts;
}

/** Brazo de suspensión unitario: sección de ala (elipse aplanada) de z = 0 a z = 1. */
export function unitArm(width: number, thick: number, nr: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, 1, nr, 1, false);
  g.translate(0, 0.5, 0);
  g.rotateX(Math.PI / 2);
  g.scale(width / 2, thick / 2, 1);
  g.computeVertexNormals();
  return g;
}
