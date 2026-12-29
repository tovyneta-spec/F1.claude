import * as THREE from 'three';
import type { Vehicle } from '@v10/physics';
import { LIVERIES, type Livery } from '@v10/shared';
import type { Track } from '@v10/track';
import { bake, type Piece } from './car/carBaked';
import { buildDriverGeometry } from './car/carGeometry';
import { liveryMaterials } from './car/carMaterials';
import { CarModel, type CarVisual } from './car/carModel';
import { box } from './track/common';

/** Quién sube: nombre y decoración, del primero al tercero. */
export interface Winner { name: string; livery: number }

const at = (x: number, y: number, z: number, rz = 0, rx = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(1, 1, 1));
const HEIGHTS = [1.05, 0.8, 0.62], SIDE = [0, -1.65, 1.65];

/** Podio en la recta de meta: los tres primeros con su casco, sus coches delante y confeti. */
export class Podium {
  readonly root = new THREE.Group();
  private readonly arms: { pivot: THREE.Object3D; base: number; swing: number; phase: number }[] = [];
  private readonly people: THREE.Group[] = [];
  private readonly confetti: THREE.InstancedMesh;
  private readonly bits: { x: number; y: number; z: number; a: number; w: number }[] = [];
  private readonly own: { dispose(): void }[] = [];
  private readonly eye = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private t = 0;

