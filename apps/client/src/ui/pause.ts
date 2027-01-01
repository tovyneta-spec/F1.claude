import { ACTION_LABELS, keyLabel, type Action, type Input } from '../core/input';
import type { Aids, Vehicle } from '@v10/physics';
import type { CompoundId } from '../../../../config/car.config';

import type { AidRules } from '@v10/shared';
import type { Level, Settings } from '../core/settings';
import type { Quality } from '../render/environment';

export const NAME_KEY = 'v10club.name.v1';

/** Recarga con parámetros cambiados (null los quita). */
export function reloadWith(p: Record<string, string | null>) {
  const u = new URL(location.href);
  for (const [k, v] of Object.entries(p)) if (v === null) u.searchParams.delete(k); else u.searchParams.set(k, v);
  history.replaceState(null, '', u);
  location.reload();
}

/** Entra en una sala (o sale con null): cambia la dirección y recarga. */
export function goToRoom(code: string | null) {
  location.hash = code ? `#/sala/${code}` : '';
  location.reload();
}

type Tab = 'ayudas' | 'graficos' | 'sonido' | 'teclas';
const TABS: [Tab, string][] = [['ayudas', 'Conducción'], ['graficos', 'Gráficos'], ['sonido', 'Sonido'], ['teclas', 'Teclas']];
const AID_ROWS: [keyof Aids, string][] = [['abs', 'ABS'], ['tc', 'Control de tracción'], ['esc', 'Control de estabilidad'], ['autoShift', 'Cambio automático']];
const COMPOUNDS: [CompoundId, string][] = [['soft', 'Blando'], ['medium', 'Medio'], ['hard', 'Duro']];

export interface PauseActions {
  /** En una sala: salir, terminar la carrera (solo el anfitrión) y ayudas permitidas. */
  online: { leave(): void; finishRace: (() => void) | null; rules(): AidRules | null } | null;
  /** En contrarreloj: vuelta lanzada y vuelta al menú. */
  restart(): void;
  toMenu: (() => void) | null;
  /** ¿Se ha abierto desde el menú principal? */
  fromMenu(): boolean;
}

/** Pausa y ajustes: conducción, gráficos, sonido y teclas. */
export class PauseMenu {
  readonly root: HTMLElement;
  visible = false;
  private tab: Tab = 'ayudas';
  private waiting: Action | null = null;

  /** Procedencia del trazado (los bordes de las provincias piden citar al IGN). */
  credit = '';
  constructor(parent: HTMLElement, private input: Input, private car: Vehicle, private settings: Settings, private quality: Quality, private onChange: () => void, private room: string | null, private actions: PauseActions) {
    this.root = document.createElement('div');
    this.root.className = 'lobby settings';
    parent.appendChild(this.root);
  }

  toggle() { this.visible = !this.visible; this.root.classList.toggle('show', this.visible); this.waiting = null; if (this.visible) { this.tab = 'ayudas'; this.render(); } }

  render() {
    const { online, toMenu } = this.actions, fromMenu = this.actions.fromMenu();
    this.root.innerHTML = `
      <div class="box">
        <header><div>${this.room ? `<div class="cap">Sala ${this.room}</div>` : this.credit ? `<div class="cap">${this.credit}</div>` : ''}<div class="code">${this.room || fromMenu ? 'Ajustes' : 'Pausa'}</div></div><span class="msg"></span>
          ${this.room ? '<button class="act ghost copy">Copiar enlace</button>' : ''}</header>
        <div class="split">
          <nav>${TABS.map(([t, n]) => `<button data-tab="${t}" class="${t === this.tab ? 'on' : ''}">${n}</button>`).join('')}</nav>
          <div class="pane">${this.pane()}</div>
        </div>
        <footer>
          ${online ? '<button class="act ghost leave">Salir de la sala</button>' : ''}${online?.finishRace ? '<button class="act ghost finish">Terminar carrera</button>' : ''}
          ${!fromMenu && toMenu ? '<button class="act ghost tomenu">Menú principal</button>' : ''}${!this.room && !fromMenu ? '<button class="act ghost restart">Vuelta lanzada</button>' : ''}
          <span class="hint"></span><button class="act main close">${fromMenu ? 'Volver' : 'Continuar'}</button>
        </footer>
      </div>`;
    this.wire();
  }

