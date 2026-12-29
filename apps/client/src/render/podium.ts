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
const HEIGHTS = [0.95, 0.65, 0.42], SIDE = [0, -1.65, 1.65];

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

  /** Piloto de pie con mono, guantes y su casco (los brazos se mueven). */
  private person(l: Livery, place: number, x: number, y: number): THREE.Group {
    const g = new THREE.Group(), dr = buildDriverGeometry(1);
    const mat = this.keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
    const limb = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 5, 14);
    const torso = limb(0.16, 0.34).scale(1.22, 1, 0.8), belt = new THREE.CylinderGeometry(0.172, 0.172, 0.055, 24).scale(1.18, 1, 0.8), chest = new THREE.CylinderGeometry(0.166, 0.166, 0.09, 24).scale(1.22, 1, 0.8);
    const body: Piece[] = [
      { geo: torso, color: l.suit, at: at(0, 1.13, 0) }, { geo: belt, color: l.accent, at: at(0, 0.95, 0) }, { geo: chest, color: l.base, at: at(0, 1.24, 0) },
      { geo: new THREE.CylinderGeometry(0.06, 0.07, 0.14, 14), color: 0x15171a, at: at(0, 1.49, 0) },
      { geo: dr.helmet, map: liveryMaterials(l).helmet.map, at: at(0, 1.64, 0) }, { geo: dr.visor, color: 0x11161d, at: at(0, 1.64, 0) },
    ];
    for (const s of [1, -1]) {
      body.push({ geo: limb(0.082, 0.66), color: l.suit, at: at(s * 0.105, 0.5, 0, s * 0.03) }, { geo: limb(0.066, 0.11).rotateX(Math.PI / 2), color: 0x15171a, at: at(s * 0.12, 0.066, 0.05) }, { geo: new THREE.SphereGeometry(0.085, 16, 12), color: l.suit, at: at(s * 0.2, 1.37, 0) });
      // Ganador: los dos brazos en alto; los otros saludan con uno
      const up = place === 0 || s === (place === 1 ? -1 : 1), pivot = new THREE.Group();
      pivot.position.set(s * 0.215, 1.37, 0);
      const pieces: Piece[] = [{ geo: limb(0.056, 0.24), color: l.suit, at: at(0, 0.15, 0) }, { geo: limb(0.05, 0.24), color: l.suit, at: at(-s * (up ? 0.045 : 0.03), 0.4, 0.03, s * (up ? 0.3 : 0.2)) }, { geo: new THREE.SphereGeometry(0.062, 14, 10), color: l.helmet[1], at: at(-s * (up ? 0.1 : 0.06), 0.58, 0.05) }];
      if (place === 0 && s === -1) pieces.push(...trophy(-s * 0.1, 0.6, 0.05));
      const arm = new THREE.Mesh(this.keep(bake(pieces)), mat);
      arm.castShadow = arm.receiveShadow = true;
      pivot.add(arm);
      g.add(pivot);
      this.arms.push({ pivot, base: s * (up ? -0.42 : -2.85), swing: up ? (place === 0 ? 0.13 : 0.24) : 0.03, phase: place * 1.9 + s });
    }
    const m = new THREE.Mesh(this.keep(bake(body)), mat);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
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
