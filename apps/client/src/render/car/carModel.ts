import * as THREE from 'three';
import type { Vehicle } from '@v10/physics';
import type { Livery } from '@v10/shared';
import { buildCarGeometry, buildDriverGeometry, buildWheelGeometry, type CarDims, type CarGeometry, type DriverGeometry, type WheelGeometry, type MatKey } from './carGeometry';
import { liveryMaterials, sharedMaterials } from './carMaterials';
import { armMatrix, bakedBody, bakedBrake, bakedMaterials, bakedWheel, shadowBody, type Corner } from './carBaked';
import type { Quality } from '../environment';

export type CompoundName = 'soft' | 'medium' | 'hard';

/** Lo que necesita la vista para animarse (coche local o remoto). */
export interface CarVisual {
  wheels: readonly { compression: number; contact: boolean; steerAngle: number; spin: number; discTemp: number }[];
  drsPos: number;
  brake: number;
  rpm?: number;
  gear?: number;
  /** Diferencia con la mejor vuelta (s), si hay. */
  delta?: number | null;
  compound?: CompoundName;
  /** Segundos desde la última recolocación (la luz trasera parpadea los 3 primeros). */
  resetAge?: number;
}

// Geometría compartida por todos los coches, una vez por nivel de detalle
const geoCache = new Map<number, { car: CarGeometry; wf: WheelGeometry; wr: WheelGeometry; driver: DriverGeometry }>();
function geometryFor(d: CarDims, lod: number) {
  let g = geoCache.get(lod);
  if (!g) {
    g = { car: buildCarGeometry(d, lod), wf: buildWheelGeometry(d.wheelRadius, d.widthFront, lod), wr: buildWheelGeometry(d.wheelRadius, d.widthRear, lod), driver: buildDriverGeometry(lod) };
    geoCache.set(lod, g);
  }
  return g;
}

export function dimsOf(car: Vehicle): CarDims {
  const c = car.cfg;
  return { wheelbase: c.wheelbase, frontWeight: c.frontWeight, trackFront: c.trackFront, trackRear: c.trackRear, wheelRadius: c.wheel.radius, widthFront: c.wheel.widthFront, widthRear: c.wheel.widthRear };
}

/** Triángulos de cada nivel de detalle (para el informe). */
export function lodTriangles(d: CarDims): number[] {
  return [0, 1, 2].map((l) => { const g = geometryFor(d, l); return Math.round(g.car.triangles + 2 * (g.wf.triangles + g.wr.triangles) + g.driver.triangles); });
}

interface WheelView { pivot: THREE.Group; spin: THREE.Group; baseY: number; disc: THREE.MeshStandardMaterial; band: THREE.Mesh }

/** Distancia (m) a la que entra cada nivel en los rivales (PLAN §5). */
export const RIVAL_LOD: Record<Quality, [number, number, number]> = { alta: [0, 12, 80], media: [0, 6, 45], baja: [0, 0.01, 16] };
/** Coche propio: en calidad baja, el modelo completo solo en las cámaras montadas en el coche. */
export const OWN_LOD: Record<Quality, [number, number, number]> = { alta: [0, 25, 80], media: [0, 25, 80], baja: [0, 4, 80] };

/** Nivel medio (pintura, resto, flap, luz y ruedas) o lejano (una sola malla). */
class BakedLevel {
  readonly group = new THREE.Group();
  readonly wheels: { mesh: THREE.Mesh; baseY: number }[] = [];
  readonly flap: THREE.Mesh | null = null;

  constructor(readonly car: Vehicle, readonly geo: ReturnType<typeof geometryFor>, readonly livery: Livery, lightMat: THREE.Material, readonly lod: number) {
    const bm = bakedMaterials(), R = car.cfg.wheel.radius, cg = car.cfg.cgHeight, all = lod === 2;
    const body = new THREE.Group();
    body.position.y = -cg;
    this.group.add(body);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = body, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; parent.add(o); return o; };
    mesh(bakedBody(geo, livery, car.wheels.map(corner), R, lod, all), bm.body);
    if (all) return;
    mesh(geo.car.merged.paint!, liveryMaterials(livery).paint);
    this.flap = mesh(geo.car.drsFlap, sharedMaterials().carbon);
    this.flap.position.copy(geo.car.drsPivot);
    mesh(geo.car.light, lightMat, body, false);
    for (const w of car.wheels) {
      const m = mesh(this.wheelGeo(w, 'medium'), bm.wheel, this.group);
      m.position.set(w.hardpoint.x, R - cg, w.hardpoint.z);
      m.rotation.order = 'YXZ';
      this.wheels.push({ mesh: m, baseY: R - cg });
    }
  }
  private wheelGeo(w: Vehicle['wheels'][number], c: CompoundName) { return bakedWheel(w.front ? this.geo.wf : this.geo.wr, this.livery, corner(w), c, this.lod); }
  setCompound(c: CompoundName) { this.wheels.forEach((w, k) => { w.mesh.geometry = this.wheelGeo(this.car.wheels[k], c); }); }
}
const corner = (w: Vehicle['wheels'][number]): Corner => ({ x: w.hardpoint.x, z: w.hardpoint.z, front: w.front, left: w.left });

