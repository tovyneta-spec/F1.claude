import * as THREE from 'three';
import type { Vehicle } from '@v10/physics';

/** Lo que necesita la vista para animarse (coche local o remoto). */
export interface CarVisual {
  wheels: readonly { compression: number; contact: boolean; steerAngle: number; spin: number; discTemp: number }[];
  drsPos: number;
  brake: number;
}
import { wheelTexture } from './textures';

/**
 * Coche PROVISIONAL de la fase 2 (el definitivo, por código y con superficies
 * curvas, llega en la fase 4). Solo sirve para ver la dinámica: proporciones
 * correctas (5,5 × 2 m, batalla 3,6 m, ruedas de 720 mm), ruedas que giran,
 * dirección, suspensión y DRS.
 */
export class ProvisionalCar {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly wheels: { pivot: THREE.Group; spin: THREE.Group; baseY: number }[] = [];
  private readonly drsFlap: THREE.Mesh;
  private readonly brakeLight: THREE.MeshStandardMaterial;
  private readonly discs: THREE.MeshStandardMaterial[] = [];
  /** El casco se oculta en la cámara cockpit (estamos dentro). */
  helmet!: THREE.Mesh;

  /** `car` solo aporta la geometría (configuración y posición de las ruedas). */
  constructor(private car: Vehicle, color = 0x1f6feb) {
    const cfg = car.cfg;
    const paint = new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08 });
    const carbon = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.45, metalness: 0.2 });
    const cg = cfg.cgHeight;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y - cg, z); m.castShadow = true; m.receiveShadow = true; this.body.add(m); return m;
    };
    const a = cfg.wheelbase * (1 - cfg.frontWeight), b = cfg.wheelbase * cfg.frontWeight;
    // Monocasco, morro y caja de cambios (provisional)
    add(new THREE.BoxGeometry(0.75, 0.55, 2.6), paint, 0, 0.42, 0.3);
    add(new THREE.BoxGeometry(0.4, 0.3, 1.5), paint, 0, 0.35, a + 0.2);
    add(new THREE.BoxGeometry(0.5, 0.4, 1.4), paint, 0, 0.4, -b + 0.3);
    // Pontones
    add(new THREE.BoxGeometry(1.5, 0.45, 1.6), paint, 0, 0.36, -0.3);
    // Fondo plano
    add(new THREE.BoxGeometry(1.6, 0.04, 3.4), carbon, 0, 0.09, -0.2);
    // Alerones
    add(new THREE.BoxGeometry(2.0, 0.04, 0.5), carbon, 0, 0.12, a + 0.95);
    add(new THREE.BoxGeometry(0.03, 0.25, 0.6), carbon, 0.99, 0.2, a + 0.95);
    add(new THREE.BoxGeometry(0.03, 0.25, 0.6), carbon, -0.99, 0.2, a + 0.95);
    add(new THREE.BoxGeometry(1.0, 0.06, 0.4), carbon, 0, 0.85, -b - 0.55);
    this.drsFlap = add(new THREE.BoxGeometry(1.0, 0.03, 0.22), paint, 0, 0.95, -b - 0.58);
    add(new THREE.BoxGeometry(0.03, 0.55, 0.7), carbon, 0.5, 0.78, -b - 0.55);
    add(new THREE.BoxGeometry(0.03, 0.55, 0.7), carbon, -0.5, 0.78, -b - 0.55);
    // Halo y casco
    const halo = add(new THREE.TorusGeometry(0.34, 0.025, 8, 24, Math.PI), carbon, 0, 0.82, 0.55);
    halo.rotation.x = -Math.PI / 2;
    this.helmet = add(new THREE.SphereGeometry(0.15, 16, 12), new THREE.MeshPhysicalMaterial({ color: 0xffd400, clearcoat: 1, roughness: 0.3 }), 0, 0.82, 0.25);
    // Luz trasera
    this.brakeLight = new THREE.MeshStandardMaterial({ color: 0x330000, emissive: 0xff1010, emissiveIntensity: 0 });
    add(new THREE.BoxGeometry(0.12, 0.08, 0.03), this.brakeLight, 0, 0.62, -b - 0.42);

    // Ruedas
    const tyreMat = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9 });
    const sideMat = new THREE.MeshStandardMaterial({ map: wheelTexture(), roughness: 0.7 });
    const R = cfg.wheel.radius;
    for (const w of car.wheels) {
      const width = w.front ? cfg.wheel.widthFront : cfg.wheel.widthRear;
      const pivot = new THREE.Group();
      const spin = new THREE.Group();
      const geo = new THREE.CylinderGeometry(R, R, width, 40, 1);
      geo.rotateZ(Math.PI / 2);
      const tyre = new THREE.Mesh(geo, [tyreMat, sideMat, sideMat]);
      tyre.castShadow = true;
      spin.add(tyre);
      const discMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, emissive: 0xff3a00, emissiveIntensity: 0, roughness: 0.6 });
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.035, 24).rotateZ(Math.PI / 2), discMat);
      disc.position.x = w.left ? -0.08 : 0.08;
      pivot.add(disc);
      this.discs.push(discMat);
      pivot.add(spin);
      const baseY = R - cg;
      pivot.position.set(w.hardpoint.x * (w.front ? 1 : 1), baseY, w.hardpoint.z);
      this.body.add(pivot);
      this.wheels.push({ pivot, spin, baseY });
    }
    this.root.add(this.body);
  }

  /** Copia el estado interpolado y anima ruedas, suspensión, DRS y luces. */
  update(pos: THREE.Vector3, quat: THREE.Quaternion, vis: CarVisual) {
    this.root.position.copy(pos);
    this.root.quaternion.copy(quat);
    const car = this.car;
    const s = car.cfg.suspension;
    vis.wheels.forEach((w, k) => {
      const geo = car.wheels[k];
      const v = this.wheels[k];
      // Posición vertical de la rueda: tope libre menos compresión
      const extra = w.contact ? w.compression : 0;
      const staticX = (geo.front ? car.cfg.mass * 9.81 * car.cfg.frontWeight : car.cfg.mass * 9.81 * (1 - car.cfg.frontWeight)) / 2 / (geo.front ? s.front.stiffness : s.rear.stiffness);
      v.pivot.position.y = v.baseY + (extra - staticX);
      v.pivot.rotation.y = w.steerAngle;
      v.spin.rotation.x = w.spin;
      this.discs[k].emissiveIntensity = Math.max(0, Math.min(3, (w.discTemp - 450) / 250));
    });
    this.drsFlap.rotation.x = -vis.drsPos * 0.6;
    this.brakeLight.emissiveIntensity = vis.brake > 0.05 ? 4 : 0.6;
  }
}