  /** El podio mira hacia atrás en la recta: el portal de meta y la grada quedan de fondo. */
  constructor(private readonly scene: THREE.Scene, track: Track, car: Vehicle, first: Winner[]) {
    const s = track.length - 13, p = track.pointAt(s), yaw = p.yaw + Math.PI;
    this.root.position.set(p.pos.x, p.pos.y, p.pos.z);
    this.root.rotation.y = yaw;
    this.root.updateMatrixWorld(true);
    // El suelo tiene pendiente: cada cosa se apoya a su cota
    const ground = (x: number, z: number) => track.pointAt(s - z, -x).pos.y - p.pos.y;

    const blocks: Piece[] = [];
    first.forEach((w, k) => {
      const h = HEIGHTS[k], x = SIDE[k], l = LIVERIES[w.livery];
      blocks.push({ geo: box(1.6, h + 0.4, 1.3, x, -0.4, 0), color: 0xe9edf0 }, { geo: box(1.64, 0.05, 1.34, x, h, 0), color: 0x1c5f78 });
      const face = new THREE.Mesh(new THREE.PlaneGeometry(1.56, h - 0.04), this.keep(new THREE.MeshStandardMaterial({ map: this.keep(plate(k + 1, w.name, l, h)), roughness: 0.6 })));
      face.position.set(x, h / 2 + 0.01, 0.656);
      this.root.add(face);
      this.root.add(this.person(l, k, x, h + 0.05));
    });
    const steps = new THREE.Mesh(this.keep(bake(blocks)), this.keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 })));
    steps.castShadow = steps.receiveShadow = true;
    this.root.add(steps);

    // Coches: el del ganador delante, casi de perfil; los otros dos detrás, abiertos a los lados
    const spots: [number, number, number][] = [[0, 4.7, 1.2], [-4.6, -4.2, -0.35], [4.6, -4.2, 0.35]];
    const visual = parked(car);
    first.forEach((w, k) => {
      const [x, z, r] = spots[k], m = new CarModel(car, LIVERIES[w.livery], { screen: false, distances: [0, 14, 80] });
      this.scene.add(m.root);
      const pos = this.root.localToWorld(new THREE.Vector3(x, ground(x, z) + car.cfg.cgHeight + 0.01, z));
      m.update(pos, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw + r), visual);
      m.update(pos, m.root.quaternion.clone(), visual);
      this.cars.push(m);
    });

    // Confeti con los colores del ganador
    const win = LIVERIES[first[0].livery], cols = [win.base, win.second, win.accent, 0xf4f6f7, 0xd5a12b], N = 260;
    this.confetti = new THREE.InstancedMesh(this.keep(new THREE.PlaneGeometry(0.055, 0.085)), this.keep(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), N);
    this.confetti.frustumCulled = false;
    this.confetti.userData.sinAO = true;
    for (let k = 0; k < N; k++) {
      this.bits.push({ x: (Math.random() - 0.5) * 11, y: 1 + Math.random() * 7, z: (Math.random() - 0.4) * 7, a: Math.random() * 6, w: 0.7 + Math.random() });
      this.confetti.setColorAt(k, new THREE.Color(cols[k % cols.length]));
    }
    this.root.add(this.confetti);
    this.scene.add(this.root);
    this.root.updateMatrixWorld(true);
  }
  private readonly cars: CarModel[] = [];
  private keep<T extends { dispose(): void }>(x: T): T { this.own.push(x); return x; }

  /** Piloto de pie con mono, guantes, botas y su casco (los brazos se mueven). */
  private person(l: Livery, place: number, x: number, y: number): THREE.Group {
    const g = new THREE.Group(), dr = buildDriverGeometry(0);
    const cloth = this.keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 })), shiny = this.keep(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08 }));
    const BOOT = 0x17191c, SOLE = 0xd8d8d4;
    const torso: Ring[] = [[0, 0.79, 0, 0.09, 0.075], [0, 0.83, 0, 0.15, 0.106], [0, 0.9, -0.005, 0.17, 0.122], [0, 0.98, 0, 0.158, 0.112], [0, 1.06, 0.004, 0.153, 0.108], [0, 1.17, 0.01, 0.176, 0.122], [0, 1.27, 0.012, 0.195, 0.128], [0, 1.35, 0.004, 0.196, 0.112], [0, 1.405, -0.004, 0.155, 0.088], [0, 1.44, -0.006, 0.085, 0.07]];
    const body: Piece[] = [
      { geo: tube(torso, 48, 0.045, 1), color: l.suit }, { geo: tube([[0, 1.42, 0, 0.072, 0.066], [0, 1.47, 0.002, 0.068, 0.063], [0, 1.53, 0.006, 0.062, 0.06]], 24), color: l.accent }, { geo: tube([[0, 1.5, 0.005, 0.064, 0.062], [0, 1.58, 0.01, 0.06, 0.06]], 20), color: 0x202327 },
      { geo: tube(slice(torso, 0.985, 1.03, 1.03), 40), color: BOOT }, { geo: tube(slice(torso, 1.2, 1.265, 1.035), 48, 0.03, 1), color: l.base }, { geo: tube(slice(torso, 1.265, 1.28, 1.037), 48, 0.03, 1), color: l.second },
      { geo: new THREE.BoxGeometry(0.05, 0.034, 0.012), color: 0xb9bec2, at: at(0, 1.008, 0.118) }, { geo: new THREE.BoxGeometry(0.008, 0.38, 0.008), color: 0xb9bec2, at: at(0, 1.2, 0.126, 0, 0.02) },
    ];
    for (const s of [1, -1]) {
      // Pierna: cadera, muslo, rodilla, gemelo y tobillo; el peso cae algo sobre la izquierda
      const o = s * 0.018 * (place + 1), leg: Ring[] = [[s * 0.082, 0.9, 0, 0.085, 0.108], [s * 0.095, 0.78, 0.004, 0.09, 0.102], [s * 0.105 + o, 0.62, 0.012, 0.076, 0.085], [s * 0.11 + o, 0.5, 0.02, 0.063, 0.071], [s * 0.114 + o, 0.42, 0.01, 0.062, 0.07], [s * 0.12 + o, 0.33, -0.006, 0.064, 0.072], [s * 0.126 + o, 0.2, -0.004, 0.053, 0.058], [s * 0.13 + o, 0.12, 0, 0.056, 0.062]];
      const fx = s * 0.13 + o, foot = new THREE.Matrix4().makeTranslation(fx, 0, 0).multiply(new THREE.Matrix4().makeRotationY(s * 0.22));
      body.push({ geo: tube(leg, 36, 0.085, 2 + s), color: l.suit },
        { geo: tube([[fx, 0.2, -0.004, 0.05, 0.055], [fx, 0.12, -0.002, 0.045, 0.052], [fx, 0.06, 0, 0.044, 0.056], [fx, 0.02, 0, 0.042, 0.054]], 20), color: BOOT },
        { geo: new THREE.CapsuleGeometry(0.045, 0.15, 6, 18).rotateX(Math.PI / 2).scale(1, 0.86, 1).translate(0, 0.052, 0.062), color: BOOT, at: foot }, { geo: new THREE.CapsuleGeometry(0.048, 0.155, 4, 18).rotateX(Math.PI / 2).scale(1, 0.24, 1).translate(0, 0.012, 0.062), color: SOLE, at: foot },
        { geo: new THREE.SphereGeometry(0.075, 22, 16).scale(1, 0.92, 0.98), color: l.suit, at: at(s * 0.188, 1.352, 0) },
        // Franja de color en el costado de la pierna
        { geo: tube(leg.slice(1, 7).map(([a, b, c, d, e]) => [a + s * (d - 0.004), b, c, 0.0085, e * 0.36] as Ring), 10), color: l.base });
      // Ganador: los dos brazos en alto; los otros saludan con uno
      const up = place === 0 || s === (place === 1 ? -1 : 1), pivot = new THREE.Group();
      pivot.position.set(s * 0.205, 1.36, 0);
      const bend = up ? 1 : 0.6, hx = -s * 0.1 * bend, arm: Ring[] = [[0, -0.02, 0, 0.066, 0.068], [0, 0.07, 0, 0.059, 0.062], [-s * 0.005, 0.17, 0.004, 0.051, 0.054], [-s * 0.012, 0.265, 0.008, 0.046, 0.048], [-s * 0.028 * bend, 0.33, 0.016, 0.046, 0.047], [-s * 0.06 * bend, 0.42, 0.032, 0.04, 0.041], [hx * 0.95, 0.51, 0.047, 0.034, 0.034]];
      const glove = l.helmet[1], hand = at(hx, 0.525, 0.05, s * 0.3 * bend, 0.12);
      const pieces: Piece[] = [{ geo: tube(arm, 32, 0.1, 5 + s), color: l.suit }, { geo: tube(slice(arm, 0.1, 0.15, 1.05), 24), color: l.base }, { geo: tube([[hx * 0.9, 0.475, 0.042, 0.04, 0.039], [hx, 0.53, 0.05, 0.036, 0.033]], 18), color: glove }, { geo: new THREE.SphereGeometry(0.041, 18, 14).scale(1, 1.15, 0.6).translate(0, 0.045, 0), color: glove, at: hand }];
      const fist = place === 0 && s === -1;
      for (let f = 0; f < 4; f++) pieces.push({ geo: new THREE.CapsuleGeometry(0.0105, fist ? 0.022 : 0.046, 4, 10).rotateX(fist ? 1.2 : 0.1).rotateZ((f - 1.5) * (fist ? 0 : -0.13)).translate((f - 1.5) * 0.02, fist ? 0.09 : 0.112 - Math.abs(f - 1.4) * 0.006, fist ? 0.018 : 0), color: glove, at: hand });
      pieces.push({ geo: new THREE.CapsuleGeometry(0.012, 0.034, 4, 10).rotateZ(-s * (fist ? 0.2 : 0.8)).translate(s * 0.045, 0.06, 0.012), color: glove, at: hand });
      if (fist) pieces.push(...trophy(-s * 0.1, 0.6, 0.05));
      const mesh = new THREE.Mesh(this.keep(bake(pieces)), cloth);
      mesh.castShadow = mesh.receiveShadow = true;
      pivot.add(mesh);
      g.add(pivot);
      this.arms.push({ pivot, base: s * (up ? -0.42 : -2.85), swing: up ? (place === 0 ? 0.13 : 0.24) : 0.03, phase: place * 1.9 + s });
    }
    const head: Piece[] = [{ geo: dr.helmet, map: liveryMaterials(l).helmet.map, at: at(0, 1.6, 0.012) }, { geo: dr.visor, color: 0x0c1117, at: at(0, 1.6, 0.012) }];
    for (const [pieces, m] of [[body, cloth], [head, shiny]] as const) {
      const mesh = new THREE.Mesh(this.keep(bake(pieces as Piece[])), m);
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
    }
    g.position.set(x, y, 0);
    g.userData.y = y;
    this.people.push(g);
    return g;
  }

  /** Anima y coloca la cámara: un vaivén lento delante del podio, dejando sitio a la tabla a la derecha. */
  update(dt: number, cam: THREE.PerspectiveCamera) {
    this.t += dt;
    for (const a of this.arms) a.pivot.rotation.z = a.base + Math.sin(this.t * 4.6 + a.phase) * a.swing;
    this.people[0].position.y = this.people[0].userData.y + Math.max(0, Math.sin(this.t * 4.6)) * 0.07;
    this.bits.forEach((b, k) => {
      b.y -= dt * b.w * 0.9;
      if (b.y < 0) b.y += 8;
      E.set(this.t * 3 * b.w + b.a, b.a + this.t * b.w, 0);
      M.compose(P.set(b.x + Math.sin(this.t * b.w + b.a) * 0.4, b.y, b.z), Q.setFromEuler(E), ONE);
      this.confetti.setMatrixAt(k, M);
    });
    this.confetti.instanceMatrix.needsUpdate = true;
    const a = Math.sin(this.t * 0.16) * 0.2;
    cam.position.copy(this.root.localToWorld(this.eye.set(Math.sin(a) * 14.5, 3.3 + Math.sin(this.t * 0.11) * 0.25, Math.cos(a) * 14.5)));
    cam.up.set(0, 1, 0);
    cam.near = 0.3; cam.fov = 38;
    cam.lookAt(this.root.localToWorld(this.look.set(0, 1.25, 0)));
    const w = innerWidth, h = innerHeight;
    if (w > 900) cam.setViewOffset(w, h, w * 0.23, 0, w, h); else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }

  dispose(cam: THREE.PerspectiveCamera) {
    cam.clearViewOffset();
    this.scene.remove(this.root);
    for (const c of this.cars) this.scene.remove(c.root);
    this.confetti.dispose();
    for (const x of this.own) x.dispose();
  }
}
const E = new THREE.Euler(), M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), ONE = new THREE.Vector3(1, 1, 1);