/** Nivel cercano completo, con sus partes móviles. */
class Level {
  readonly group = new THREE.Group();
  readonly wheels: WheelView[] = [];
  readonly flap: THREE.Mesh;
  readonly steering: THREE.Group;
  readonly helmet: THREE.Group;
  readonly arms: THREE.InstancedMesh;
  readonly light: THREE.Mesh;

  constructor(readonly car: Vehicle, readonly geo: ReturnType<typeof geometryFor>, livery: Livery, lightMat: THREE.MeshStandardMaterial, display: THREE.Material | null, readonly lod: number) {
    const cg = car.cfg.cgHeight;
    const sh = sharedMaterials(), lm = liveryMaterials(livery);
    const mats: Record<MatKey, THREE.Material> = { paint: lm.paint, accent: lm.accent, carbon: sh.carbon, black: sh.black, metal: sh.metal, glass: sh.glass, light: lightMat };
    const body = new THREE.Group();
    body.position.y = -cg; // el origen del coche es el centro de masas
    this.group.add(body);
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = body) => {
      const o = new THREE.Mesh(g, m); o.receiveShadow = true; o.userData.sinAO = true; parent.add(o); return o;
    };
    // Sombra y oclusión de la carrocería: una silueta invisible en lugar de cada pieza
    const bm = bakedMaterials();
    const shade = new THREE.Mesh(shadowBody(geometryFor(dimsOf(car), 1)), bm.shadow);
    shade.castShadow = true; shade.userData.proxy = true;
    body.add(shade);
    for (const [k, g] of Object.entries(geo.car.merged)) mesh(g, mats[k as MatKey]);
    // DRS
    this.flap = mesh(geo.car.drsFlap, sh.carbon);
    this.flap.position.copy(geo.car.drsPivot);
    this.light = mesh(geo.car.light, lightMat);
    // Suspensión: un brazo instanciado por barra (se recolocan en cada fotograma)
    this.arms = new THREE.InstancedMesh(geo.car.arm, sh.carbon, geo.car.arms.length * 2);
    this.arms.frustumCulled = false;
    this.arms.userData.sinAO = true;
    body.add(this.arms);

    // Piloto y volante
    const dr = geo.driver;
    this.helmet = new THREE.Group();
    this.helmet.position.copy(dr.helmetPos);
    mesh(dr.helmet, lm.helmet, this.helmet);
    mesh(dr.visor, sh.visor, this.helmet);
    body.add(this.helmet);
    mesh(dr.suit, lm.suit);
    const tilt = new THREE.Group();
    tilt.position.copy(dr.wheelPos);
    tilt.rotation.x = -dr.wheelTilt;
    body.add(tilt);
    this.steering = new THREE.Group();
    tilt.add(this.steering);
    for (const o of [mesh(dr.wheel, sh.carbon, this.steering), mesh(dr.gloves, lm.gloves, this.steering)]) o.userData.sinAO = false;
    if (display) mesh(dr.display, display, this.steering);

    // Ruedas
    const R = car.cfg.wheel.radius;
    for (const w of car.wheels) {
      const wg = w.front ? geo.wf : geo.wr;
      const pivot = new THREE.Group();
      const spin = new THREE.Group();
      if (!w.left) pivot.scale.x = -1; // reflejo: la cara exterior hacia fuera
      const tyre = mesh(wg.tyre, sh.rubber, spin);
      tyre.castShadow = true;
      const band = mesh(wg.band, sh.compound.medium, spin);
      tyre.userData.sinAO = mesh(wg.rim, sh.metal, spin).userData.sinAO = false;
      mesh(wg.cap, lm.accent, spin);
      const disc = new THREE.MeshStandardMaterial({ color: 0x2a2a2a, emissive: 0xff3a00, emissiveIntensity: 0, roughness: 0.6 });
      mesh(wg.disc, disc, pivot);
      mesh(bakedBrake(wg, w.front), bm.brake, pivot);
      pivot.add(spin);
      const baseY = R - cg;
      pivot.position.set(w.hardpoint.x, baseY, w.hardpoint.z);
      this.group.add(pivot);
      this.wheels.push({ pivot, spin, baseY, disc, band });
    }
  }
}

