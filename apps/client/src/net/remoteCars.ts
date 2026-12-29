import * as THREE from 'three';
import { RemoteContact, computeAeroEnv, type AeroEnv, type CarPose, type Vehicle } from '@v10/physics';
import { V3, type Quat, newRemoteSample, LIVERIES, COMPOUNDS, FLAG_COMPOUND_SHIFT, type RemoteSample, type PlayerInfo } from '@v10/shared';
import { CarModel, RIVAL_LOD, type CarVisual } from '../render/car/carModel';
import type { NetClient } from './netClient';
import type { Quality } from '../render/environment';

export interface Remote {
  info: PlayerInfo;
  view: CarModel;
  /** Recolocaciones vistas y hora local de la última (luz trasera intermitente). */
  teleports: number;
  resetAt: number;
  sample: RemoteSample;
  visual: CarVisual & { wheels: { compression: number; contact: boolean; steerAngle: number; spin: number; discTemp: number }[] };
  valid: boolean;
  renderTime: number;
  contact: RemoteContact;
}

const poseOf = (c: { pos: V3; quat: Quat; vel: V3 }): CarPose => { const fwd = c.quat.rotate(new V3(0, 0, 1)); return { pos: c.pos, fwd, speed: c.vel.dot(fwd) }; };

/** Coches de los demás jugadores: interpolación, dibujo y contactos. */
export class RemoteCars {
  readonly remotes = new Map<number, Remote>();
  private readonly tPos = new THREE.Vector3();
  private readonly tQuat = new THREE.Quaternion();
  private readonly fwd = new V3();

  constructor(private scene: THREE.Scene, private geometry: Vehicle, private net: NetClient, private quality: Quality) {}

  add(info: PlayerInfo) {
    if (info.id === this.net.myId || this.remotes.has(info.id)) return;
    const view = new CarModel(this.geometry, LIVERIES[info.livery], { screen: false, distances: RIVAL_LOD[this.quality] });
    view.root.visible = false;
    this.scene.add(view.root);
    const wheels = [0, 1, 2, 3].map(() => ({ compression: 0, contact: true, steerAngle: 0, spin: 0, discTemp: 300 }));
    this.remotes.set(info.id, { info, view, sample: newRemoteSample(), visual: { wheels, drsPos: 0, brake: 0 }, valid: false, renderTime: 0, contact: new RemoteContact(), teleports: 0, resetAt: -Infinity });
  }

  remove(id: number) {
    const r = this.remotes.get(id);
    if (!r) return;
    this.scene.remove(r.view.root);
    this.remotes.delete(id);
  }

  /** Cambios de la sala: decoración nueva o puesto. */
  refresh(info: PlayerInfo) {
    const r = this.remotes.get(info.id);
    if (r && r.info.livery !== info.livery) { this.remove(info.id); this.add(info); } else if (r) r.info = info;
  }
  clearAll() { for (const r of this.remotes.values()) { r.valid = false; r.view.root.visible = false; } this.net.buffers.clear(); }

  /** ¿Se dibuja y cuenta en pista? En carrera, solo quien corre; un ausente, mientras lo lleve un bot. */
  private onTrack(info: PlayerInfo) {
    if (this.net.state?.phase === 'race' && !info.racing) return false;
    return info.connected || this.net.clock.now() - (this.net.buffers.get(info.id)?.latest()?.time ?? 0) < 1500;
  }

  /** Pose de un rival en el instante `t` de la física (lo dibujado es del fotograma anterior). */
  poseAt(r: Remote, t: number): { pos: V3; quat: Quat; vel: V3 } {
    const dt = Math.max(-0.1, Math.min(0.1, (t - r.renderTime) / 1000));
    return { pos: r.sample.pos.clone().addScaled(r.sample.vel, dt), quat: r.sample.quat, vel: r.sample.vel };
  }
  latency(id: number) { return this.net.buffers.get(id)?.meanAge() ?? 100; }

  /** Rebufo y aire sucio de los coches de delante. */
  aero(car: Vehicle): AeroEnv {
    this.poses.length = 0;
    for (const r of this.remotes.values()) if (r.valid) this.poses.push(poseOf(r.sample));
    return computeAeroEnv(poseOf(car), this.poses, car.cfg.aero.slipstream, this.env);
  }
  private readonly poses: CarPose[] = [];
  private readonly env: AeroEnv = { dragMul: 1, downforceMul: 1 };

  /** Avanza cada coche remoto al instante que se dibuja (hora del servidor − retardo). */
  update(dtMs: number, eye: THREE.Vector3) {
    const now = this.net.clock.now();
    const R = this.geometry.cfg.wheel.radius;
    for (const [id, r] of this.remotes) {
      const buf = this.net.buffers.get(id);
      if (!buf || !buf.latest() || !this.onTrack(r.info)) { r.valid = false; r.view.root.visible = false; continue; }
      r.renderTime = buf.renderTime(now, dtMs);
      r.valid = buf.sample(r.renderTime, dtMs, r.sample);
      const s = r.sample;
      // Avance de las ruedas a partir de la velocidad hacia delante
      const fwd = s.quat.rotate(this.fwd.set(0, 0, 1));
      const vf = s.vel.dot(fwd);
      r.visual.wheels.forEach((w, k) => {
        w.spin += (vf / R) * (dtMs / 1000);
        w.steerAngle = k < 2 ? s.steer : 0;
        w.compression = s.comp[k];
        w.contact = s.comp[k] > 0;
        w.discTemp = s.disc[k];
      });
      r.visual.drsPos = s.drs;
      r.visual.brake = s.brake;
      r.visual.rpm = s.rpm;
      r.visual.gear = s.gear;
      r.visual.compound = COMPOUNDS[(s.flags >> FLAG_COMPOUND_SHIFT) & 3] ?? 'medium';
      if (buf.teleports !== r.teleports) { r.teleports = buf.teleports; r.resetAt = performance.now(); }
      r.visual.resetAge = (performance.now() - r.resetAt) / 1000;
      this.tPos.set(s.pos.x, s.pos.y, s.pos.z);
      this.tQuat.set(s.quat.x, s.quat.y, s.quat.z, s.quat.w);
      r.view.root.visible = r.valid;
      // Sin colisiones, los que están encima se ven translúcidos
      const near = eye.distanceToSquared(this.tPos) < 81;
      r.view.setTranslucent(near && this.net.state?.options.collisions === false, r.info.color);
      r.view.update(this.tPos, this.tQuat, r.visual, dtMs / 1000);
    }
  }

  /** Contactos de MI coche contra lo que veo de los rivales (fuerza solo sobre mí). */
  applyContacts(car: Vehicle, dt: number, now: number): number {
    let hits = 0;
    if (this.net.state?.options.collisions === false) return 0;
    for (const [id, r] of this.remotes) {
      if (!r.valid) continue;
      if (r.contact.apply(car, this.poseAt(r, now), car.cfg.mass, dt, now, this.latency(id))) hits++;
    }
    return hits;
  }
}