/** Sección elíptica del cuerpo: x, y, z del centro y radios a lo ancho y a lo hondo. */
type Ring = [number, number, number, number, number];
const mix = (a: Ring, b: Ring, t: number) => a.map((v, k) => v + (b[k] - v) * t) as Ring;

/** Tramo de un cuerpo entre dos alturas, algo más ancho: bandas y cinturón. */
function slice(r: Ring[], y0: number, y1: number, grow: number): Ring[] {
  const cut = (y: number) => { let k = 0; while (k < r.length - 2 && r[k + 1][1] < y) k++; return mix(r[k], r[k + 1], (y - r[k][1]) / (r[k + 1][1] - r[k][1])); };
  return [y0, (y0 + y1) / 2, y1].map(cut).map(([x, y, z, a, b]) => [x, y, z, a * grow + 0.002, b * grow + 0.002]);
}

/** Superficie suave por secciones. `fold` arruga la tela: pliegues oblicuos, más marcados en los extremos y las articulaciones. */
function tube(rings: Ring[], seg: number, fold = 0, seed = 0): THREE.BufferGeometry {
  const steps = fold ? 9 : 4, rows: Ring[] = [], P = (k: number) => rings[Math.max(0, Math.min(rings.length - 1, k))];
  for (let k = 0; k < rings.length - 1; k++) for (let j = 0; j < steps + (k === rings.length - 2 ? 1 : 0); j++) {
    const t = j / steps, [a, b, c, d] = [P(k - 1), P(k), P(k + 1), P(k + 2)];
    rows.push(b.map((_, n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t * t * t)) as Ring);
  }
  const pos: number[] = [], idx: number[] = [];
  rows.forEach(([x, y, z, rx, rz], i) => {
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2, w = y * 62 + seed * 1.7;
      const f = fold * ((1 - Math.abs(Math.sin(w * 0.5 + Math.cos(a + seed) * 1.6 + Math.sin(a * 2 + y * 9) * 0.7))) ** 2 * (0.55 + 0.45 * Math.sin(y * 17 + a + seed)) + 0.35 * Math.sin(a * 3 + y * 21 + seed));
      pos.push(x + Math.cos(a) * rx * (1 + f), y, z + Math.sin(a) * rz * (1 + f));
      if (i) { const p = (i - 1) * seg, q = i * seg, n = (j + 1) % seg; idx.push(p + j, q + j, p + n, p + n, q + j, q + n); }
    }
  });
  // Tapas
  for (const [r, flip] of [[0, rows[0][1] < rows[rows.length - 1][1]], [rows.length - 1, rows[0][1] > rows[rows.length - 1][1]]] as const) {
    const c = pos.length / 3; pos.push(rows[r][0], rows[r][1], rows[r][2]);
    for (let j = 0; j < seg; j++) { const a = r * seg + j, b = r * seg + ((j + 1) % seg); if (flip) idx.push(c, a, b); else idx.push(c, b, a); }
  }
  if (rows[0][1] > rows[rows.length - 1][1]) for (let k = 0; k < (rows.length - 1) * seg * 6; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function trophy(x: number, y: number, z: number): Piece[] {
  const prof = [[0.05, 0], [0.05, 0.03], [0.014, 0.05], [0.014, 0.12], [0.05, 0.16], [0.085, 0.25], [0.09, 0.33], [0.082, 0.33], [0.04, 0.17]].map(([r, h]) => new THREE.Vector2(r, h));
  return [{ geo: new THREE.LatheGeometry(prof, 24), color: 0xe0ab2c, at: at(x, y, z) }, ...[1, -1].map((s) => ({ geo: new THREE.TorusGeometry(0.045, 0.009, 8, 16), color: 0xe0ab2c, at: at(x + s * 0.095, y + 0.25, z) }))];
}

/** Frente del escalón: puesto y nombre. */
function plate(n: number, name: string, l: Livery, h: number): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round((512 * h) / 1.56);
  const g = c.getContext('2d')!, H = c.height, css = (v: number) => `#${v.toString(16).padStart(6, '0')}`;
  g.fillStyle = '#f4f6f7'; g.fillRect(0, 0, 512, H);
  g.fillStyle = css(l.base); g.fillRect(0, H - 14, 512, 14);
  g.fillStyle = '#172b36'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 58;
  do { g.font = `700 ${size}px 'Barlow Condensed', sans-serif`; size -= 2; } while (g.measureText(name).width > 480 && size > 20);
  g.fillText(name, 256, 40);
  g.font = `800 ${Math.round((H - 90) * 1.05)}px 'Barlow Condensed', sans-serif`;
  g.fillText(String(n), 256, 66 + (H - 80) / 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Coche parado sobre su suspensión. */
export function parked(car: Vehicle): CarVisual {
  const c = car.cfg, load = (f: boolean) => (c.mass * 9.81 * (f ? c.frontWeight : 1 - c.frontWeight)) / 2 / (f ? c.suspension.front.stiffness : c.suspension.rear.stiffness);
  return { wheels: car.wheels.map((w) => ({ compression: load(w.front), contact: true, steerAngle: 0, spin: 0.4, discTemp: 300 })), drsPos: 0, brake: 0 };
}
