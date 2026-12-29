import * as THREE from 'three';
import { newSample } from '@v10/physics';
import type { Projection, Track } from '@v10/track';

export type CameraMode = 'chase' | 'onboard' | 'nose' | 'cockpit' | 'tv';
export const CAMERA_ORDER: CameraMode[] = ['chase', 'onboard', 'nose', 'cockpit', 'tv'];
export const CAMERA_NAMES: Record<CameraMode, string> = { chase: 'Persecución', onboard: 'Onboard', nose: 'Morro', cockpit: 'Cockpit', tv: 'Espectador' };

/** Cámaras fijas al coche: posición (ejes del coche, desde el centro de masas), inclinación y campo de visión. */
const MOUNTS: Record<'onboard' | 'nose' | 'cockpit', { at: [number, number, number]; pitch: number; fov: number; shake: number }> = {
  onboard: { at: [0, 0.8, -0.02], pitch: -0.07, fov: 68, shake: 0.7 },
  nose: { at: [0, 0.38, 2.05], pitch: -0.04, fov: 74, shake: 1 },
  cockpit: { at: [0, 0.475, 0.46], pitch: -0.09, fov: 72, shake: 0.8 },
};

export interface CameraInput {
  speed: number;
  /** Aceleración longitudinal y lateral (g). */
  gLong: number;
  gLat: number;
  /** 0..1: ruedas en piano, hierba o grava. */
  rough: number;
  /** Velocidad del último golpe (m/s). */
  impact: number;
}

