import { V3, Quat, clamp, smoothstep, approach, G } from '@v10/shared';
import { applyBarriers, hasBarriers } from './barrier';
import type { CarConfig, CompoundId, MaterialId } from '../../../config/car.config';
import { TyreModel } from './tyre';
import { Engine, RADS_TO_RPM } from './engine';
import { type Surface, type SurfaceSample, newSample } from './surface';

/** Entrada del piloto (jugador, bot o test), ya analógica. */
export interface VehicleInput {
  /** -1..1, positivo = izquierda. */
  steer: number;
  throttle: number;
  brake: number;
  /** Flancos de cambio manual (solo sin cambio automático). */
  shiftUp?: boolean;
  shiftDown?: boolean;
  /** Petición de DRS (el circuito decide si está permitido). */
  drs?: boolean;
}

export interface Aids {
  abs: boolean;
  tc: boolean;
  esc: boolean;
  autoShift: boolean;
}
export const ALL_AIDS: Aids = { abs: true, tc: true, esc: true, autoShift: true };
export const NO_AIDS: Aids = { abs: false, tc: false, esc: false, autoShift: false };

/** Entorno aerodinámico (rebufo / aire sucio), calculado fuera con los demás coches. */
export interface AeroEnv {
  dragMul: number;
  downforceMul: number;
}

const SUBSTEPS = 4;
const SOLVER_ITERS = 8;

export class Wheel {
  // Geometría
  readonly hardpoint: V3; // ejes del coche
  readonly front: boolean;
  readonly left: boolean;
  readonly inertia: number;
  // Estado de giro
  omega = 0;
  spin = 0; // ángulo acumulado (render)
  // Suspensión
  compression = 0;
  compressionVel = 0;
  contact = false;
  load = 0;
  // Neumático
  slipRatio = 0;
  slipAngle = 0;
  fx = 0;
  fy = 0;
  temp = 90;
  wear = 0;
  material: MaterialId = 'asphalt';
  steerAngle = 0;
  brakeTorque = 0;
  /** Temperatura de disco (render: incandescencia). */
  discTemp = 300;
  // Internos por paso
  readonly cp = new V3();
  readonly fwd = new V3();
  readonly lat = new V3();
  readonly normal = new V3(0, 1, 0);
  vx = 0;
  vy = 0;
  fmax = 0;
  gripMul = 1;
  rolling = 0;
  readonly sample: SurfaceSample = newSample();
  /** Rozamiento estático: punto de anclaje en el suelo mientras la rueda frenada está quieta. */
  readonly anchor = new V3();
  anchored = false;

  constructor(hp: V3, front: boolean, left: boolean, inertia: number) {
    this.hardpoint = hp;
    this.front = front;
    this.left = left;
    this.inertia = inertia;
  }
}

export interface VehicleTelemetry {
  speed: number; // m/s, hacia delante
  rpm: number;
  gear: number; // -1 R, 0 N, 1..8
  throttle: number; // entrada
  throttleEff: number; // tras ayudas
  brake: number;
  steer: number; // ángulo de ruedas (rad)
  gLat: number;
  gLong: number;
  downforce: number;
  drag: number;
  drs: number; // 0..1
  abs: boolean;
  tc: boolean;
  esc: boolean;
  shifting: boolean;
}

/**
 * Monoplaza completo: sólido rígido 6 GdL, 4 esquinas con suspensión, neumático
 * Pacejka combinado, V10, embrague, caja de 8, autoblocante, frenos y aero.
 * Sin dependencias de navegador ni de Three.js.
 */
export class Vehicle {
  /** Se puede cambiar en marcha por una variante del mismo coche (modo principiante). */
  cfg: CarConfig;
  readonly tyre: TyreModel;
  readonly engine: Engine;
  readonly wheels: Wheel[];

  // Sólido rígido
  readonly pos = new V3();
  readonly quat = new Quat();
  readonly vel = new V3();
  readonly angVel = new V3();
  readonly prevPos = new V3();
  readonly prevQuat = new Quat();
  private readonly prevVel = new V3();
  readonly accel = new V3();

  // Tren motriz
  gear = 1;
  shiftTimer = 0;
  private blipTimer = 0;
  private shiftCooldown = 0;
  private reverseTimer = 0;
  private clutchTorque = 0;
  private brakePressure = 0;
  drsPos = 0;
  drsAllowed = true;
  compound: CompoundId = 'medium';
  aids: Aids = { ...ALL_AIDS };
  /** Marcha atrás automática (se desactiva en la parrilla). */
  allowReverse = true;

  // Ayudas (estado)
  private absFactor = [1, 1, 1, 1];
  private tcFactor = 1;
  private escThrottle = 1;
  private escBrake = [0, 0, 0, 0];
  private escSteer = 0;
  private absActive = false;
  private tcActive = false;
  private escActive = false;

  /** Distancia recorrida (odómetro). */
  odometer = 0;
  time = 0;
  readonly telemetry: VehicleTelemetry = {
    speed: 0, rpm: 0, gear: 1, throttle: 0, throttleEff: 0, brake: 0, steer: 0,
    gLat: 0, gLong: 0, downforce: 0, drag: 0, drs: 0, abs: false, tc: false, esc: false, shifting: false,
  };