const _m = new THREE.Matrix4(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const TAN = Math.tan(THREE.MathUtils.degToRad(31));

/**
 * Coche definitivo, generado por código: carrocería por loft, alerones NACA,
 * halo, suspensión, ruedas de 18", piloto y volante con pantalla.
 * Tres niveles de detalle según el tamaño con que se ve (distancia y zoom de la cámara).
 */
export class CarModel {
  readonly root = new THREE.Group();
  readonly lod = new THREE.LOD();
  private readonly near: Level;
  private readonly baked: BakedLevel[];
  private readonly lightMat = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff1a1a, emissiveIntensity: 1.2, roughness: 0.4 });
  private readonly display: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; last: string } | null = null;
  private displayT = 0;
  private compound: CompoundName | null = null;
  /** Casco y visera: se ocultan en la cámara cockpit (estamos dentro). */
  readonly helmet = { set visible(v: boolean) { this.owner.near.helmet.visible = v; }, owner: this as CarModel };

  /**
   * `car` aporta la geometría (configuración y posición de las ruedas).
   * `distances`: distancia a la que entra cada nivel de detalle (m).
   */
  constructor(private car: Vehicle, readonly livery: Livery, opts: { distances?: [number, number, number]; screen?: boolean } = {}) {
    const d = dimsOf(car);
    if (opts.screen !== false) {
      const canvas = document.createElement('canvas');
      canvas.width = 256; canvas.height = 128;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.display = { canvas, tex, last: '' };
    }
    const displayMat = this.display ? new THREE.MeshBasicMaterial({ map: this.display.tex, toneMapped: false }) : null;
    const dist = opts.distances ?? [0, 25, 80];
    this.near = new Level(car, geometryFor(d, 0), livery, this.lightMat, displayMat, 0);
    this.baked = [1, 2].map((l) => new BakedLevel(car, geometryFor(d, l), livery, this.lightMat, l));
    [this.near, ...this.baked].forEach((lv, l) => this.lod.addLevel(lv.group, dist[l]));
    this.lod.update = (camera) => {
      // Con teleobjetivo (cámara de espectador) un coche lejano se ve grande: cuenta como cercano
      const zoom = camera instanceof THREE.PerspectiveCamera ? Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / TAN : 1;
      const m = camera.matrixWorld.elements, seen = _d.setFromMatrixPosition(this.lod.matrixWorld).distanceTo(_a.set(m[12], m[13], m[14])) * zoom;
      const on = seen < dist[1] ? 0 : seen < dist[2] ? 1 : 2;
      this.lod.levels.forEach((lv, i) => { lv.object.visible = i === on; });
      this.level = on;
    };
    this.root.add(this.lod);
  }

  private level = 0;
  private translucent: THREE.Material | null = null;
  private readonly solid = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  /** Coche translúcido del color dado (rival encima de ti con las colisiones quitadas). */
  setTranslucent(on: boolean, color: number) {
    if (on === !!this.translucent) return;
    if (!on) {
      for (const [m, mat] of this.solid) m.material = mat;
      this.solid.clear();
      this.translucent!.dispose();
      this.translucent = null;
      return;
    }
    const t = this.translucent = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.3, depthWrite: false });
    this.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !m.userData.proxy) { this.solid.set(m, m.material); m.material = t; } });
  }

  private forced = -1;
  /** Nivel de detalle que se está dibujando. */
  get currentLevel(): number { return this.forced >= 0 ? this.forced : this.level; }

  /** Fija un nivel de detalle (photobooth); −1 vuelve a elegirlo por distancia. */
  forceLevel(l: number) {
    this.forced = l;
    this.lod.autoUpdate = l < 0;
    this.lod.levels.forEach((lv, i) => { lv.object.visible = l < 0 ? i === 0 : i === l; });
  }

  /** Copia el estado y anima ruedas, suspensión, DRS, volante, pantalla y luces. */
  update(pos: THREE.Vector3, quat: THREE.Quaternion, vis: CarVisual, dt = 1 / 60) {
    this.root.position.copy(pos);
    this.root.quaternion.copy(quat);
    const car = this.car, cfg = car.cfg, s = cfg.suspension;
    // Luz trasera: posición; parpadea 3 s tras volver a pista
    const age = vis.resetAge ?? Infinity;
    this.lightMat.emissiveIntensity = age < 3 ? (Math.floor(age * 8) % 2 === 0 ? 6 : 0.2) : 1.4;
    // Compuesto: color de la banda del flanco
    const comp = vis.compound ?? 'medium';
    const sh = sharedMaterials();
    if (this.compound !== comp) { for (const w of this.near.wheels) w.band.material = sh.compound[comp]; this.baked[0].setCompound(comp); }
    const dy = vis.wheels.map((w, k) => {
      const front = car.wheels[k].front;
      const staticX = (front ? cfg.mass * 9.81 * cfg.frontWeight : cfg.mass * 9.81 * (1 - cfg.frontWeight)) / 2 / (front ? s.front.stiffness : s.rear.stiffness);
      return (w.contact ? w.compression : 0) - staticX;
    });
    // Nivel medio: ruedas y flap
    const mid = this.baked[0];
    vis.wheels.forEach((w, k) => { const v = mid.wheels[k]; v.mesh.position.y = v.baseY + dy[k]; v.mesh.rotation.set(w.spin, w.steerAngle, 0); });
    mid.flap!.rotation.x = vis.drsPos * 0.5;
    // Nivel cercano: todo lo que se mueve
    const lv = this.near;
    if (this.currentLevel === 0) {
      vis.wheels.forEach((w, k) => {
        const v = lv.wheels[k];
        v.pivot.position.y = v.baseY + dy[k];
        v.pivot.rotation.y = w.steerAngle;
        v.spin.rotation.x = w.spin;
        v.disc.emissiveIntensity = Math.max(0, Math.min(3, (w.discTemp - 450) / 250));
      });
      // Brazos de suspensión entre el chasis y la rueda
      const R = cfg.wheel.radius;
      let n = 0;
      for (const arm of lv.geo.car.arms) for (const side of [1, -1]) {
        const k = (arm.front ? 0 : 2) + (side > 0 ? 0 : 1), wheel = car.wheels[k];
        _a.set(arm.inner.x * side, arm.inner.y, arm.inner.z);
        _b.copy(arm.outer);
        if (arm.steer) _b.applyAxisAngle(_up, vis.wheels[k].steerAngle * side);
        _b.x *= side;
        _b.add(_d.set(wheel.hardpoint.x, R + dy[k], wheel.hardpoint.z));
        lv.arms.setMatrixAt(n++, armMatrix(_a, _b, _m));
      }
      lv.arms.instanceMatrix.needsUpdate = true;
      lv.flap.rotation.x = vis.drsPos * 0.5;
      lv.steering.rotation.z = -(vis.wheels[0].steerAngle / cfg.steering.maxAngle) * cfg.steering.wheelLock;
    }
    this.compound = comp;
    // Pantalla del volante (solo cerca: nivel 0), como mucho a 15 Hz
    this.displayT += dt;
    if (this.display && this.currentLevel === 0 && this.displayT > 1 / 15) {
      this.displayT = 0;
      this.drawDisplay(vis);
    }
  }

  private drawDisplay(vis: CarVisual) {
    const d = this.display!;
    const rpm = vis.rpm ?? 0, gear = vis.gear ?? 0, delta = vis.delta;
    const maxRpm = this.car.cfg.engine.limiterRpm;
    const leds = Math.max(0, Math.min(15, Math.round(((rpm - maxRpm * 0.6) / (maxRpm * 0.4)) * 15)));
    const key = `${leds}|${gear}|${delta == null ? '' : delta.toFixed(2)}`;
    if (key === d.last) return;
    d.last = key;
    const g = d.canvas.getContext('2d')!;
    g.fillStyle = '#05070a';
    g.fillRect(0, 0, 256, 128);
    for (let i = 0; i < 15; i++) {
      g.fillStyle = i < leds ? (i < 5 ? '#22c55e' : i < 10 ? '#ef4444' : '#3b82f6') : '#1b1e24';
      g.beginPath(); g.arc(16 + i * 15.8, 14, 6, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#ffffff';
    g.font = '900 78px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(gear === 0 ? 'N' : gear < 0 ? 'R' : String(gear), 128, 76);
    g.font = '700 22px system-ui, sans-serif';
    g.textAlign = 'left';
    g.fillStyle = '#9aa4b2';
    g.fillText(`${Math.round(rpm / 100) * 100}`, 8, 112);
    if (delta != null) {
      g.textAlign = 'right';
      g.fillStyle = delta <= 0 ? '#22c55e' : '#ef4444';
      g.fillText(`${delta <= 0 ? '−' : '+'}${Math.abs(delta).toFixed(2)}`, 248, 112);
    }
    d.tex.needsUpdate = true;
  }
}
