import * as THREE from 'three';
import { RemoteContact, type Vehicle } from '@v10/physics';
import { V3, newRemoteSample, LIVERIES, COMPOUNDS, FLAG_COMPOUND_SHIFT, type RemoteSample, type PlayerInfo } from '@v10/shared';
import { CarModel, type CarVisual } from '../render/car/carModel';
import type { NetClient } from './netClient';

interface Remote {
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

/** Coches de los demás jugadores: interpolación, dibujo y contactos. */
export class RemoteCars {
  readonly remotes = new Map<number, Remote>();
  private readonly tPos = new THREE.Vector3();
  private readonly tQuat = new THREE.Quaternion();
  private readonly fwd = new V3();

  constructor(private scene: THREE.Scene, private geometry: Vehicle, private net: NetClient) {}

  add(info: PlayerInfo) {
    if (info.id === this.net.myId || this.remotes.has(info.id)) return;
    const view = new CarModel(this.geometry, LIVERIES[info.slot % LIVERIES.length], { screen: false });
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

  /** Avanza cada coche remoto al instante que se dibuja (hora del servidor − retardo). */
  update(dtMs: number) {
    const now = this.net.clock.now();
    const R = this.geometry.cfg.wheel.radius;
    for (const [id, r] of this.remotes) {
      const buf = this.net.buffers.get(id);
      if (!buf || !buf.latest()) continue;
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
      r.view.update(this.tPos, this.tQuat, r.visual, dtMs / 1000);
    }
  }

  /** Contactos de MI coche contra lo que veo de los rivales (fuerza solo sobre mí). */
  applyContacts(car: Vehicle, dt: number, now: number): number {
    let hits = 0;
    for (const [id, r] of this.remotes) {
      if (!r.valid) continue;
      const lat = this.net.buffers.get(id)?.meanAge() ?? 100;
      if (r.contact.apply(car, r.sample, car.cfg.mass, dt, now, lat)) hits++;
    }
    return hits;
  }
}
