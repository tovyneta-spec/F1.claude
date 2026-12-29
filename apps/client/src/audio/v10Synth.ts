/**
 * V10 sintetizado muestra a muestra. Puro (sin navegador): lo usan el AudioWorklet
 * del juego, los tests y la herramienta que genera los WAV.
 *
 * Un V10 de cuatro tiempos enciende 5 veces por vuelta: a 19.000 rpm, 1.583 Hz.
 * Cada combustión es un pulso de presión que sale por el colector de su bancada
 * (5 cilindros alternos), con sus resonancias de escape.
 */
export interface EngineInput {
  rpm: number;
  /** Carga del motor, 0..1 (gas tras las ayudas). */
  load: number;
  /** Corte de encendido en el cambio de marcha. */
  cut: boolean;
}

export const CYLINDERS = 10;
export const firingHz = (rpm: number) => ((rpm / 60) * CYLINDERS) / 2;

/** Filtro de segundo orden (paso banda resonante o paso bajo). */
class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private z1 = 0; private z2 = 0;
  set(kind: 'band' | 'low', f: number, q: number, sr: number) {
    const w = 2 * Math.PI * Math.min(f / sr, 0.45), c = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
    if (kind === 'band') { this.b0 = al / a0; this.b1 = 0; this.b2 = -al / a0; }
    else { this.b1 = (1 - c) / a0; this.b0 = this.b2 = this.b1 / 2; }
    this.a1 = (-2 * c) / a0; this.a2 = (1 - al) / a0;
    return this;
  }
  run(x: number) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

export class V10Synth {
  readonly input: EngineInput = { rpm: 4500, load: 0, cut: false };
  private rpm = 4500;
  private load = 0;
  private fire = 1; // 1 = hay encendido; 0 = corte
  private phase = 0; // en combustiones (0..10 = un ciclo)
  private k = 0;
  // Pulso activo de cada bancada: tiempo desde el encendido (s) y amplitud
  private readonly t = [1, 1];
  private readonly amp = [0, 0];
  private readonly pipes: Float32Array[];
  private readonly pi = [0, 0];
  private readonly lp = [0, 0];
  private readonly body: Biquad[];
  private readonly intake = new Biquad();
  private readonly tone = new Biquad();
  private crackle = 0;
  private crackleLp = 0;
  private dc = 0;
  private dcOut = 0;
  private limiterOff = false;
  private ctl = 0;
  private seed: number;
  /** Desigualdad fija entre cilindros: da el carácter "rabioso" (medios órdenes). */
  private readonly cyl = [1, 0.62, 1.22, 0.7, 0.84, 0.58, 1.12, 0.74, 0.9, 0.66];

  constructor(private readonly sr: number, seed = 1) {
    this.seed = seed * 7919 + 17;
    // Colectores de longitud algo distinta en cada bancada
    this.pipes = [0.00148, 0.00161].map((d) => new Float32Array(Math.max(4, Math.round(d * sr))));
    this.body = [new Biquad().set('band', 820, 1.6, sr), new Biquad().set('band', 1750, 2.2, sr), new Biquad().set('band', 3300, 2.4, sr), new Biquad().set('band', 5600, 2, sr)];
    this.intake.set('band', 2400, 0.8, sr);
    this.tone.set('low', 6000, 0.7, sr);
  }

  private rnd() { this.seed = (this.seed * 1664525 + 1013904223) >>> 0; return this.seed / 4294967296; }

  process(out: Float32Array) {
    const sr = this.sr, inp = this.input;
    const target = Math.min(21000, Math.max(1500, inp.rpm));
    const kr = 1 - Math.exp(-1 / (0.018 * sr)), kl = 1 - Math.exp(-1 / (0.012 * sr)), kf = 1 - Math.exp(-1 / (0.004 * sr));
    for (let n = 0; n < out.length; n++) {
      this.rpm += (target - this.rpm) * kr;
      this.load += (inp.load - this.load) * kl;
      if (this.rpm > 18960) this.limiterOff = true; else if (this.rpm < 18820) this.limiterOff = false;
      this.fire += ((inp.cut || this.limiterOff ? 0 : 1) - this.fire) * kf;
      const load = this.load * this.fire;
      const rel = this.rpm / 19000;
      if (--this.ctl <= 0) { this.ctl = 64; this.tone.set('low', 1800 + 3500 * rel + 9000 * load, 0.7, sr); }

      // Encendidos
      this.phase += firingHz(this.rpm) / sr;
      if (this.phase >= 1) {
        this.phase -= 1;
        this.k = (this.k + 1) % CYLINDERS;
        const bank = this.k & 1;
        this.t[bank] = this.phase / firingHz(this.rpm);
        // Con carga, combustiones fuertes; reteniendo, débiles e irregulares
        const jitter = 1 + (this.rnd() - 0.5) * (0.06 + 0.5 * (1 - load));
        this.amp[bank] = this.cyl[this.k] * jitter * (0.32 + 0.68 * load);
        // Petardeo: gasolina que arde en el escape al soltar gas o al cortar arriba de vueltas
        if (load < 0.15 && rel > 0.45 && this.rnd() < 0.011 * rel) this.crackle = 0.6 + this.rnd() * 0.9;
      }

      // Pulsos de presión: subida brusca y caída exponencial (se acortan con las vueltas)
      let y = 0;
      const tau = 0.00012 + 0.00022 * (1 - rel);
      for (let b = 0; b < 2; b++) {
        const t = this.t[b];
        const p = this.amp[b] * (t / tau) * Math.exp(1 - t / tau);
        this.t[b] = t + 1 / sr;
        // Colector: onda que va y vuelve con signo contrario, con pérdidas en agudos
        const pipe = this.pipes[b], i = this.pi[b];
        this.lp[b] += (pipe[i] - this.lp[b]) * 0.55;
        const v = p - this.lp[b] * 0.42;
        pipe[i] = v;
        this.pi[b] = (i + 1) % pipe.length;
        y += v;
      }
      this.dc += (y - this.dc) * 0.004;
      y -= this.dc;

      // Petardeo: ráfaga corta de ruido grave
      const w = this.rnd() * 2 - 1;
      if (this.crackle > 0.002) {
        this.crackle *= Math.exp(-1 / (0.011 * sr));
        this.crackleLp += (w * this.crackle - this.crackleLp) * 0.22;
        y += this.crackleLp * 2.6;
      }
      // Admisión: aire aspirado por las trompetas
      const air = this.intake.run(w) * (0.05 + 0.32 * load) * rel;

      const res = this.body[0].run(y) * 1.5 + this.body[1].run(y) * 0.55 + this.body[2].run(y) * 1.7 + this.body[3].run(y) * 1.8;
      // Saturación: la carga da brillo y aspereza
      const drive = 0.8 + 0.9 * load;
      const s = Math.tanh((0.35 * y + res + air) * drive) / Math.tanh(drive);
      // Sin continua (la saturación la introduce): solo pasa lo audible
      const z = this.tone.run(s);
      this.dcOut += (z - this.dcOut) * 0.003;
      out[n] = (z - this.dcOut) * (0.32 + 0.27 * load + 0.18 * rel);
    }
  }
}
