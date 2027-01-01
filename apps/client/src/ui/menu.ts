import { LIVERIES, ROOM_CODE_RE, randomRoomCode } from '@v10/shared';
import type { CompoundId } from '../../../../config/car.config';
import type { Level, Settings } from '../core/settings';
import { trackName } from '@v10/track';
import { esc, hex } from './lobby';
import { outlineSvg } from './trackPicker';
import { NAME_KEY, goToRoom } from './pause';

export type Screen = 'main' | 'garage' | null;

export interface MenuActions {
  /** Empieza el contrarreloj. */
  drive(): void;
  /** Vuelta guiada para aprender. */
  guide(): void;
  level(l: Level): void;
  settings(): void;
  /** Circuito cargado, y abrir el selector. */
  track: string;
  circuit(): void;
  livery(i: number): void;
  compound(c: CompoundId): void;
  /** Mejor vuelta guardada, ya escrita, o null. */
  record(): string | null;
}

/** Menú principal y garaje. El fondo es el propio juego: la parrilla o el plató. */
export class MainMenu {
  readonly root = document.createElement('div');
  screen: Screen = 'main';

  constructor(parent: HTMLElement, private settings: Settings, private act: MenuActions) {
    this.root.className = 'menu show';
    parent.appendChild(this.root);
    this.render();
  }

  open(s: Screen) { this.screen = s; this.root.classList.toggle('show', !!s); if (s) this.render(); }

  private render() {
    this.root.dataset.screen = this.screen ?? '';
    if (this.screen === 'garage') this.garage(); else this.main();
  }
  private on(sel: string, f: (e: Event) => void, type = 'click') { this.root.querySelector(sel)!.addEventListener(type, f); }

  private main() {
    const rec = this.act.record(), easy = this.settings.level === 'principiante';
    this.root.innerHTML = `
      <div class="side">
        <div class="logo"><b>SIERRA 125</b></div>
        <label class="cap">Tu nombre<input class="name" maxlength="20" placeholder="Escribe tu nombre" value="${esc(localStorage.getItem(NAME_KEY) ?? '')}"></label>
        <div class="cap">Nivel</div>
        <div class="levels">${([['principiante', 'Principiante'], ['experto', 'Experto']] as const).map(([v, n]) => `<button data-level="${v}" class="${v === this.settings.level ? 'on' : ''}">${n}</button>`).join('')}</div>
        <div class="lvl">${easy ? 'El coche frena solo antes de las curvas y te ayuda a no salirte' : 'Frenas y giras tú, con las ayudas que elijas en Ajustes'}</div>
        <button class="go circuit">${outlineSvg(this.act.track)}<b>${esc(trackName(this.act.track))}</b><span>Cambiar de circuito</span></button>
        ${easy ? `<button class="go learn ${this.settings.guided ? '' : 'new'}"><b>Vuelta guiada</b><span>Aprende a conducir en dos minutos</span></button>` : ''}
        <button class="go create"><b>Crear sala</b><span>Con amigos, con bots o con los dos</span></button>
        <div class="joinrow"><input class="code" maxlength="5" placeholder="CÓDIGO" aria-label="Código de sala"><button class="act join">Entrar en una sala</button></div>
        <button class="go solo"><b>Contrarreloj</b><span>${rec ? `Tu mejor vuelta: ${rec}` : 'Tú solo contra el reloj'}</span></button>
        <div class="pair"><button class="go garage"><b>Garaje</b><span><i style="background:${hex(LIVERIES[this.settings.livery].base)}"></i>${esc(LIVERIES[this.settings.livery].team)}</span></button>
        <button class="go set"><b>Ajustes</b><span>Gráficos, sonido y teclas</span></button></div>
      </div>`;
    const code = this.root.querySelector<HTMLInputElement>('.code')!;
    const join = () => { const c = code.value.trim().toUpperCase(); if (ROOM_CODE_RE.test(c)) goToRoom(c); else { code.classList.add('bad'); code.focus(); } };
    this.on('.name', (e) => localStorage.setItem(NAME_KEY, (e.target as HTMLInputElement).value.trim()), 'input');
    this.on('.create', () => goToRoom(randomRoomCode()));
    this.on('.join', join);
    code.addEventListener('input', () => code.classList.remove('bad'));
    code.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
    this.root.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((b) => b.addEventListener('click', () => { this.act.level(b.dataset.level as Level); this.render(); }));
    this.root.querySelector(".learn")?.addEventListener('click', () => this.act.guide());
    this.on('.solo', () => this.act.drive());
    this.on('.circuit', () => this.act.circuit());
    this.on('.garage', () => this.open('garage'));
    this.on('.set', () => this.act.settings());
  }

  private garage() {
    const s = this.settings, l = LIVERIES[s.livery];
    const comp: [CompoundId, string, string][] = [['soft', 'Blando', '#ff5a4f'], ['medium', 'Medio', '#ffd23e'], ['hard', 'Duro', '#f2f4f8']];
    this.root.innerHTML = `
      <div class="side">
        <div class="cap">Garaje</div>
        <div class="team"><b>${esc(l.team)}</b><span>${l.number}</span></div>
        <div class="cap">Decoración</div>
        <div class="liveries">${LIVERIES.map((x, i) => `<button data-l="${i}" class="${i === s.livery ? 'on' : ''}" title="${esc(x.team)}" aria-label="${esc(x.team)}" style="background:linear-gradient(115deg, ${hex(x.base)} 55%, ${hex(x.second)} 55% 82%, ${hex(x.accent)} 82%)"></button>`).join('')}</div>
        <div class="cap">Neumáticos</div>
        <div class="tyres">${comp.map(([id, n, c]) => `<button data-c="${id}" class="${id === s.compound ? 'on' : ''}"><i style="border-color:${c}"></i>${n}</button>`).join('')}</div>
        <button class="act main back">Volver</button>
      </div>`;
    this.root.querySelectorAll<HTMLButtonElement>('[data-l]').forEach((b) => b.addEventListener('click', () => { this.act.livery(Number(b.dataset.l)); this.render(); }));
    this.root.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((b) => b.addEventListener('click', () => { this.act.compound(b.dataset.c as CompoundId); this.render(); }));
    this.on('.back', () => this.open('main'));
  }
}
