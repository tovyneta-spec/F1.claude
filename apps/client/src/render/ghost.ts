import * as THREE from 'three';
import type { Vehicle } from '@v10/physics';
import { LIVERIES } from '@v10/shared';
import { CarModel, type CarVisual } from './car/carModel';

/** Muestras por segundo del recorrido grabado, y valores por muestra (posición y giro). */
const HZ = 20, N = 7;

/** Fantasma de la mejor vuelta: graba la vuelta en curso y dibuja la mejor, translúcida. */
export class Ghost {
  private rec: number[] = [];
  private best: number[] | null = null;
  private readonly view: CarModel;
  private readonly wheels = [0, 1, 2, 3].map(() => ({ compression: 0.02, contact: true, steerAngle: 0, spin: 0, discTemp: 300 }));
  private readonly visual: CarVisual = { wheels: this.wheels, drsPos: 0, brake: 0 };
  private readonly p = new THREE.Vector3();
  private readonly p1 = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly q1 = new THREE.Quaternion();
  private readonly mat = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.2, depthWrite: false });

  constructor(scene: THREE.Scene, car: Vehicle) {
    this.view = new CarModel(car, LIVERIES[0], { screen: false, distances: [0, 0.01, 0.02] });
    // Primero un paso normal (asigna el compuesto) y luego todo translúcido
    this.view.update(this.p, this.q, this.visual);
    this.view.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.userData.proxy) { m.material = this.mat; m.castShadow = m.receiveShadow = false; m.userData.sinAO = true; } });
    this.view.forceLevel(2);
    this.view.root.visible = false;
    scene.add(this.view.root);
  }

  restart() { this.rec = []; }
  /** `t`: segundos desde el paso por meta. */
  record(t: number, car: Vehicle) {
    if (this.rec.length / N > t * HZ) return;
    this.rec.push(car.pos.x, car.pos.y, car.pos.z, car.quat.x, car.quat.y, car.quat.z, car.quat.w);
  }
  /** La vuelta recién cerrada pasa a ser la mejor. */
  keep() { this.best = this.rec; }
  get saved(): number[] | null { return this.best?.map((v) => Math.round(v * 1000) / 1000) ?? null; }
  load(b: unknown) { if (Array.isArray(b) && b.length >= N * 2 && b.length % N === 0 && b.every(Number.isFinite)) this.best = b; }

  update(t: number, show: boolean, own: THREE.Vector3) {
    const b = this.best, f = t * HZ, i = Math.floor(f) * N;
    const on = show && !!b && t > 0 && i + 2 * N <= b.length;
    this.view.root.visible = on;
    if (!on) return;
    this.p.fromArray(b, i).lerp(this.p1.fromArray(b, i + N), f % 1);
    this.q.fromArray(b, i + 3).slerp(this.q1.fromArray(b, i + N + 3), f % 1);
    // Encima del jugador se desvanece para no tapar la vista
    this.mat.opacity = 0.34 * Math.min(1, Math.max(0, (this.p.distanceTo(own) - 2.5) / 6));
    this.view.update(this.p, this.q, this.visual);
  }
}