  private readonly staticCompression: [number, number];
  private readonly bodyPoints: V3[];

  constructor(cfg: CarConfig) {
    this.cfg = cfg;
    this.tyre = new TyreModel(cfg.tyre);
    this.engine = new Engine(cfg.engine);
    const L = cfg.wheelbase;
    const a = L * (1 - cfg.frontWeight); // CdM → eje delantero
    const b = L * cfg.frontWeight; // CdM → eje trasero
    const s = cfg.suspension;
    const R = cfg.wheel.radius;
    const wcY = R - cfg.cgHeight; // centro de rueda respecto al CdM
    const xsF = (cfg.mass * G * cfg.frontWeight) / 2 / s.front.stiffness;
    const xsR = (cfg.mass * G * (1 - cfg.frontWeight)) / 2 / s.rear.stiffness;
    this.staticCompression = [xsF, xsR];
    const hyF = wcY + s.freeLength - xsF;
    const hyR = wcY + s.freeLength - xsR;
    this.wheels = [
      new Wheel(new V3(cfg.trackFront / 2, hyF, a), true, true, cfg.wheel.inertiaFront),
      new Wheel(new V3(-cfg.trackFront / 2, hyF, a), true, false, cfg.wheel.inertiaFront),
      new Wheel(new V3(cfg.trackRear / 2, hyR, -b), false, true, cfg.wheel.inertiaRear),
      new Wheel(new V3(-cfg.trackRear / 2, hyR, -b), false, false, cfg.wheel.inertiaRear),
    ];
    // Fondo plano ~65 mm sobre el suelo en parado (≈3 cm a 340 km/h).
    const fy = -cfg.cgHeight + 0.065;
    this.bodyPoints = [
      new V3(0, fy, a - 0.3), new V3(0, fy, -b + 0.4), new V3(0.75, fy + 0.03, -0.2),
      new V3(-0.75, fy + 0.03, -0.2), new V3(0, fy + 0.1, a + 0.9), new V3(0, 0.62, -0.4),
      new V3(0.3, 0.5, 0.5), new V3(-0.3, 0.5, 0.5),
    ];
  }

