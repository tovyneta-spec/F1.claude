import type * as THREE from 'three';
import type { Vehicle } from '@v10/physics';
import type { CameraMode } from '../render/cameras';
import workletUrl from './v10.worklet.ts?worker&url';

const SOUND_SPEED = 343;
/** Separación entre los resaltes del piano (m): fija el tono del golpeteo. */
const KERB_PITCH = 1.1;

export interface Volumes { master: number; engine: number; effects: number }

/** Lo que hace falta de un rival para sonar. */
export interface EngineSource { x: number; y: number; z: number; vx: number; vy: number; vz: number; rpm: number; load: number }

/** Factor Doppler de una fuente para un oyente: > 1 si se acerca. */
export function doppler(src: EngineSource, lx: number, ly: number, lz: number, lvx: number, lvy: number, lvz: number): number {
  const dx = lx - src.x, dy = ly - src.y, dz = lz - src.z, d = Math.hypot(dx, dy, dz) || 1;
  const vs = (src.vx * dx + src.vy * dy + src.vz * dz) / d; // fuente hacia el oyente
  const vl = (lvx * dx + lvy * dy + lvz * dz) / d; // oyente alejándose de la fuente
  return Math.min(2, Math.max(0.5, (SOUND_SPEED - vl) / (SOUND_SPEED - Math.min(vs, 170))));
}

class EngineVoice {
  readonly node: AudioWorkletNode;
  readonly panner: PannerNode;
  constructor(ctx: AudioContext, seed: number, out: AudioNode) {
    this.node = new AudioWorkletNode(ctx, 'v10', { numberOfInputs: 0, outputChannelCount: [1], processorOptions: { seed } });
    this.panner = new PannerNode(ctx, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: 14, rolloffFactor: 1.1, maxDistance: 900 });
    this.node.connect(this.panner).connect(out);
  }
  set(rpm: number, load: number, cut: boolean) { this.node.port.postMessage([rpm, load, cut ? 1 : 0]); }
  place(x: number, y: number, z: number, t: number) {
    const p = this.panner;
    p.positionX.setTargetAtTime(x, t, 0.02); p.positionY.setTargetAtTime(y, t, 0.02); p.positionZ.setTargetAtTime(z, t, 0.02);
  }
  dispose() { this.node.port.postMessage(null); this.node.disconnect(); this.panner.disconnect(); }
}

