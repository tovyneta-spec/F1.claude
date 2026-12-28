import { ACTION_LABELS, keyLabel, type Action, type Input } from '../core/input';
import type { Aids, Vehicle } from '@v10/physics';
import type { CompoundId } from '../../../../config/car.config';

import { randomRoomCode, ROOM_CODE_RE } from '@v10/shared';

export interface PauseState { line: boolean }

export const NAME_KEY = 'v10club.name.v1';

/** Entra en una sala (o sale con null): cambia la dirección y recarga. */
export function goToRoom(code: string | null) {
  location.hash = code ? `#/sala/${code}` : '';
  location.reload();
}

/** Pausa provisional con ayudas, compuesto y teclas reconfigurables. */
export class PauseMenu {
  readonly root: HTMLElement;
  visible = false;
  private waiting: Action | null = null;

  constructor(parent: HTMLElement, private input: Input, private car: Vehicle, private state: PauseState, private onChange: () => void, private room: string | null = null) {
    this.root = document.createElement('div');
    this.root.className = 'overlay';
    parent.appendChild(this.root);
    this.render();
  }

  toggle() { this.visible = !this.visible; this.root.classList.toggle('show', this.visible); if (this.visible) this.render(); }

  render() {
    const aids = this.car.aids;
    const sw = (id: string, on: boolean) => `<button class="switch ${on ? 'on' : ''}" data-aid="${id}"></button>`;
    const actions = Object.keys(ACTION_LABELS) as Action[];
    this.root.innerHTML = `
      <div class="panel">
        <h2>Pausa</h2>
        <div style="color:var(--dim);font-size:13px">Pista de pruebas · prueba de red (coche provisional)</div>
        <h4>Online</h4>
        <div class="opt">Tu nombre <input class="btn name" maxlength="20" placeholder="Piloto" value="${(localStorage.getItem(NAME_KEY) ?? '').replace(/"/g, '')}"></div>
        ${this.room
          ? `<div class="opt">Sala <b class="mono">${this.room}</b><span class="keys"><button class="btn copy">Copiar enlace</button><button class="btn leave">Salir</button></span></div>`
          : `<div class="opt">Correr con amigos<span class="keys"><button class="btn create">Crear sala</button><input class="btn code" maxlength="5" placeholder="CÓDIGO" style="width:80px;text-transform:uppercase"><button class="btn join">Entrar</button></span></div>`}
        <h4>Ayudas</h4>
        <div class="opt">ABS ${sw('abs', aids.abs)}</div>
        <div class="opt">Control de tracción ${sw('tc', aids.tc)}</div>
        <div class="opt">Control de estabilidad ${sw('esc', aids.esc)}</div>
        <div class="opt">Cambio automático ${sw('autoShift', aids.autoShift)}</div>
        <div class="opt">Trazada con color de frenada ${sw('line', this.state.line)}</div>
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
      if (id === 'line') this.state.line = !this.state.line;
      else (aids as unknown as Record<string, boolean>)[id] = !(aids as unknown as Record<string, boolean>)[id as keyof Aids];
      this.onChange();
      this.render();
    }));
    const q = <T extends HTMLElement>(sel: string) => this.root.querySelector<T>(sel);
    q<HTMLInputElement>('.name')?.addEventListener('change', (e) => localStorage.setItem(NAME_KEY, (e.target as HTMLInputElement).value.trim().slice(0, 20)));
    q('.create')?.addEventListener('click', () => goToRoom(randomRoomCode()));
    q('.join')?.addEventListener('click', () => {
      const code = (q<HTMLInputElement>('.code')!.value || '').trim().toUpperCase();
      if (ROOM_CODE_RE.test(code)) goToRoom(code);
    });
    q('.leave')?.addEventListener('click', () => goToRoom(null));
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
      this.input.rebind(a, () => { this.waiting = null; this.render(); });
    }));
    this.root.querySelector('.reset-keys')!.addEventListener('click', () => { this.input.resetDefaults(); this.render(); });
    this.root.querySelector('.close')!.addEventListener('click', () => this.toggle());
  }
}
