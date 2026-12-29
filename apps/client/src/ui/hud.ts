import type { Vehicle, Aids } from '@v10/physics';
import type { LapRecord, LapTimer, Track } from '@v10/track';
import { keyLabel, type Action, type Input } from '../core/input';
import { Minimap, type MapDot } from './minimap';

export const fmtTime = (t: number | undefined | null) => {
  if (t === undefined || t === null || !Number.isFinite(t) || t <= 0) return '-:--.---';
  const ms = Math.round(t * 1000), m = Math.floor(ms / 60000);
  return `${m}:${((ms - m * 60000) / 1000).toFixed(3).padStart(6, '0')}`;
};
export const fmtDelta = (d: number, digits = 3) => `${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(digits)}`;

export type BannerKind = 'info' | 'warn' | 'record';

const SEGS = 24, CX = 110, CY = 106;
const polar = (r: number, deg: number) => { const a = ((deg - 90) * Math.PI) / 180; return `${(CX + r * Math.cos(a)).toFixed(2)} ${(CY + r * Math.sin(a)).toFixed(2)}`; };
const arc = (r: number, a: number, b: number) => `M ${polar(r, a)} A ${r} ${r} 0 0 ${b > a ? 1 : 0} ${polar(r, b)}`;

/** Color de la goma por temperatura: azul fría, verde en su punto, amarilla y roja pasada. */
export function tyreColor(t: number): string {
  const stops: [number, number[]][] = [[50, [56, 132, 255]], [80, [43, 214, 115]], [108, [43, 214, 115]], [122, [255, 210, 62]], [140, [255, 68, 56]]];
  let k = 0;
  while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
  const [t0, a] = stops[k], [t1, b] = stops[k + 1], u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * u)).join(',')})`;
}

const COMPOUND = { soft: ['Blando', '#ff5a4f'], medium: ['Medio', '#ffd23e'], hard: ['Duro', '#f2f4f8'] } as const;

/** HUD de retransmisión: cuadro con arco de RPM, tiempos, delta, minimapa y avisos. */
export class Hud {
  readonly root = document.createElement('div');
  private readonly els = new Map<string, HTMLElement>();
  private readonly shown = new Map<string, string>();
  private readonly segs: SVGElement[];
  private readonly tyres: { fill: HTMLElement; txt: HTMLElement }[];
  private readonly secs: HTMLElement[];
  private readonly map: Minimap;
  private toastTimer = 0;
  private lapsShown = -1;
  private helpLeft = 14;

  constructor(parent: HTMLElement, track: Track, private input: Input, private solo: boolean) {
    const seg = Array.from({ length: SEGS }, (_, i) => { const a = -118 + (i * 236) / SEGS; return `<path class="seg ${i < 11 ? 'g' : i < 19 ? 'r' : 'b'}" d="${arc(96, a + 0.8, a + 236 / SEGS - 0.8)}"/>`; }).join('');
    this.root.className = 'hud';
    this.root.innerHTML = `
      ${solo ? '<div class="laps card"><div class="title cap">Contrarreloj</div><div class="list"></div></div>' : ''}
      <div class="delta card"><b></b><div class="track"><i></i></div></div>
      <div class="timing card">
        <div class="head"><span class="cap lapn"></span><span class="cap state"></span></div>
        <div class="cur"></div>
        <div class="secs"><div></div><div></div><div></div></div>
        <div class="row"><span class="cap">Última</span><span class="last"></span></div>
        <div class="row"><span class="cap">Mejor</span><span class="best"></span></div>
      </div>
      <div class="coach">El coche está frenando por ti</div>
      <div class="dash">
        <div class="left"><div class="drs">DRS</div><div class="aids"><span class="abs">ABS</span><span class="tc">TC</span><span class="esc">ESC</span><span class="auto">AUTO</span></div></div>
        <svg viewBox="0 0 220 206">
          <circle class="face" cx="${CX}" cy="${CY}" r="88"/>${seg}
          <path class="ped bg" d="${arc(82, -112, -30)}"/><path class="ped bg" d="${arc(82, 112, 30)}"/>
          <path class="ped b" pathLength="1" d="${arc(82, -112, -30)}"/><path class="ped t" pathLength="1" d="${arc(82, 112, 30)}"/>
          <text class="gear" x="${CX}" y="${CY + 6}">N</text><text class="kmh" x="${CX}" y="${CY + 48}">0</text><text class="unit" x="${CX}" y="${CY + 65}">KM/H</text>
        </svg>
        <div class="right"><div class="tyres">${'<div class="tyre"><i></i><b></b></div>'.repeat(4)}</div><div class="compound"></div></div>
      </div>
      <div class="hud-help card"></div>
      <div class="banner"><span></span></div>`;
    parent.appendChild(this.root);
    this.map = new Minimap(track);
    this.root.appendChild(this.map.canvas);
    this.segs = Array.from(this.root.querySelectorAll<SVGElement>('.seg'));
    this.tyres = Array.from(this.root.querySelectorAll<HTMLElement>('.tyre')).map((t) => ({ fill: t.querySelector('i')!, txt: t.querySelector('b')! }));
    this.secs = Array.from(this.root.querySelectorAll<HTMLElement>('.secs div'));
    this.refreshHelp();
  }

  private q(sel: string): HTMLElement {
    let e = this.els.get(sel);
    if (!e) { e = this.root.querySelector<HTMLElement>(sel)!; this.els.set(sel, e); }
    return e;
  }
  /** Escribe solo si cambia: el HUD no debe costar nada por fotograma. */
  private text(sel: string, v: string) { if (this.shown.get(sel) !== v) { this.shown.set(sel, v); this.q(sel).textContent = v; } }
  private attr(sel: string, name: string, v: string) { const k = sel + '@' + name; if (this.shown.get(k) !== v) { this.shown.set(k, v); this.q(sel).setAttribute(name, v); } }

  /** Ayuda de teclas con las teclas configuradas; desaparece tras unos segundos conduciendo. */
  refreshHelp() {
    const k = (a: Action) => `<b>${keyLabel(this.input.keys[a][0] ?? '–')}</b>`;
    this.q('.hud-help').innerHTML = `${k('throttle')} ${k('brake')} ${k('left')} ${k('right')} conducir · ${k('drs')} DRS · ${k('shiftDown')}/${k('shiftUp')} marchas<br>${k('reset')} volver a pista · ${this.solo ? `${k('restart')} reiniciar vuelta · ` : ''}${k('camera')} cámara<br>${k('pause')} pausa y ajustes`;
    this.helpLeft = 14;
  }

  toast(text: string, ms = 1400, kind: BannerKind = 'info') {
    const b = this.q('.banner');
    b.firstElementChild!.textContent = text;
    b.className = `banner show ${kind}`;
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => b.classList.remove('show'), ms);
  }

  /** Aviso de frenada automática (modo principiante). */
  coach(on: boolean) { this.attr('.coach', 'class', on ? 'coach show' : 'coach'); }

  update(dt: number, car: Vehicle, timer: LapTimer, time: number, aids: Aids, drsAvailable: boolean, delta: number | null, dots: MapDot[], raceLap: string | null = null) {
    const t = car.telemetry;
    this.text('.kmh', String(Math.round(Math.abs(t.speed) * 3.6)));
    this.text('.gear', t.gear < 0 ? 'R' : t.gear === 0 ? 'N' : String(t.gear));
    const on = Math.max(0, Math.min(SEGS, Math.ceil(((t.rpm - 6000) / (18700 - 6000)) * SEGS)));
    if (this.shown.get('segs') !== String(on)) { this.shown.set('segs', String(on)); this.segs.forEach((s, i) => s.classList.toggle('on', i < on)); }
    this.attr('.dash', 'class', t.rpm > 18600 ? 'dash limit' : 'dash');
    this.attr('.ped.t', 'stroke-dasharray', `${t.throttleEff.toFixed(2)} 2`);
    this.attr('.ped.b', 'stroke-dasharray', `${t.brake.toFixed(2)} 2`);
    this.attr('.ped.t', 'opacity', t.throttleEff > 0.01 ? '1' : '0');
    this.attr('.ped.b', 'opacity', t.brake > 0.01 ? '1' : '0');
    this.attr('.drs', 'class', car.drsPos > 0.5 ? 'drs open' : drsAvailable ? 'drs ready' : 'drs');
    const aid = (c: string, v: boolean, act = false) => this.attr('.aids .' + c, 'class', `${c}${v ? ' on' : ''}${act ? ' act' : ''}`);
    aid('abs', aids.abs, t.abs); aid('tc', aids.tc, t.tc); aid('esc', aids.esc, t.esc); aid('auto', aids.autoShift);
    car.wheels.forEach((w, i) => {
      const v = `${Math.round(w.temp)}|${Math.round((1 - w.wear) * 50) * 2}`;
      if (this.shown.get('ty' + i) === v) return;
      this.shown.set('ty' + i, v);
      const T = this.tyres[i];
      T.txt.textContent = `${Math.round(w.temp)}°`;
      T.fill.style.background = tyreColor(w.temp);
      T.fill.style.height = `${Math.round((1 - w.wear) * 100)}%`; // baja con el desgaste
    });
    const [name, color] = COMPOUND[car.compound];
    this.text('.compound', name.toUpperCase());
    this.attr('.compound', 'style', `color:${color}`);

    // Tiempos
    const started = !Number.isNaN(timer.lapStart);
    this.text('.lapn', raceLap ?? (started ? `Vuelta ${timer.lap + 1}` : 'Vuelta de salida'));
    this.text('.state', !timer.valid ? 'Anulada' : timer.penalty ? `+${timer.penalty} s` : '');
    this.attr('.state', 'class', 'cap state inv');
    this.text('.cur', started ? fmtTime(timer.current(time)).slice(0, -2) : '-:--.-');
    this.attr('.cur', 'class', timer.valid ? 'cur' : 'cur inv');
    this.text('.last', fmtTime(timer.last?.time));
    this.text('.best', fmtTime(timer.best?.time));
    this.secs.forEach((s, i) => {
      const c = timer.sectorColors[i] ?? 'none', v = c === 'none' ? `S${i + 1}` : timer.currentSectors[i].toFixed(3);
      if (this.shown.get('s' + i) !== v + c) { this.shown.set('s' + i, v + c); s.textContent = v; s.className = c; }
    });
    if (delta === null) this.attr('.delta', 'class', 'delta card');
    else {
      this.attr('.delta', 'class', `delta card show ${delta < 0 ? 'down' : 'up'}`);
      this.text('.delta b', fmtDelta(delta, 2));
      this.attr('.delta i', 'style', `width:${(Math.min(1, Math.abs(delta) / 2) * 50).toFixed(1)}%`);
    }
    if (this.lapsShown !== timer.laps.length && this.root.querySelector('.laps')) this.renderLaps(timer);
    if (this.helpLeft > 0 && Math.abs(t.speed) > 15) { this.helpLeft -= dt; if (this.helpLeft <= 0) this.q('.hud-help').classList.add('off'); }
    else if (this.helpLeft > 0) this.q('.hud-help').classList.remove('off');
    this.map.draw(dots);
  }

  private renderLaps(timer: LapTimer) {
    this.lapsShown = timer.laps.length;
    const row = (l: LapRecord, n: number) => `<div class="lap ${!l.valid ? 'inv' : l === timer.best ? 'best' : ''}"><span>${n}</span><span>${fmtTime(l.time)}</span><span>${!l.valid ? 'anulada' : l.penalty ? `+${l.penalty} s` : ''}</span></div>`;
    this.q('.laps .list').innerHTML = timer.laps.map((l, i) => row(l, i + 1)).slice(-6).reverse().join('');
  }
}
