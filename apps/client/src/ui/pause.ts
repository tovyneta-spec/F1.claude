import { ACTION_LABELS, keyLabel, type Action, type Input } from '../core/input';
import type { Aids, Vehicle } from '@v10/physics';
import type { CompoundId } from '../../../../config/car.config';

import { randomRoomCode, ROOM_CODE_RE, type AidRules } from '@v10/shared';
import type { Settings } from '../core/settings';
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

/** Pausa y ajustes: gráficos, sonido, ayudas, neumáticos y teclas. */
export class PauseMenu {
  readonly root: HTMLElement;
  visible = false;
  private waiting: Action | null = null;

  constructor(parent: HTMLElement, private input: Input, private car: Vehicle, private settings: Settings, private quality: Quality, private onChange: () => void, private room: string | null = null, private online: { leave(): void; finishRace: (() => void) | null; rules(): AidRules | null } | null = null) {
    this.root = document.createElement('div');
    this.root.className = 'overlay';
    parent.appendChild(this.root);
    this.render();
  }

  toggle() { this.visible = !this.visible; this.root.classList.toggle('show', this.visible); if (this.visible) this.render(); }

  render() {
    const aids = this.settings.aids, rules = this.online?.rules() ?? null;
    const sw = (id: string, on: boolean) => (rules && id in rules && !rules[id as keyof AidRules]
      ? '<span style="color:var(--dim)">No permitida en esta sala</span>'
      : `<button class="switch ${on ? 'on' : ''}" data-aid="${id}"></button>`);
    const actions = Object.keys(ACTION_LABELS) as Action[];
    this.root.innerHTML = `
      <div class="panel">
        <h2>${this.room ? 'Ajustes' : 'Pausa'}</h2>
        <h4>Online</h4>
        ${this.room
          ? `<div class="opt">Sala <b class="mono">${this.room}</b><span class="keys"><button class="btn copy">Copiar enlace</button>${this.online?.finishRace ? '<button class="btn finish">Terminar carrera</button>' : ''}<button class="btn leave">Salir</button></span></div>`
          : `<div class="opt">Correr con amigos<span class="keys"><button class="btn create">Crear sala</button><input class="btn code" maxlength="5" placeholder="CÓDIGO" style="width:80px;text-transform:uppercase"><button class="btn join">Entrar</button></span></div>`}
        <h4>Gráficos</h4>
        <div class="opt">Calidad <span class="keys"><select class="btn quality">
          ${([['auto', `Automática (${this.settings.quality === 'auto' ? this.quality : this.settings.autoQuality ?? 'detectar'})`], ['alta', 'Alta'], ['media', 'Media'], ['baja', 'Baja']]).map(([v, n]) => `<option value="${v}" ${this.settings.quality === v ? 'selected' : ''}>${n}</option>`).join('')}
          </select></span></div>
        <div class="opt">Resolución dinámica ${sw('dynamicRes', this.settings.dynamicRes)}</div>
        <div class="opt">Prueba de rendimiento (45 s) <button class="btn bench-run">Medir FPS</button></div>
        <h4>Sonido</h4>
        ${([['master', 'General'], ['engine', 'Motores'], ['effects', 'Efectos']] as const).map(([k, n]) => `<div class="opt">${n} <input type="range" min="0" max="1" step="0.05" value="${this.settings.volumes[k]}" data-vol="${k}"></div>`).join('')}
        <h4>Ayudas</h4>
        <div class="opt">ABS ${sw('abs', aids.abs)}</div>
        <div class="opt">Control de tracción ${sw('tc', aids.tc)}</div>
        <div class="opt">Control de estabilidad ${sw('esc', aids.esc)}</div>
        <div class="opt">Cambio automático ${sw('autoShift', aids.autoShift)}</div>
        <div class="opt">Trazada con color de frenada ${sw('line', this.settings.line)}</div>
        ${this.room ? '' : `<div class="opt">Fantasma de tu mejor vuelta ${sw('ghost', this.settings.ghost)}</div>`}
        <h4>Neumáticos</h4>
        <div class="opt">Compuesto
          <select class="btn compound">
            ${(['soft', 'medium', 'hard'] as CompoundId[]).map((c) => `<option value="${c}" ${this.car.compound === c ? 'selected' : ''}>${{ soft: 'Blando', medium: 'Medio', hard: 'Duro' }[c]}</option>`).join('')}
          </select></div>
        <h4>Teclas <button class="btn reset-keys" style="float:right">Restaurar</button></h4>
        ${actions.map((a) => `<div class="opt">${ACTION_LABELS[a]}<span class="keys">${this.input.keys[a].map((k, i) => `<span class="kbd ${this.waiting === a && i === 0 ? 'wait' : ''}" data-act="${a}">${this.waiting === a && i === 0 ? 'Pulsa…' : keyLabel(k)}</span>`).join('')}</span></div>`).join('')}
        <div style="margin-top:18px;text-align:right"><button class="btn close">Continuar (Esc)</button></div>
      </div>`;
    this.root.querySelectorAll<HTMLButtonElement>('[data-aid]').forEach((b) => b.addEventListener('click', () => {
      const id = b.dataset.aid!;
      if (id === 'line' || id === 'ghost' || id === 'dynamicRes') this.settings[id] = !this.settings[id];
      else (aids as unknown as Record<string, boolean>)[id] = !(aids as unknown as Record<string, boolean>)[id as keyof Aids];
      this.onChange();
      this.render();
    }));
    this.root.querySelectorAll<HTMLInputElement>('[data-vol]').forEach((r) => r.addEventListener('input', () => {
      this.settings.volumes[r.dataset.vol as keyof Settings['volumes']] = Number(r.value);
      this.onChange();
    }));
    this.root.querySelector('.quality')!.addEventListener('change', (e) => {
      this.settings.quality = (e.target as HTMLSelectElement).value as Settings['quality'];
      this.settings.autoQuality = null;
      this.onChange();
      reloadWith({ calidad: null });
    });
    this.root.querySelector('.bench-run')!.addEventListener('click', () => reloadWith({ bench: '1' }));
    const q = <T extends HTMLElement>(sel: string) => this.root.querySelector<T>(sel);
    q('.create')?.addEventListener('click', () => goToRoom(randomRoomCode()));
    q('.join')?.addEventListener('click', () => {
      const code = (q<HTMLInputElement>('.code')!.value || '').trim().toUpperCase();
      if (ROOM_CODE_RE.test(code)) goToRoom(code);
    });
    q('.leave')?.addEventListener('click', () => this.online!.leave());
    q('.finish')?.addEventListener('click', () => { this.online!.finishRace!(); this.toggle(); });
    q('.copy')?.addEventListener('click', (e) => {
      navigator.clipboard?.writeText(location.href).then(() => { (e.target as HTMLElement).textContent = 'Copiado'; });
    });
    this.root.querySelector<HTMLSelectElement>('.compound')!.addEventListener('change', (e) => {
      this.car.compound = (e.target as HTMLSelectElement).value as CompoundId;
      this.onChange();
    });
    this.root.querySelectorAll<HTMLElement>('[data-act]').forEach((k) => k.addEventListener('click', () => {
      const a = k.dataset.act as Action;
      this.waiting = a;
      this.render();
      this.input.rebind(a, () => { this.waiting = null; this.onChange(); this.render(); });
    }));
    this.root.querySelector('.reset-keys')!.addEventListener('click', () => { this.input.resetDefaults(); this.onChange(); this.render(); });
    this.root.querySelector('.close')!.addEventListener('click', () => this.toggle());
  }
}