  private pane(): string {
    const s = this.settings, rules = this.actions.online?.rules() ?? null;
    const row = (label: string, control: string) => `<div class="row"><span>${label}</span>${control}</div>`;
    const sw = (id: string, on: boolean) => (rules && id in rules && !rules[id as keyof AidRules]
      ? '<em>No permitida en esta sala</em>'
      : `<button class="tog ${on ? 'on' : ''}" data-aid="${id}">${on ? 'Sí' : 'No'}</button>`);
    const pick = (name: string, opts: [string, string][], value: string) => `<span class="pick">${opts.map(([v, n]) => `<button data-${name}="${v}" class="${v === value ? 'on' : ''}">${n}</button>`).join('')}</span>`;
    switch (this.tab) {
      case 'ayudas': return row('Nivel', pick('level', [['principiante', 'Principiante'], ['experto', 'Experto']], s.level))
        + (s.level === 'principiante' && rules?.beginner !== false
          ? '<p>Principiante: el coche frena solo antes de las curvas, te ayuda a no salirte y vuelve a la pista si se atasca. El resto de ayudas y la trazada están siempre puestas.</p>'
          : (s.level === 'principiante' ? '<p>Esta sala no permite el modo principiante.</p>' : '') + AID_ROWS.map(([k, n]) => row(n, sw(k, s.aids[k]))).join('') + row('Trazada con color de frenada', sw('line', s.line)))
        + (this.room ? '' : row('Fantasma de tu mejor vuelta', sw('ghost', s.ghost))) + (this.room ? row('Conexión directa entre jugadores', sw('direct', s.direct)) + '<p>Menos retraso con los rivales. Los jugadores de la sala pueden ver tu dirección IP.</p>' : '') + row('Neumáticos', pick('compound', COMPOUNDS, this.car.compound));
      case 'graficos': {
        const auto = s.quality === 'auto' ? this.quality : s.autoQuality;
        return row('Calidad', pick('quality', [['auto', 'Automática'], ['alta', 'Alta'], ['media', 'Media'], ['baja', 'Baja']], s.quality)) + (s.quality === 'auto' && auto ? `<p>En este equipo, la automática usa la ${auto}.</p>` : '')
          + row('Resolución dinámica', sw('dynamicRes', s.dynamicRes)) + (this.quality === 'baja' ? '' : row('Desenfoque de movimiento', sw('motionBlur', s.motionBlur))) + (this.room ? '' : row('Prueba de rendimiento, 45 s', '<button class="act bench-run">Medir FPS</button>'))
          + '<p>Al cambiar la calidad se recarga el juego.</p>';
      }
      case 'sonido': return ([['master', 'General'], ['engine', 'Motores'], ['effects', 'Efectos']] as const).map(([k, n]) => row(n, `<input type="range" min="0" max="1" step="0.05" value="${s.volumes[k]}" data-vol="${k}" aria-label="${n}">`)).join('');
      case 'teclas': return `<div class="keygrid">${(Object.keys(ACTION_LABELS) as Action[]).map((a) => row(ACTION_LABELS[a], `<span class="keys">${this.input.keys[a].map((k, i) => `<button class="kbd ${this.waiting === a && i === 0 ? 'wait' : ''}" data-act="${a}">${this.waiting === a && i === 0 ? 'Pulsa…' : keyLabel(k)}</button>`).join('')}</span>`)).join('')}</div><button class="act ghost reset-keys">Restaurar teclas</button>`;
    }
  }

  private wire() {
    const q = <T extends HTMLElement>(sel: string) => this.root.querySelector<T>(sel);
    const all = (sel: string, f: (e: HTMLElement) => void) => this.root.querySelectorAll<HTMLElement>(sel).forEach((e) => e.addEventListener('click', () => f(e)));
    const changed = () => { this.onChange(); this.render(); };
    all('[data-tab]', (e) => { this.tab = e.dataset.tab as Tab; this.waiting = null; this.render(); });
    all('[data-aid]', (e) => {
      const id = e.dataset.aid!;
      if (id === 'line' || id === 'ghost' || id === 'dynamicRes' || id === 'motionBlur' || id === 'direct') this.settings[id] = !this.settings[id];
      else this.settings.aids[id as keyof Aids] = !this.settings.aids[id as keyof Aids];
      changed();
    });
    all('[data-level]', (e) => { this.settings.level = e.dataset.level as Level; changed(); });
    all('[data-compound]', (e) => { this.car.compound = e.dataset.compound as CompoundId; changed(); });
    all('[data-quality]', (e) => {
      this.settings.quality = e.dataset.quality as Settings['quality'];
      this.settings.autoQuality = null;
      this.onChange();
      reloadWith({ calidad: null });
    });
    all('[data-act]', (e) => {
      const a = e.dataset.act as Action;
      this.waiting = a;
      this.render();
      this.input.rebind(a, () => { this.waiting = null; changed(); });
    });
    this.root.querySelectorAll<HTMLInputElement>('[data-vol]').forEach((r) => r.addEventListener('input', () => { this.settings.volumes[r.dataset.vol as keyof Settings['volumes']] = Number(r.value); this.onChange(); }));
    q('.bench-run')?.addEventListener('click', () => reloadWith({ bench: '1' }));
    q('.reset-keys')?.addEventListener('click', () => { this.input.resetDefaults(); changed(); });
    q('.leave')?.addEventListener('click', () => this.actions.online!.leave());
    q('.finish')?.addEventListener('click', () => { this.actions.online!.finishRace!(); this.toggle(); });
    q('.copy')?.addEventListener('click', () => {
      const done = (ok: boolean) => { q('.msg')!.textContent = ok ? 'Enlace copiado' : location.href; };
      if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(() => done(true), () => done(false)); else done(false);
    });
    q('.tomenu')?.addEventListener('click', () => { this.toggle(); this.actions.toMenu!(); });
    q('.restart')?.addEventListener('click', () => { this.toggle(); this.actions.restart(); });
    q('.close')!.addEventListener('click', () => this.toggle());
  }
}
