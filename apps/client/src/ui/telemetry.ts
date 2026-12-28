import type { Vehicle } from '@v10/physics';
import { bench } from '@v10/physics';

interface Channel { name: string; color: string; min: number; max: number; get: (c: Vehicle) => number }

const CHANNELS: Channel[][] = [
  [
    { name: 'Velocidad km/h', color: '#eef1f6', min: 0, max: 360, get: (c) => Math.abs(c.telemetry.speed) * 3.6 },
    { name: 'rpm/50', color: '#38bdf8', min: 0, max: 400, get: (c) => c.telemetry.rpm / 50 },
  ],
  [
    { name: 'Acelerador', color: '#22c55e', min: 0, max: 1, get: (c) => c.telemetry.throttleEff },
    { name: 'Freno', color: '#ff3b30', min: 0, max: 1, get: (c) => c.telemetry.brake },
    { name: 'Dirección', color: '#facc15', min: -1, max: 1, get: (c) => c.telemetry.steer / c.cfg.steering.maxAngle },
  ],
  [
    { name: 'g lat', color: '#a855f7', min: -5.5, max: 5.5, get: (c) => c.telemetry.gLat },
    { name: 'g long', color: '#f97316', min: -5.5, max: 5.5, get: (c) => c.telemetry.gLong },
  ],
  [
    { name: 'κ DI', color: '#60a5fa', min: -0.4, max: 0.4, get: (c) => c.wheels[0].slipRatio },
    { name: 'κ DD', color: '#93c5fd', min: -0.4, max: 0.4, get: (c) => c.wheels[1].slipRatio },
    { name: 'κ TI', color: '#f472b6', min: -0.4, max: 0.4, get: (c) => c.wheels[2].slipRatio },
    { name: 'κ TD', color: '#fbcfe8', min: -0.4, max: 0.4, get: (c) => c.wheels[3].slipRatio },
  ],
  [
    { name: 'α del. °', color: '#60a5fa', min: -15, max: 15, get: (c) => ((c.wheels[0].slipAngle + c.wheels[1].slipAngle) / 2) * 57.3 },
    { name: 'α tras. °', color: '#f472b6', min: -15, max: 15, get: (c) => ((c.wheels[2].slipAngle + c.wheels[3].slipAngle) / 2) * 57.3 },
  ],
];

const HISTORY = 1200; // 10 s a 120 Hz

/** Panel de telemetría: gráficas de 10 s, diagrama g-g, ruedas, CSV y banco de pruebas. */
export class Telemetry {
  readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly gg: HTMLCanvasElement;
  private readonly table: HTMLTableElement;
  private readonly data: Float32Array[];
  private head = 0;
  private count = 0;
  private recording: string[] | null = null;
  visible = false;

  constructor(parent: HTMLElement, private car: Vehicle) {
    this.root = document.createElement('div');
    this.root.className = 'tele';
    this.root.innerHTML = `
      <h3><span>Telemetría</span><span>
        <button class="btn rec">● Grabar CSV</button>
        <button class="btn run">Banco de pruebas</button></span></h3>
      <canvas class="graphs" width="1200" height="560"></canvas>
      <div class="grid"><table class="wheels"></table><canvas class="ggc" width="320" height="320"></canvas></div>
      <div class="bench"></div>`;
    parent.appendChild(this.root);
    this.canvas = this.root.querySelector('.graphs')!;
    this.gg = this.root.querySelector('.ggc')!;
    this.table = this.root.querySelector('.wheels')!;
    const n = CHANNELS.flat().length;
    this.data = Array.from({ length: n }, () => new Float32Array(HISTORY));
    this.root.querySelector('.rec')!.addEventListener('click', (e) => this.toggleRecord(e.target as HTMLButtonElement));
    this.root.querySelector('.run')!.addEventListener('click', () => this.runBench());
  }

  toggle() { this.visible = !this.visible; this.root.classList.toggle('show', this.visible); }

  /** Registrar una muestra por paso de física. */
  sample() {
    const flat = CHANNELS.flat();
    for (let k = 0; k < flat.length; k++) this.data[k][this.head] = flat[k].get(this.car);
    this.head = (this.head + 1) % HISTORY;
    this.count = Math.min(HISTORY, this.count + 1);
    if (this.recording) {
      const c = this.car, t = c.telemetry, w = c.wheels;
      this.recording.push([c.time.toFixed(4), (t.speed * 3.6).toFixed(2), t.rpm.toFixed(0), t.gear, t.throttle.toFixed(3), t.throttleEff.toFixed(3), t.brake.toFixed(3), t.steer.toFixed(4),
        t.gLat.toFixed(3), t.gLong.toFixed(3), ...w.map((x) => x.load.toFixed(0)), ...w.map((x) => x.slipRatio.toFixed(4)), ...w.map((x) => x.slipAngle.toFixed(4)), ...w.map((x) => x.temp.toFixed(1)),
        c.pos.x.toFixed(2), c.pos.y.toFixed(2), c.pos.z.toFixed(2)].join(','));
    }
  }