  /** Coloca el coche parado sobre la superficie, orientado con yaw (rad, 0 = +Z). */
  reset(x: number, z: number, yaw: number, surface: Surface, speed = 0): void {
    const smp = newSample();
    surface.sample(x, z, smp);
    // Orientado con la normal del suelo (cuestas y peraltes).
    const upN = smp.normal.clone().normalize();
    const fwd = new V3(Math.sin(yaw), 0, Math.cos(yaw)).projectOnPlane(upN).normalize();
    const leftV = new V3().crossVectors(upN, fwd).normalize();
    this.quat.copy(Quat.fromBasis(leftV, upN, fwd));
    this.pos.set(x, smp.height, z).addScaled(upN, this.cfg.cgHeight);
    this.vel.copy(fwd).scale(speed);
    this.angVel.set(0, 0, 0);
    this.prevPos.copy(this.pos);
    this.prevQuat.copy(this.quat);
    this.prevVel.copy(this.vel);
    const R = this.cfg.wheel.radius;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      w.omega = speed / R;
      w.compression = this.staticCompression[w.front ? 0 : 1];
      w.compressionVel = 0;
      w.load = 0;
    }
    const g0 = this.cfg.drivetrain.gears[0];
    this.gear = speed > 1 ? this.bestGearFor(speed) : 1;
    const ratio = this.gear > 0 ? this.cfg.drivetrain.gears[this.gear - 1] : g0;
    this.engine.omega = Math.max(this.cfg.engine.idleRpm / RADS_TO_RPM, (speed / R) * ratio);
    this.shiftTimer = 0;
    this.brakePressure = 0;
    this.absFactor.fill(1);
    this.tcFactor = 1;
  }

  /**
   * Toma el coche tal como iba en otro equipo: pose y velocidades exactas, y el
   * estado interno que no se ve (`internals`) si se conoce.
   */
  adopt(p: { pos: V3; quat: Quat; vel: V3; angVel: V3 }, surface: Surface, internals?: number[] | null): void {
    const f = p.quat.rotate(new V3(0, 0, 1));
    this.reset(p.pos.x, p.pos.z, Math.atan2(f.x, f.z), surface, Math.max(0, p.vel.dot(f)));
    this.pos.copy(p.pos); this.quat.copy(p.quat); this.vel.copy(p.vel); this.angVel.copy(p.angVel);
    this.prevPos.copy(this.pos); this.prevQuat.copy(this.quat); this.prevVel.copy(this.vel);
    if (internals?.length !== 13) return;
    this.compound = (['soft', 'medium', 'hard'] as const)[internals[0]] ?? 'medium';
    this.wheels.forEach((w, k) => { w.wear = internals[1 + k]; w.temp = internals[5 + k]; w.discTemp = internals[9 + k]; });
  }
  /** Compuesto, desgaste, temperatura de neumáticos y de discos. */
  internals(): number[] {
    const r = (v: number, d: number) => Math.round(v * d) / d;
    return [['soft', 'medium', 'hard'].indexOf(this.compound), ...this.wheels.map((w) => r(w.wear, 1e5)), ...this.wheels.map((w) => r(w.temp, 10)), ...this.wheels.map((w) => r(w.discTemp, 1))];
  }

  setTyreTemp(t: number): void { for (const w of this.wheels) w.temp = t; }

  private bestGearFor(speed: number): number {
    const R = this.cfg.wheel.radius;
    const gears = this.cfg.drivetrain.gears;
    for (let g = 0; g < gears.length; g++) {
      const rpm = (speed / R) * gears[g] * RADS_TO_RPM;
      if (rpm < this.cfg.drivetrain.autoShift.upRpm - 1500) return g + 1;
    }
    return gears.length;
  }

  get ratio(): number {
    const d = this.cfg.drivetrain;
    if (this.gear > 0) return d.gears[this.gear - 1];
    if (this.gear < 0) return -d.reverse;
    return 0;
  }

  /** Velocidad hacia delante (m/s). */
  get speed(): number { return this.telemetry.speed; }

  // Temporales reutilizados
  private readonly _up = new V3();
  private readonly _fwd = new V3();
  private readonly _left = new V3();
  private readonly _t1 = new V3();
  private readonly _t2 = new V3();
  private readonly _force = new V3();
  private readonly _torque = new V3();
  private readonly _tf = { fx: 0, fy: 0 };

  private readonly extForces: { f: V3; p: V3 }[] = [];
  /** Velocidad normal (m/s) del golpe contra una barrera en el último paso (0 = sin contacto). */
  barrierImpact = 0;
  /** Fuerza externa (contacto con otro coche) que se aplica en el siguiente paso. */
  addExternalForce(f: V3, point: V3): void { this.extForces.push({ f: f.clone(), p: point.clone() }); }

  private addForceAt(f: V3, point: V3): void {
    this._force.add(f);
    // τ += (p - pos) × f
    const rx = point.x - this.pos.x, ry = point.y - this.pos.y, rz = point.z - this.pos.z;
    this._torque.x += ry * f.z - rz * f.y;
    this._torque.y += rz * f.x - rx * f.z;
    this._torque.z += rx * f.y - ry * f.x;
  }

  private pointVelocity(p: V3, out: V3): V3 {
    const rx = p.x - this.pos.x, ry = p.y - this.pos.y, rz = p.z - this.pos.z;
    const w = this.angVel;
    return out.set(
      this.vel.x + (w.y * rz - w.z * ry),
      this.vel.y + (w.z * rx - w.x * rz),
      this.vel.z + (w.x * ry - w.y * rx),
    );
  }

  /** Avanza la simulación un paso fijo dt (normalmente 1/120 s). */
  step(dt: number, input: VehicleInput, surface: Surface, env?: AeroEnv): void {
    const cfg = this.cfg;
    const R = cfg.wheel.radius;
    this.prevPos.copy(this.pos);
    this.prevQuat.copy(this.quat);
    this.prevVel.copy(this.vel);
    this.time += dt;

    const up = this.quat.rotate(this._up.set(0, 1, 0));
    const fwd = this.quat.rotate(this._fwd.set(0, 0, 1));
    const left = this.quat.rotate(this._left.set(1, 0, 0));
    const vFwd = this.vel.dot(fwd);
    const vLeft = this.vel.dot(left);
    const speedAbs = this.vel.len();
    this._force.set(0, -cfg.mass * G, 0);
    this._torque.set(0, 0, 0);
    // Barreras del circuito (si la superficie las tiene)
    this.barrierImpact = hasBarriers(surface) ? applyBarriers(this, surface, dt) : 0;
    for (const e of this.extForces) this.addForceAt(e.f, e.p);
    this.extForces.length = 0;

    // ── Entrada: marcha atrás automática intercambia pedales ───────────────
    let throttle = clamp(input.throttle, 0, 1);
    let brake = clamp(input.brake, 0, 1);
    this.updateGearbox(dt, input, vFwd, throttle, brake);
    if (this.gear < 0 && this.aids.autoShift) [throttle, brake] = [brake, throttle];

    // ── Dirección ──────────────────────────────────────────────────────────
    this.updateEsc(vFwd, vLeft, up, input.steer);
    const delta = clamp(input.steer * cfg.steering.maxAngle + this.escSteer, -cfg.steering.maxAngle, cfg.steering.maxAngle);
    // Ackermann: la rueda interior gira más.
    const ack = cfg.steering.ackermann * delta * delta * Math.sign(delta) * 0.5;

    // ── DRS ────────────────────────────────────────────────────────────────
    const drsTarget = input.drs && this.drsAllowed && brake < 0.05 ? 1 : 0;
    this.drsPos = clamp(this.drsPos + Math.sign(drsTarget - this.drsPos) * (dt / cfg.aero.drs.openTime), 0, 1);

    // ── Frenos (circuito hidráulico) ───────────────────────────────────────
    this.brakePressure = approach(this.brakePressure, brake, 1 / cfg.brakes.responseTime, dt);

    // ── Suspensión y contacto ──────────────────────────────────────────────
    const s = cfg.suspension;
    const forces: number[] = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      // Rueda interior (lado hacia el que se gira) con más ángulo.
      w.steerAngle = !w.front ? 0 : w.left === delta > 0 ? delta + ack : delta - ack;
      const o = this.quat.rotate(this._t1.copy(w.hardpoint)).add(this.pos);
      surface.sample(o.x, o.z, w.sample);
      const n = w.sample.normal;
      // Rayo o + d·t con d = -up, contra el plano local.
      const nd = -(n.x * up.x + n.y * up.y + n.z * up.z);
      // t = n·(p0 − o)/(n·d), con p0 = (o.x, altura, o.z) en el suelo.
      const t = nd < -0.2 ? (n.y * (w.sample.height - o.y)) / nd : Infinity;
      const x = s.freeLength + R - t;
      const prevX = w.compression;
      if (x > 0 && t > 0) {
        w.contact = true;
        w.compression = Math.min(x, s.freeLength + R);
        w.cp.copy(o).addScaled(up, -t);
        w.normal.copy(n);
        w.material = w.sample.material;
      } else {
        w.contact = false;
        w.compression = 0;
      }
      w.compressionVel = (w.compression - prevX) / dt;
      const sp = w.front ? s.front : s.rear;
      let f = 0;
      if (w.contact) {
        f = sp.stiffness * w.compression + sp.damping * w.compressionVel;
        if (w.compression > s.maxCompression) f += s.bumpStopStiffness * (w.compression - s.maxCompression);
      }
      forces[i] = f;
    }
    // Barras estabilizadoras
    const arbF = (s.front.antiRoll) * (this.wheels[0].compression - this.wheels[1].compression);
    const arbR = (s.rear.antiRoll) * (this.wheels[2].compression - this.wheels[3].compression);
    forces[0] += arbF; forces[1] -= arbF; forces[2] += arbR; forces[3] -= arbR;

    // ── Preparación del neumático ──────────────────────────────────────────
    const surfCfg = cfg.surfaces;
    const comp = cfg.compounds[this.compound];
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      w.load = w.contact ? Math.max(0, forces[i]) : 0;
      if (!w.contact) { w.fmax = 0; w.vx = w.vy = 0; continue; }
      const sc = surfCfg[w.material];
      // Bacheo de piano/hierba/grava: pequeña oscilación de carga.
      const bump = sc.bump > 0 ? 1 + Math.sin(this.odometer * 9 + i * 1.7) * sc.bump * 25 : 1;
      w.load *= bump;
      const d = Math.abs(w.temp - comp.optimalTemp);
      const tempGrip = 1 - 0.12 * smoothstep(comp.window, comp.window * 3.5, d);
      const wearGrip = 1 - 0.15 * Math.pow(w.wear, 1.5);
      w.gripMul = sc.grip * comp.grip * tempGrip * wearGrip;
      w.fmax = this.tyre.peakForce(w.load, w.gripMul, w.front ? 1 : cfg.wheel.widthRear / cfg.wheel.widthFront);
      w.rolling = (cfg.tyre.rollingResistance + sc.rolling) * w.load * R;
      // Ejes de la rueda en el plano de contacto
      const sa = Math.sin(w.steerAngle), ca = Math.cos(w.steerAngle);
      const wf = this.quat.rotate(w.fwd.set(sa, 0, ca));
      wf.projectOnPlane(w.normal).normalize();
      w.lat.crossVectors(w.normal, wf).normalize();
      const vcp = this.pointVelocity(w.cp, this._t2);
      w.vx = vcp.dot(wf);
      w.vy = vcp.dot(w.lat);
    }

    // ── Ruedas, embrague, diferencial y motor (subpasos implícitos) ────────
    this.solveDrivetrain(dt, throttle, vFwd);

    // ── Fuerzas sobre el chasis ────────────────────────────────────────────
    const f = this._t2;
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      if (!w.contact) continue;
      // La carga se transmite como fuerza normal del suelo en el contacto;
      // lo horizontal lo pone el neumático.
      f.copy(w.normal).scale(Math.max(0, forces[i]));
      this.addForceAt(f, w.cp);
      const mShare = w.load / G;
      // Rozamiento estático: rueda frenada y contacto casi quieto → ancla.
      const vt = Math.hypot(w.vx, w.vy);
      if (w.brakeTorque > 50 && vt < 0.25 && Math.abs(w.omega * R) < 0.25) {
        if (!w.anchored) { w.anchor.copy(w.cp); w.anchored = true; }
        const k = mShare * 900, c = mShare * 42; // ~4,8 Hz, ζ ≈ 0,7
        const dx = this._t1.copy(w.cp).sub(w.anchor);
        const ex = dx.dot(w.fwd), ey = dx.dot(w.lat);
        let sx = -k * ex - c * w.vx, sy = -k * ey - c * w.vy;
        const mag = Math.hypot(sx, sy), lim = w.fmax;
        if (mag <= lim) {
          f.copy(w.fwd).scale(sx).addScaled(w.lat, sy);
          this.addForceAt(f, w.cp);
          w.fx = sx; w.fy = sy;
          continue;
        }
        w.anchored = false; // supera el agarre: desliza
        sx = sy = 0;
      } else w.anchored = false;
      // Fuerzas del neumático con tope anti-rebote a baja velocidad
      const fyMax = (mShare * Math.abs(w.vy)) / dt;
      const fy = clamp(w.fy, -fyMax, fyMax);
      const fxMax = (mShare * Math.abs(w.vx - w.omega * R)) / dt;
      const fx = clamp(w.fx, -fxMax, fxMax);
      f.copy(w.fwd).scale(fx).addScaled(w.lat, fy);
      this.addForceAt(f, w.cp);
    }

    // ── Aerodinámica ───────────────────────────────────────────────────────
    const ae = cfg.aero;
    const q = 0.5 * ae.airDensity * vFwd * vFwd;
    const dragMul = env?.dragMul ?? 1;
    const dfMul = env?.downforceMul ?? 1;
    const liftF = ae.liftArea * ae.frontShare;
    const liftR = ae.liftArea * (1 - ae.frontShare) + ae.drs.rearLiftDelta * this.drsPos;
    const dfFront = q * liftF * dfMul;
    const dfRear = q * liftR * dfMul;
    const drag = q * (ae.dragArea + ae.drs.dragAreaDelta * this.drsPos) * dragMul;
    const a = cfg.wheelbase * (1 - cfg.frontWeight);
    const b = cfg.wheelbase * cfg.frontWeight;
    const pFront = this._t1.set(0, 0, a); this.quat.rotate(pFront).add(this.pos);
    this.addForceAt(f.copy(up).scale(-dfFront), pFront);
    const pRear = this._t1.set(0, 0, -b); this.quat.rotate(pRear).add(this.pos);
    this.addForceAt(f.copy(up).scale(-dfRear), pRear);
    if (speedAbs > 0.1) {
      const pDrag = this._t1.set(0, ae.dragHeight, 0); this.quat.rotate(pDrag).add(this.pos);
      // Resistencia en la dirección del movimiento (∝ v², usando la componente frontal)
      this.addForceAt(f.copy(this.vel).scale(-drag / speedAbs), pDrag);
    }

    // ── Contactos del chasis con el suelo (fondo, morro, arco antivuelco) ──
    const smp = this.wheels[0].sample;
    for (const bp of this.bodyPoints) {
      const p = this.quat.rotate(this._t1.copy(bp)).add(this.pos);
      surface.sample(p.x, p.z, smp);
      const depth = smp.height - p.y;
      if (depth <= 0) continue;
      const pv = this.pointVelocity(p, this._t2);
      const vn = pv.dot(smp.normal);
      const fn = Math.max(0, 400_000 * depth - 15_000 * vn);
      const tang = pv.projectOnPlane(smp.normal);
      const tl = tang.len();
      const fr = Math.min(0.45 * fn, (cfg.mass * 0.2 * tl) / dt);
      const fv = new V3().copy(smp.normal).scale(fn);
      if (tl > 1e-4) fv.addScaled(tang, -fr / tl);
      this.addForceAt(fv, p);
    }

    // ── Integración del sólido rígido (Euler semiimplícito) ────────────────
    this.vel.addScaled(this._force, dt / cfg.mass);
    const I = cfg.inertia;
    const tb = this.quat.unrotate(this._t1.copy(this._torque));
    const wb = this.quat.unrotate(this._t2.copy(this.angVel));
    const Ix = I.pitch, Iy = I.yaw, Iz = I.roll;
    // τ - ω × (Iω)
    const lx = Ix * wb.x, ly = Iy * wb.y, lz = Iz * wb.z;
    const gx = wb.y * lz - wb.z * ly, gy = wb.z * lx - wb.x * lz, gz = wb.x * ly - wb.y * lx;
    wb.x += ((tb.x - gx) / Ix) * dt;
    wb.y += ((tb.y - gy) / Iy) * dt;
    wb.z += ((tb.z - gz) / Iz) * dt;
    this.angVel.copy(this.quat.rotate(wb));
    // El término giroscópico explícito diverge si algo hace girar el coche como una peonza
    const spin = this.angVel.len();
    if (spin > 25) this.angVel.scale(25 / spin);
    this.pos.addScaled(this.vel, dt);
    this.quat.integrate(this.angVel, dt);

    // ── Telemetría, temperatura y desgaste ─────────────────────────────────
    this.accel.copy(this.vel).sub(this.prevVel).scale(1 / dt);
    this.odometer += Math.abs(vFwd) * dt;
    this.updateThermal(dt, speedAbs, comp.wearRate);
    const tl = this.telemetry;
    tl.speed = this.vel.dot(fwd);
    tl.rpm = this.engine.rpm;
    tl.gear = this.gear;
    tl.throttle = input.throttle;
    tl.brake = input.brake;
    tl.steer = delta;
    tl.gLong = this.accel.dot(fwd) / G;
    tl.gLat = this.accel.dot(left) / G;
    tl.downforce = dfFront + dfRear;
    tl.drag = drag;
    tl.drs = this.drsPos;
    tl.abs = this.absActive;
    tl.tc = this.tcActive;
    tl.esc = this.escActive;
    tl.shifting = this.shiftTimer > 0;
  }

  private updateThermal(dt: number, v: number, wearRate: number): void {
    const th = this.cfg.tyre.thermal;
    const R = this.cfg.wheel.radius;
    for (const w of this.wheels) {
      const slipPower = w.contact ? Math.abs(w.fx * (w.omega * R - w.vx)) + Math.abs(w.fy * w.vy) : 0;
      // Histéresis de la carcasa: la energía de la resistencia a la rodadura
      // (Crr·Fz·v) se disipa dentro del neumático, flexione o no deslice.
      const hysteresis = w.contact ? this.cfg.tyre.rollingResistance * w.load * Math.abs(w.vx) : 0;
      const cool = (th.coolBase + th.coolPerSpeed * v) * (w.temp - th.ambient);
      w.temp += ((th.heatFraction * slipPower + th.hysteresisFraction * hysteresis - cool) / th.heatCapacity) * dt;
      w.wear = Math.min(1, w.wear + (slipPower * dt * wearRate) / this.cfg.wearEnergy);
      w.spin += w.omega * dt;
      // Discos: se calientan con la potencia de frenada y se enfrían con el aire.
      const bp = w.brakeTorque * Math.abs(w.omega);
      w.discTemp += (bp / 2500 - (w.discTemp - th.ambient) * (0.03 + 0.004 * v)) * dt;
    }
  }

  private updateGearbox(dt: number, input: VehicleInput, vFwd: number, throttle: number, brake: number): void {
    const d = this.cfg.drivetrain;
    this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    this.blipTimer = Math.max(0, this.blipTimer - dt);
    this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    const n = d.gears.length;
    const shift = (to: number) => {
      if (to === this.gear) return;
      const down = to < this.gear && to > 0;
      this.gear = to;
      // Cambio sincronizado: la caja iguala las rpm del motor a la nueva marcha
      // (en la subida la ECU corta; en la bajada da golpe de gas).
      if (to !== 0) {
        const W = this.wheels;
        const cage = (W[2].omega + W[3].omega) / 2;
        const target = cage * this.ratio;
        if (target * RADS_TO_RPM > this.cfg.engine.idleRpm) this.engine.omega = target;
      }
      this.shiftTimer = d.shiftTime;
      if (down) this.blipTimer = d.shiftTime * 2.5;
      this.shiftCooldown = 0.12;
    };
    if (this.aids.autoShift) {
      // Marcha atrás: parado, freno pisado y sin gas durante 0,6 s.
      if (this.gear >= 0) {
        if (this.allowReverse && Math.abs(vFwd) < 0.5 && brake > 0.5 && throttle < 0.05) this.reverseTimer += dt;
        else this.reverseTimer = 0;
        if (this.reverseTimer > 0.6) { shift(-1); this.reverseTimer = 0; return; }
      } else {
        // En marcha atrás el "acelerador" es el freno; pisar gas parado vuelve a 1.ª
        if (throttle > 0.1 && vFwd > -0.5) shift(1);
        return;
      }
      if (this.gear === 0) { shift(1); return; }
      if (this.shiftCooldown > 0) return;
      const rpm = this.engine.rpm;
      if (this.gear < n && rpm > d.autoShift.upRpm) { shift(this.gear + 1); return; }
      if (this.gear > 1) {
        const lowerRpm = (rpm * d.gears[this.gear - 2]) / d.gears[this.gear - 1];
        const thr = brake > 0.1 ? d.autoShift.downRpmBraking : d.autoShift.downRpm;
        if (rpm < thr && lowerRpm < d.autoShift.upRpm - 300) shift(this.gear - 1);
      }
    } else if (this.shiftCooldown <= 0) {
      if (input.shiftUp && this.gear < n) shift(this.gear + 1);
      else if (input.shiftDown && this.gear > -1) shift(this.gear - 1);
    }
  }

  /** Control de estabilidad: guiñada objetivo frente a real y deriva del chasis. */
  private updateEsc(vFwd: number, vLeft: number, up: V3, steer: number): void {
    this.escThrottle = 1;
    this.escBrake.fill(0);
    this.escSteer = 0;
    this.escActive = false;
    if (!this.aids.esc || vFwd < 8) return;
    const e = this.cfg.aids.esc;
    const beta = Math.atan2(vLeft, vFwd);
    const r = this.angVel.dot(up);
    const delta = steer * this.cfg.steering.maxAngle;
    // Guiñada objetivo: la cinemática del volante (v·δ/L), limitada por la
    // adherencia máxima estimada (con margen para no intervenir en un paso
    // neutro al límite).
    const aMax = 1.15 * this.cfg.tyre.mu * (G + (0.5 * this.cfg.aero.airDensity * this.cfg.aero.liftArea * vFwd * vFwd) / this.cfg.mass);
    const rLim = aMax / vFwd;
    const rT = clamp((vFwd * delta) / this.cfg.wheelbase, -rLim, rLim);
    // Sobreviraje: deriva excesiva o guiñada por encima del objetivo.
    const eBeta = (Math.abs(beta) - e.slipAngleLimit) / e.slipAngleLimit;
    const eYaw = Math.sign(r) === Math.sign(r - rT) ? (Math.abs(r) - Math.abs(rT) - e.yawMargin) / 0.4 : -1;
    const os = clamp(Math.max(eBeta, eYaw), 0, 1.5);
    if (os > 0) {
      this.escActive = true;
      this.escThrottle = clamp(1 - os * 1.2, 0, 1);
      // Frenar la delantera exterior (lado opuesto al giro)
      const outer = r > 0 ? 1 : 0;
      this.escBrake[outer] = e.brakeGain * os;
      // Contravolante hacia la dirección de avance
      this.escSteer = e.countersteer * beta * smoothstep(0, 1, os);
    }
    // Subviraje: menos gas y freno de la trasera interior.
    const us = (Math.abs(rT) - Math.abs(r) - e.yawMargin * 1.5) / 0.4;
    if (os <= 0 && us > 0 && Math.abs(delta) > 0.02) {
      this.escActive = true;
      this.escThrottle = clamp(1 - us * 0.6, 0.3, 1);
      const inner = rT > 0 ? 2 : 3;
      this.escBrake[inner] = e.brakeGain * 0.4 * Math.min(us, 1);
    }
  }

  /**
   * Dinámica de giro de ruedas + embrague + diferencial + motor.
   * Integración implícita: la fuerza del neumático se linealiza alrededor del
   * estado actual (inercia efectiva I + h·R·dFx/dω) y los acoplamientos
   * (embrague, autoblocante, frenos) se resuelven como restricciones de
   * velocidad con par limitado, por impulsos secuenciales. Estable con
   * neumáticos muy rígidos y a baja velocidad.
   */
  private solveDrivetrain(dt: number, throttleIn: number, vFwd: number): void {
    const cfg = this.cfg;
    const R = cfg.wheel.radius;
    const h = dt / SUBSTEPS;
    const d = cfg.drivetrain;
    const W = this.wheels;
    const v0 = cfg.tyre.lowSpeed;
    const Ie = cfg.engine.inertia;
    const ratio = this.ratio;
    const brakeCfg = cfg.brakes;
    const iEff = [0, 0, 0, 0];
    const D = [0, 0, 0, 0];
    const F = [0, 0, 0, 0];
    const omega0 = [0, 0, 0, 0];
    const accFx = [0, 0, 0, 0];
    const accFy = [0, 0, 0, 0];
    const tf = this._tf;
    let absAny = false, tcAny = false;

    for (let sub = 0; sub < SUBSTEPS; sub++) {
      // 1) Neumáticos linealizados
      for (let i = 0; i < 4; i++) {
        const w = W[i];
        omega0[i] = w.omega;
        if (!w.contact || w.fmax <= 0) {
          F[i] = 0; D[i] = 0; iEff[i] = w.inertia;
          w.fx = 0; w.fy = 0;
          continue;
        }
        const den = Math.max(Math.abs(w.vx), v0);
        const kappa = (w.omega * R - w.vx) / den;
        const tanA = w.vy / den;
        this.tyre.forces(kappa, tanA, w.fmax, tf);
        const fx0 = tf.fx, fy0 = tf.fy;
        const eps = 1e-3;
        this.tyre.forces(kappa + eps, tanA, w.fmax, tf);
        const dfdk = (tf.fx - fx0) / eps;
        F[i] = fx0;
        D[i] = Math.max(0, (dfdk * R) / den);
        iEff[i] = w.inertia + h * R * D[i];
        w.slipRatio = kappa;
        w.slipAngle = Math.atan(tanA);
        accFy[i] += fy0;
        w.fy = fy0;
      }

      // 2) Ayudas rápidas (ECU): TC y ABS a frecuencia de subpaso
      let thr = throttleIn * this.escThrottle;
      if (this.aids.tc && this.gear !== 0) {
        const t = cfg.aids.tc;
        // Elipse de fricción: el deslizamiento longitudinal permitido baja cuando
        // la rueda ya trabaja lateralmente, para que la trasera conserve agarre.
        let err = -Infinity;
        for (let r = 2; r < 4; r++) {
          const w = W[r];
          if (!w.contact) continue;
          const sy = Math.tan(w.slipAngle) / this.tyre.tanAp;
          const allowed = t.targetSlip * Math.sqrt(Math.max(0.04, 1 - sy * sy));
          err = Math.max(err, (w.slipRatio * Math.sign(this.gear) - allowed) / t.targetSlip);
        }
        const target = err === -Infinity ? 1 : clamp(1 - t.gain * err, 0, 1);
        this.tcFactor = target < this.tcFactor ? approach(this.tcFactor, target, 200, h) : approach(this.tcFactor, target, 25, h);
        thr *= this.tcFactor;
        if (this.tcFactor < 0.97 && throttleIn > 0.05) tcAny = true;
      } else this.tcFactor = 1;
      if (this.blipTimer > 0) thr = Math.max(thr, 0.55);
      this.telemetry.throttleEff = thr;

      // 3) Velocidades previstas con pares externos
      const cut = this.shiftTimer > 0 && this.blipTimer <= 0;
      let te = this.engine.torque(thr, cut);
      if (te > 0) te *= d.efficiency;
      for (let i = 0; i < 4; i++) W[i].omega += (h * -R * F[i]) / iEff[i];
      this.engine.omega += (h * te) / Ie;

      // Capacidades de las restricciones
      const rpm = this.engine.rpm;
      // Embrague de salida: muerde antes cuanto menos gas (arrancada suave).
      const thrB = Math.min(1, throttleIn * 1.6);
      const biteStart = this.cfg.engine.idleRpm + 600 + (d.clutch.biteStartRpm - this.cfg.engine.idleRpm - 600) * thrB;
      const biteFull = biteStart + (d.clutch.biteFullRpm - d.clutch.biteStartRpm);
      const clutchCap = ratio !== 0 ? d.clutch.maxTorque * smoothstep(biteStart, biteFull, rpm) : 0;
      const inTorque = Math.abs(this.clutchTorque * ratio);
      const ramp = this.clutchTorque * Math.sign(ratio) >= 0 ? d.diff.powerRamp : d.diff.coastRamp;
      const lsdCap = d.diff.preload + ramp * inTorque;
      const brakeCap = [0, 0, 0, 0];
      for (let i = 0; i < 4; i++) {
        const w = W[i];
        const share = w.front ? brakeCfg.frontBias / 2 : (1 - brakeCfg.frontBias) / 2;
        let tb = this.brakePressure * brakeCfg.maxTorque * share;
        // El ABS (como uno real) no actúa por debajo de ~10 km/h.
        if (this.aids.abs && tb > 0 && w.contact && Math.abs(vFwd) > 3) {
          const a = cfg.aids.abs;
          const k = -w.slipRatio * Math.sign(vFwd || 1);
          const target = clamp(1 - (a.gain * (k - a.targetSlip)) / a.targetSlip, 0, 1);
          this.absFactor[i] = target < this.absFactor[i] ? approach(this.absFactor[i], target, 250, h) : approach(this.absFactor[i], target, 30, h);
          if (this.absFactor[i] < 0.97 && this.brakePressure > 0.1) absAny = true;
          tb *= this.absFactor[i];
        } else this.absFactor[i] = 1;
        tb += this.escBrake[i];
        w.brakeTorque = tb;
        brakeCap[i] = (tb + w.rolling) * h;
      }

      // 4) Impulsos secuenciales
      let accClutch = 0, accLsd = 0;
      const accBrake = [0, 0, 0, 0];
      const g2 = ratio / 2;
      const mClutch = clutchCap > 0 ? 1 / (1 / Ie + g2 * g2 * (1 / iEff[2] + 1 / iEff[3])) : 0;
      const mLsd = 1 / (1 / iEff[2] + 1 / iEff[3]);
      const capC = clutchCap * h, capL = lsdCap * h;
      for (let it = 0; it < SOLVER_ITERS; it++) {
        if (mClutch > 0) {
          const c = this.engine.omega - g2 * (W[2].omega + W[3].omega);
          const old = accClutch;
          accClutch = clamp(old - c * mClutch, -capC, capC);
          const lam = accClutch - old;
          this.engine.omega += lam / Ie;
          W[2].omega -= (lam * g2) / iEff[2];
          W[3].omega -= (lam * g2) / iEff[3];
        }
        {
          const c = W[2].omega - W[3].omega;
          const old = accLsd;
          accLsd = clamp(old - c * mLsd, -capL, capL);
          const lam = accLsd - old;
          W[2].omega += lam / iEff[2];
          W[3].omega -= lam / iEff[3];
        }
        for (let i = 0; i < 4; i++) {
          if (brakeCap[i] <= 0) continue;
          const c = W[i].omega;
          const old = accBrake[i];
          accBrake[i] = clamp(old - c * iEff[i], -brakeCap[i], brakeCap[i]);
          W[i].omega += (accBrake[i] - old) / iEff[i];
        }
      }
      this.clutchTorque = -accClutch / h; // par entregado a la transmisión (+ empuja)

      // 5) Fuerza longitudinal coherente con la velocidad final de la rueda
      for (let i = 0; i < 4; i++) {
        const fx = F[i] + D[i] * (W[i].omega - omega0[i]);
        W[i].fx = fx;
        accFx[i] += fx;
      }
    }
    for (let i = 0; i < 4; i++) {
      W[i].fx = accFx[i] / SUBSTEPS;
      W[i].fy = accFy[i] / SUBSTEPS;
    }
    this.absActive = absAny;
    this.tcActive = tcAny;
  }

  /** Estado interpolado para el render (alpha 0..1 entre el paso anterior y el actual). */
  interpolate(alpha: number, outPos: V3, outQuat: Quat): void {
    outPos.copy(this.prevPos).scale(1 - alpha).addScaled(this.pos, alpha);
    outQuat.copy(this.prevQuat).slerp(this.quat, alpha);
  }
}