/** Todo el sonido del juego. Nace con el primer clic o tecla (los navegadores no dejan antes). */
export class GameAudio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private engineBus!: GainNode;
  private fxBus!: GainNode;
  private own!: EngineVoice;
  private ownDirect!: GainNode;
  private ownFar!: GainNode;
  private ownTone!: BiquadFilterNode;
  private readonly rivals = new Map<number, EngineVoice>();
  private fx!: Record<'wind' | 'skid' | 'squeal' | 'kerb' | 'dirt' | 'crowd', GainNode>;
  private windTone!: BiquadFilterNode;
  private kerbOsc!: OscillatorNode;
  private squealOsc!: OscillatorNode;
  private noise!: AudioBuffer;
  private lastGear = 1;
  private lastHit = -1;
  private readonly lastCam = { x: 0, y: 0, z: 0, ok: false };
  private readonly camVel = { x: 0, y: 0, z: 0 };
  /** Golpe más fuerte (m/s) desde el último fotograma; lo apunta la física. */
  impact = 0;

  constructor(private volumes: Volumes) {
    const unlock = () => { void this.start(); };
    for (const ev of ['pointerdown', 'keydown'] as const) window.addEventListener(ev, unlock);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void this.ctx?.suspend(); else void this.ctx?.resume();
    });
  }

  private starting = false;
  async start() {
    if (this.ctx) { if (this.ctx.state === 'suspended' && !document.hidden) await this.ctx.resume(); return; }
    if (this.starting) return;
    this.starting = true;
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    void ctx.resume();
    try { await ctx.audioWorklet.addModule(workletUrl); } catch (e) { console.error('Sonido no disponible', e); return; }
    const gain = (v: number, to: AudioNode) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    const limiter = new DynamicsCompressorNode(ctx, { threshold: -9, knee: 6, ratio: 8, attack: 0.003, release: 0.15 });
    limiter.connect(ctx.destination);
    this.master = gain(0, limiter);
    this.engineBus = gain(1, this.master);
    this.fxBus = gain(1, this.master);

    this.ownFar = gain(0, this.engineBus);
    this.own = new EngineVoice(ctx, 1, this.ownFar);
    this.ownTone = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 12000, Q: 0.5 });
    this.ownDirect = gain(0.5, this.engineBus);
    this.own.node.connect(this.ownTone).connect(this.ownDirect);

    // Ruido blanco en bucle para viento, derrape, tierra y público
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noiseTo = (type: BiquadFilterType, f: number, q: number) => {
      const src = new AudioBufferSourceNode(ctx, { buffer: this.noise, loop: true });
      const flt = new BiquadFilterNode(ctx, { type, frequency: f, Q: q });
      const g = gain(0, this.fxBus);
      src.connect(flt).connect(g);
      src.start(0, Math.random() * 3);
      return { flt, g };
    };
    const wind = noiseTo('bandpass', 500, 0.5), skid = noiseTo('bandpass', 1150, 3), dirt = noiseTo('lowpass', 420, 0.7), crowd = noiseTo('bandpass', 750, 0.7);
    this.windTone = wind.flt;
    const osc = (type: OscillatorType, f: number, lp: number) => {
      const o = new OscillatorNode(ctx, { type, frequency: f });
      const flt = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: lp });
      const g = gain(0, this.fxBus);
      o.connect(flt).connect(g); o.start();
      return { o, g };
    };
    const kerb = osc('square', 40, 220), squeal = osc('sawtooth', 900, 2600);
    this.kerbOsc = kerb.o; this.squealOsc = squeal.o;
    this.fx = { wind: wind.g, skid: skid.g, dirt: dirt.g, crowd: crowd.g, kerb: kerb.g, squeal: squeal.g };
    this.ctx = ctx;
    this.setVolumes(this.volumes);
  }

  setVolumes(v: Volumes) {
    this.volumes = v;
    if (!this.ctx) return;
    this.engineBus.gain.value = v.engine;
    this.fxBus.gain.value = v.effects;
  }

  /** Golpe seco de ruido filtrado (choques, caja de cambios). */
  private thump(level: number, freq: number, decay: number) {
    const ctx = this.ctx!, t = ctx.currentTime;
    const src = new AudioBufferSourceNode(ctx, { buffer: this.noise });
    const flt = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: freq, Q: 1.5 });
    const g = new GainNode(ctx, { gain: level });
    g.gain.setTargetAtTime(0, t + 0.01, decay);
    src.connect(flt).connect(g).connect(this.fxBus);
    src.start(t, Math.random() * 2, decay * 7);
  }

  /** Una vez por fotograma. `crowd`: 0..1 según la cercanía a las gradas. */
  update(dt: number, camera: THREE.PerspectiveCamera, mode: CameraMode, car: Vehicle, rivals: Iterable<[number, EngineSource]>, crowd: number, paused: boolean, ownCar = true) {
    const ctx = this.ctx;
    const hit = this.impact;
    this.impact = 0;
    if (!ctx) return;
    const t = ctx.currentTime, set = (p: AudioParam, v: number, tau = 0.04) => p.setTargetAtTime(v, t, tau);
    set(this.master.gain, paused ? 0 : this.volumes.master, 0.08);

    // Oyente = cámara. Su velocidad sale de cómo se mueve (un salto grande es un cambio de plano)
    const p = camera.position, L = ctx.listener, e = camera.matrixWorld.elements, lc = this.lastCam;
    const jump = !lc.ok || Math.hypot(p.x - lc.x, p.y - lc.y, p.z - lc.z) > 130 * Math.max(dt, 1 / 60) + 1;
    const k = jump ? 0 : 1 / Math.max(dt, 1e-3);
    const sm = Math.min(1, dt * 12);
    this.camVel.x += ((p.x - lc.x) * k - this.camVel.x) * sm;
    this.camVel.y += ((p.y - lc.y) * k - this.camVel.y) * sm;
    this.camVel.z += ((p.z - lc.z) * k - this.camVel.z) * sm;
    if (jump) this.camVel.x = this.camVel.y = this.camVel.z = 0;
    lc.x = p.x; lc.y = p.y; lc.z = p.z; lc.ok = true;
    if (L.positionX) {
      L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z;
      L.forwardX.value = -e[8]; L.forwardY.value = -e[9]; L.forwardZ.value = -e[10];
      L.upX.value = e[4]; L.upY.value = e[5]; L.upZ.value = e[6];
    } else { // Firefox y Safari antiguos
      L.setPosition(p.x, p.y, p.z); L.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]);
    }

    // Motor propio: directo desde el coche; en la cámara de TV, situado en la pista y con Doppler
    const tel = car.telemetry, tv = mode === 'tv';
    const me: EngineSource = { x: car.pos.x, y: car.pos.y, z: car.pos.z, vx: car.vel.x, vy: car.vel.y, vz: car.vel.z, rpm: tel.rpm, load: tel.throttleEff };
    this.own.set(me.rpm * (tv ? doppler(me, p.x, p.y, p.z, 0, 0, 0) : 1), me.load, tel.shifting && tel.throttle > 0.3);
    this.own.place(me.x, me.y, me.z, t);
    set(this.ownFar.gain, tv && ownCar ? 2.2 : 0);
    set(this.ownDirect.gain, tv || !ownCar ? 0 : mode === 'chase' ? 0.42 : 0.55);
    set(this.ownTone.frequency, mode === 'chase' ? 9000 : mode === 'cockpit' ? 7000 : 14000);
    if (tel.gear !== this.lastGear) { if (!paused && !tv) this.thump(0.35, 900, 0.018); this.lastGear = tel.gear; }

    // Rivales
    const seen = new Set<number>();
    for (const [id, r] of rivals) {
      seen.add(id);
      let v = this.rivals.get(id);
      if (!v) { v = new EngineVoice(ctx, id + 2, this.engineBus); this.rivals.set(id, v); }
      v.set(r.rpm * doppler(r, p.x, p.y, p.z, this.camVel.x, this.camVel.y, this.camVel.z), r.load, false);
      v.place(r.x, r.y, r.z, t);
    }
    for (const [id, v] of this.rivals) if (!seen.has(id)) { v.dispose(); this.rivals.delete(id); }

    // Efectos: se oyen desde el coche; en la cámara de TV, solo el público
    const speed = Math.abs(tel.speed), near = tv ? 0 : 1;
    set(this.fx.wind.gain, near * Math.pow(Math.min(1.1, speed / 90), 2) * (mode === 'chase' ? 0.16 : 0.24));
    set(this.windTone.frequency, 300 + speed * 9);
    let slip = 0, kerb = 0, dirt = 0;
    for (const w of car.wheels) {
      if (!w.contact) continue;
      if (w.material === 'curb') kerb += 0.25;
      else if (w.material !== 'asphalt') dirt += w.material === 'gravel' ? 0.3 : 0.18;
      else slip = Math.max(slip, Math.abs(w.slipAngle) / 0.16, Math.abs(w.slipRatio) / 0.2);
    }
    const sk = speed > 4 ? Math.min(1, Math.max(0, slip - 0.75) * 1.6) : 0;
    set(this.fx.skid.gain, near * sk * 0.5);
    set(this.fx.squeal.gain, near * sk * 0.035);
    set(this.squealOsc.frequency, 760 + 260 * Math.min(2, slip) + Math.sin(t * 23) * 25);
    set(this.fx.kerb.gain, near * kerb * Math.min(1, speed / 15) * 0.55, 0.015);
    set(this.kerbOsc.frequency, Math.max(6, speed / KERB_PITCH), 0.02);
    set(this.fx.dirt.gain, near * dirt * Math.min(1, speed / 30) * 0.9);
    set(this.fx.crowd.gain, crowd * (0.1 + 0.035 * Math.sin(t * 0.9) + 0.02 * Math.sin(t * 2.3)), 0.4);
    if (hit > 1 && t - this.lastHit > 0.15) { this.lastHit = t; this.thump(Math.min(1.6, 0.25 + hit * 0.09), 260 + hit * 25, 0.09); this.thump(Math.min(0.6, hit * 0.04), 3200, 0.03); }
  }

  /** Niveles de cada efecto (pruebas automáticas). */
  levels() { return this.ctx ? { estado: this.ctx.state, ...Object.fromEntries(Object.entries(this.fx).map(([k, g]) => [k, +g.gain.value.toFixed(3)])), rivales: this.rivals.size } : null; }
  /** Analizador conectado a la salida (pruebas automáticas). */
  tap() { const a = this.ctx!.createAnalyser(); a.fftSize = 8192; this.master.connect(a); return a; }
}
