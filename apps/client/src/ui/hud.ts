import type { Vehicle, Aids } from '@v10/physics';
import type { LapTimer } from '@v10/track';

export const fmtTime = (t: number | undefined | null) => {
  if (t === undefined || t === null || !Number.isFinite(t) || t <= 0) return '-:--.---';
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
};

const el = (html: string) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild as HTMLElement; };

/** HUD provisional de la fase 2: claro y legible; el diseño definitivo llega en la fase 6. */
export class Hud {
  readonly root: HTMLElement;
  private q = <T extends HTMLElement>(s: string) => this.root.querySelector(s) as T;
  private lights: HTMLElement[];
  private toastTimer = 0;

  constructor(parent: HTMLElement) {
    this.root = el(`
      <div class="hud">
        <div class="hud-lap">
          <div class="row"><span>Vuelta <b class="lapn">0</b></span><span class="valid"></span></div>
          <div class="big mono cur">-:--.---</div>
          <div class="sectors"><div></div><div></div><div></div></div>
          <div class="row"><span>Última</span><span class="mono last">-:--.---</span></div>
          <div class="row"><span>Mejor</span><span class="mono best">-:--.---</span></div>
        </div>
        <div class="hud-speed">
          <div class="rpm-lights">${Array.from({ length: 15 }, (_, i) => `<i class="${i < 5 ? 'g' : i < 10 ? 'r' : 'b'}"></i>`).join('')}</div>
          <div class="speed-row">
            <div><span class="speed-val mono">0</span><span class="speed-unit">km/h</span><div class="rpm-num mono">0 rpm</div></div>
            <div class="gear mono">N</div>
            <div class="pedals"><div class="bar t"><b></b></div><div class="bar b"><b></b></div><div class="rpm-num mono tyres"></div></div>
          </div>
          <div class="badges">
            <span class="badge abs">ABS</span><span class="badge tc">TC</span><span class="badge esc">ESC</span>
            <span class="badge gearb">AUTO</span><span class="badge line">TRAZADA</span><span class="badge drs">DRS</span>
          </div>
        </div>
        <div class="hud-help">
          <b>↑ ↓ ← →</b> / <b>WASD</b> conducir · <b>E/Q</b> marchas · <b>Espacio</b> DRS · <b>R</b> volver a pista<br/>
          <b>C</b> cámara · <b>T</b> telemetría · <b>1-5</b> ayudas · <b>Esc</b> pausa y teclas
        </div>
        <div class="toast"></div>
      </div>`);
    parent.appendChild(this.root);
    this.lights = Array.from(this.root.querySelectorAll('.rpm-lights i'));
  }

  toast(text: string, ms = 1400) {
    const t = this.q('.toast');
    t.textContent = text;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove('show'), ms);
  }

  update(car: Vehicle, timer: LapTimer, time: number, aids: Aids, line: boolean, drsAvailable: boolean) {
    const t = car.telemetry;
    this.q('.speed-val').textContent = String(Math.round(Math.abs(t.speed) * 3.6));
    this.q('.gear').textContent = t.gear < 0 ? 'R' : t.gear === 0 ? 'N' : String(t.gear);
    this.q('.rpm-num').textContent = `${Math.round(t.rpm).toLocaleString('es-ES')} rpm`;
    const frac = (t.rpm - 11000) / (18800 - 11000);
    const nOn = Math.max(0, Math.min(15, Math.ceil(frac * 15)));
    this.lights.forEach((l, i) => l.classList.toggle('on', i < nOn));
    this.q('.rpm-lights').classList.toggle('limit', t.rpm > 18700);
    (this.q('.bar.t > b')).style.width = `${t.throttleEff * 100}%`;
    (this.q('.bar.b > b')).style.width = `${t.brake * 100}%`;
    const tmp = car.wheels.map((w) => Math.round(w.temp));
    this.q('.tyres').textContent = `${tmp[0]}° ${tmp[1]}° · ${tmp[2]}° ${tmp[3]}°`;
    const badge = (cls: string, on: boolean, act = false) => { const b = this.q('.' + cls); b.classList.toggle('on', on); b.classList.toggle('act', act); };
    badge('abs', aids.abs, t.abs); badge('tc', aids.tc, t.tc); badge('esc', aids.esc, t.esc);
    badge('gearb', aids.autoShift); badge('line', line);
    const d = this.q('.drs'); d.classList.toggle('on', car.drsPos > 0.5); d.style.opacity = drsAvailable || car.drsPos > 0 ? '1' : '0.35';
    this.q('.lapn').textContent = String(timer.lap + 1);
    this.q('.cur').textContent = fmtTime(timer.current(time));
    this.q('.cur').classList.toggle('invalid', !timer.valid);
    this.q('.valid').textContent = timer.valid ? '' : 'VUELTA ANULADA';
    this.q('.valid').className = 'valid' + (timer.valid ? '' : ' invalid');
    this.q('.last').textContent = fmtTime(timer.last?.time);
    this.q('.best').textContent = fmtTime(timer.best?.time);
    const secs = this.root.querySelectorAll('.sectors div');
    secs.forEach((s, i) => (s.className = timer.sectorColors[i] ?? 'none'));
  }
}