/** Cámaras del juego: persecución con muelle, tres en el coche y espectador (TV fija por el circuito). */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode: CameraMode = 'chase';
  private readonly heading = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly fwd = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private stretch = 0;
  private sway = 0;
  private lift = 0;
  private jolt = 0;
  private time = 0;
  private fresh = true;
  private readonly posts: { at: THREE.Vector3; s: number }[];
  private readonly proj: Projection = { i: 0, s: 0, d: 0, dist: 0 };
  private post = -1;

  constructor(private readonly track: Track) {
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.05, 6000);
    window.addEventListener('resize', () => { this.camera.aspect = window.innerWidth / window.innerHeight; this.camera.updateProjectionMatrix(); });
    this.posts = tvPosts(track);
  }

  set(mode: CameraMode) { this.mode = mode; this.fresh = true; }
  next() { this.set(CAMERA_ORDER[(CAMERA_ORDER.indexOf(this.mode) + 1) % CAMERA_ORDER.length]); }

  update(dt: number, pos: THREE.Vector3, quat: THREE.Quaternion, inp: CameraInput) {
    const cam = this.camera, fwd = this.fwd.set(0, 0, 1).applyQuaternion(quat);
    this.time += dt;
    this.jolt = Math.max(this.jolt * Math.exp(-dt * 6), Math.min(1, inp.impact / 14));
    // Plano cercano según la cámara: lejos del coche, más precisión de profundidad para el paisaje
    cam.near = this.mode === 'chase' || this.mode === 'tv' ? 0.5 : 0.08;
    if (this.mode === 'chase') this.chase(dt, pos, fwd, inp);
    else if (this.mode === 'tv') this.tv(dt, pos);
    else {
      const m = MOUNTS[this.mode];
      const amp = m.shake * (0.0012 * Math.min(1, inp.speed / 90) + 0.007 * inp.rough * Math.min(1, inp.speed / 25) + 0.03 * this.jolt);
      cam.position.set(m.at[0] + this.wobble(31, 0) * amp, m.at[1] + this.wobble(37, 2) * amp, m.at[2]).applyQuaternion(quat).add(pos);
      cam.up.copy(this.up).applyQuaternion(quat);
      this.v.set(0, Math.sin(m.pitch), Math.cos(m.pitch)).applyQuaternion(quat);
      cam.lookAt(this.look.copy(cam.position).addScaledVector(this.v, 10));
      cam.fov = m.fov;
    }
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.fresh = false;
  }

  private wobble(f: number, p: number) { return Math.sin(this.time * f + p) * 0.6 + Math.sin(this.time * f * 1.73 + p * 2.1) * 0.4; }

  /** Detrás y arriba. El muelle actúa sobre el rumbo y la distancia, así no se queda atrás a 300 km/h. */
  private chase(dt: number, pos: THREE.Vector3, fwd: THREE.Vector3, inp: CameraInput) {
    const cam = this.camera, flat = this.v.set(fwd.x, 0, fwd.z).normalize();
    const ease = (k: number) => (this.fresh ? 1 : 1 - Math.exp(-dt * k));
    if (this.fresh) this.heading.copy(flat);
    this.heading.lerp(flat, ease(7)).normalize();
    this.stretch += (Math.max(-1, Math.min(0.8, inp.gLong * 0.28)) - this.stretch) * ease(3.5);
    this.sway += (inp.gLat * 0.06 - this.sway) * ease(4);
    this.lift += (fwd.y - this.lift) * ease(5);
    const dist = 6.4 + Math.min(inp.speed, 95) * 0.012 + this.stretch;
    const amp = 0.004 * Math.min(1, inp.speed / 90) + 0.02 * inp.rough * Math.min(1, inp.speed / 25) + 0.12 * this.jolt;
    cam.position.copy(pos).addScaledVector(this.heading, -dist);
    // En las cuestas sigue la pendiente; `sway` abre un poco la vista hacia el interior de la curva
    cam.position.y += 1.95 - this.lift * dist * 0.85 + this.wobble(29, 1) * amp;
    cam.position.x += -this.heading.z * -this.sway + this.wobble(23, 0) * amp * 0.5;
    cam.position.z += this.heading.x * -this.sway;
    cam.up.copy(this.up.set(0, 1, 0));
    cam.lookAt(this.look.copy(pos).addScaledVector(this.heading, 4).add(this.v.set(0, 0.75 + this.lift * 4, 0)));
    cam.fov = 58 + Math.min(inp.speed, 95) * 0.1;
  }

  /** Espectador: la cámara de TV más cercana, con zoom para que el coche llene el plano. */
  private tv(dt: number, pos: THREE.Vector3) {
    const cam = this.camera;
    let best = 0, bd = Infinity;
    this.track.project(pos.x, pos.z, this.proj, this.proj.i);
    const L = this.track.length;
    this.posts.forEach((p, k) => {
      // Solo cámaras de este tramo: la de un tramo vecino podría estar más cerca, pero con una barrera en medio
      const along = Math.abs(((p.s - this.proj.s + L * 1.5) % L) - L / 2);
      const d = p.at.distanceTo(pos) * (k === this.post && !this.fresh ? 0.72 : 1) + (along > 320 ? 1e4 : 0);
      if (d < bd) { bd = d; best = k; }
    });
    const cut = this.fresh || best !== this.post;
    this.post = best;
    cam.position.copy(this.posts[best].at);
    // Seguimiento de operador: encuadre algo suavizado, muy ceñido para no perder el coche
    this.look.lerp(this.v.copy(pos).setY(pos.y + 0.3), cut ? 1 : 1 - Math.exp(-dt * 22));
    cam.up.set(0, 1, 0);
    cam.lookAt(this.look);
    const want = Math.max(7, Math.min(52, THREE.MathUtils.radToDeg(2 * Math.atan(6.5 / cam.position.distanceTo(pos)))));
    cam.fov = cut ? want : cam.fov + (want - cam.fov) * (1 - Math.exp(-dt * 5));
  }
}

/** Puestos de cámara: por el interior de cada curva, en alto y delante de la valla, y en las rectas largas. */
function tvPosts(track: Track): { at: THREE.Vector3; s: number }[] {
  const L = track.length, smp = newSample();
  const at: { s: number; side: number }[] = (track.meta.corners ?? []).map((c) => ({ s: c.apex, side: Math.sign(track.curvature[track.indexAt(c.apex)]) || 1 }));
  if (!at.length) for (let s = 0; s < L; s += 300) at.push({ s, side: 1 });
  at.sort((a, b) => a.s - b.s);
  for (let k = 0, n = at.length; k < n; k++) {
    const gap = ((at[(k + 1) % n].s - at[k].s) % L + L) % L, extra = Math.floor(gap / 380);
    for (let j = 1; j <= extra; j++) at.push({ s: (at[k].s + (gap * j) / (extra + 1)) % L, side: -1 });
  }
  // Dentro del túnel, una cámara propia: desde fuera lo taparía la loma
  const t = track.meta.tunnel;
  if (t) at.push({ s: (t.from + t.to) / 2, side: -0.8 });
  return at.map(({ s, side }) => {
    const p = track.pointAt(s, side * (track.edge(track.indexAt(s), Math.sign(side) as 1 | -1) - 0.7)).pos;
    track.sample(p.x, p.z, smp);
    return { at: new THREE.Vector3(p.x, smp.height + 5.2, p.z), s };
  });
}
