import * as THREE from 'three';

export type CameraMode = 'chase' | 'onboard' | 'cockpit';
export const CAMERA_NAMES: Record<CameraMode, string> = { chase: 'Persecución', onboard: 'Onboard', cockpit: 'Cockpit' };

/** Cámaras provisionales de la fase 2 (el sistema completo llega en la fase 6). */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode: CameraMode = 'chase';
  private readonly chasePos = new THREE.Vector3();
  private readonly lookAt = new THREE.Vector3();
  private initialized = false;
  private readonly tmp = new THREE.Vector3();

  constructor() {
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.05, 6000);
    window.addEventListener('resize', () => { this.camera.aspect = window.innerWidth / window.innerHeight; this.camera.updateProjectionMatrix(); });
  }

  next() {
    const order: CameraMode[] = ['chase', 'onboard', 'cockpit'];
    this.mode = order[(order.indexOf(this.mode) + 1) % order.length];
    this.initialized = false;
  }

  update(dt: number, pos: THREE.Vector3, quat: THREE.Quaternion, speed: number) {
    const cam = this.camera;
    // Plano cercano según la cámara: lejos del coche, más precisión de profundidad para el paisaje
    cam.near = this.mode === 'chase' ? 0.5 : 0.08;
    const fwd = this.tmp.set(0, 0, 1).applyQuaternion(quat);
    if (this.mode === 'chase') {
      // Detrás y arriba, con muelle; el rumbo usa solo el plano horizontal
      const flat = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
      const dist = 7 + Math.min(speed, 90) * 0.012;
      const target = new THREE.Vector3().copy(pos).addScaledVector(flat, -dist).add(new THREE.Vector3(0, 2.1, 0));
      if (!this.initialized) { this.chasePos.copy(target); this.initialized = true; }
      const k = 1 - Math.exp(-dt * 9);
      this.chasePos.lerp(target, k);
      cam.position.copy(this.chasePos);
      this.lookAt.copy(pos).addScaledVector(flat, 3).add(new THREE.Vector3(0, 0.7, 0));
      cam.up.set(0, 1, 0);
      cam.lookAt(this.lookAt);
      cam.fov = 60 + Math.min(speed, 95) * 0.06;
    } else {
      // Onboard: encima de la cámara de TV de la toma de aire. Cockpit: los ojos del piloto.
      const local = this.mode === 'onboard' ? new THREE.Vector3(0, 0.76, -0.02) : new THREE.Vector3(0, 0.475, 0.46);
      cam.position.copy(local.applyQuaternion(quat).add(pos));
      cam.up.set(0, 1, 0).applyQuaternion(quat);
      this.lookAt.copy(cam.position).addScaledVector(fwd, 10);
      cam.lookAt(this.lookAt);
      cam.fov = this.mode === 'onboard' ? 66 : 72;
    }
    cam.updateProjectionMatrix();
  }
}