  private toggleRecord(btn: HTMLButtonElement) {
    if (!this.recording) {
      this.recording = ['t,kmh,rpm,gear,throttle,throttle_eff,brake,steer_rad,g_lat,g_long,Fz_FL,Fz_FR,Fz_RL,Fz_RR,k_FL,k_FR,k_RL,k_RR,a_FL,a_FR,a_RL,a_RR,T_FL,T_FR,T_RL,T_RR,x,y,z'];
      btn.textContent = '■ Detener y descargar';
    } else {
      const blob = new Blob([this.recording.join('\n')], { type: 'text/csv' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `telemetria-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
      a.click();
      this.recording = null;
      btn.textContent = '● Grabar CSV';
    }
  }

  private runBench() {
    const out = this.root.querySelector('.bench')!;
    out.textContent = 'Ejecutando maniobras con el piloto ideal…';
    setTimeout(() => {
      const l = bench.launch();
      const rows: [string, number, string, number, number][] = [
        ['0-100 km/h (s)', l.t100, '2,5', 2.25, 2.75],
        ['0-200 km/h (s)', l.t200, '4,8', 4.32, 5.28],
        ['Punta sin DRS (km/h)', bench.topSpeed(false), '340', 306, 374],
        ['Frenada 200-0 (m)', bench.braking(200).distance, '65', 58.5, 71.5],
        ['Curva lenta R25 (g)', bench.skidpad(25).latG, '2', 1.8, 2.2],
        ['Curva rápida R150 (g)', bench.skidpad(150).latG, '4-5', 3.6, 5.5],
      ];
      out.innerHTML = `<table>${rows.map(([n, v, tgt, lo, hi]) => `<tr><td>${n}</td><td class="mono ${v >= lo && v <= hi ? 'ok' : 'ko'}">${v.toFixed(2)}</td><td>objetivo ${tgt}</td></tr>`).join('')}</table>`;
    }, 30);
  }

  draw() {
    if (!this.visible) return;
    const ctx = this.canvas.getContext('2d')!;
    const W = this.canvas.width, H = this.canvas.height;
    ctx.clearRect(0, 0, W, H);
    const rows = CHANNELS.length, rh = H / rows;
    let k = 0;
    ctx.font = '20px ui-sans-serif, system-ui';
    CHANNELS.forEach((group, r) => {
      const y0 = r * rh;
      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath(); ctx.moveTo(0, y0 + rh); ctx.lineTo(W, y0 + rh); ctx.stroke();
      let lx = 10;
      for (const ch of group) {
        const d = this.data[k++];
        ctx.strokeStyle = ch.color; ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < this.count; i++) {
          const idx = (this.head - this.count + i + HISTORY) % HISTORY;
          const x = ((i + HISTORY - this.count) / (HISTORY - 1)) * W;
          const y = y0 + rh - ((d[idx] - ch.min) / (ch.max - ch.min)) * (rh - 6) - 3;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
        const last = d[(this.head - 1 + HISTORY) % HISTORY];
        ctx.fillStyle = ch.color;
        const label = `${ch.name} ${last.toFixed(Math.abs(ch.max) <= 1.5 ? 2 : 1)}`;
        ctx.fillText(label, lx, y0 + 22);
        lx += ctx.measureText(label).width + 22;
      }
    });
    // Diagrama g-g
    const g = this.gg.getContext('2d')!;
    const S = this.gg.width, c = S / 2, sc = c / 5.5;
    g.clearRect(0, 0, S, S);
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    for (const r of [1, 2, 3, 4, 5]) { g.beginPath(); g.arc(c, c, r * sc, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = 'rgba(168,85,247,0.35)';
    const gl = this.data[5], gn = this.data[6];
    for (let i = 0; i < this.count; i += 3) {
      const idx = (this.head - this.count + i + HISTORY) % HISTORY;
      g.fillRect(c - gl[idx] * sc - 1.5, c - gn[idx] * sc - 1.5, 3, 3);
    }
    const t = this.car.telemetry;
    g.fillStyle = '#fff'; g.beginPath(); g.arc(c - t.gLat * sc, c - t.gLong * sc, 6, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#9aa3b2'; g.font = '18px ui-sans-serif'; g.fillText('g-g', 10, 24);
    // Tabla por rueda
    const w = this.car.wheels;
    const row = (name: string, f: (i: number) => string) => `<tr><td>${name}</td>${[0, 1, 2, 3].map((i) => `<td class="mono">${f(i)}</td>`).join('')}</tr>`;
    this.table.innerHTML = `<tr><td></td><td>DI</td><td>DD</td><td>TI</td><td>TD</td></tr>` +
      row('Carga N', (i) => w[i].load.toFixed(0)) +
      row('Fx N', (i) => w[i].fx.toFixed(0)) +
      row('Fy N', (i) => w[i].fy.toFixed(0)) +
      row('Uso agarre', (i) => (w[i].fmax > 0 ? (Math.hypot(w[i].fx, w[i].fy) / w[i].fmax) * 100 : 0).toFixed(0) + ' %') +
      row('Temp °C', (i) => w[i].temp.toFixed(0)) +
      row('Desgaste', (i) => (w[i].wear * 100).toFixed(1) + ' %') +
      row('Superficie', (i) => ({ asphalt: 'asfalto', curb: 'piano', grass: 'hierba', gravel: 'grava' })[w[i].material]) +
      `<tr><td>Aero</td><td colspan="4" class="mono">carga ${(this.car.telemetry.downforce / 1000).toFixed(1)} kN · resistencia ${(this.car.telemetry.drag / 1000).toFixed(1)} kN · DRS ${(this.car.drsPos * 100).toFixed(0)} %</td></tr>`;
  }
}
