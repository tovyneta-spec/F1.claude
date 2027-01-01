import { PROVINCES, DEFAULT_TRACK, cornerCount, provinceOf, trackName, trackOutline } from '@v10/track';
import { fmtTime } from './hud';
import { esc } from './lobby';
import { MAP, MAP_BOX } from './spainMap.data';

export const RECORD_PREFIX = 'v10club.record.';
const LAND = { costa: 'Costa', 'montaña': 'Montaña', meseta: 'Meseta', isla: 'Isla' };
/** Ceuta y Melilla no se ven a esta escala: llevan un punto donde pulsar. */
const DOTS: Record<string, [number, number]> = { ceuta: [276, 700], melilla: [435, 752] };

/** Silueta de un circuito, con la línea de meta marcada. */
export function outlineSvg(id: string): string {
  const { d, box: [x, y, w, h], start } = trackOutline(id), m = Math.max(w, h), p = m * 0.07;
  return `<svg class="outline" viewBox="${[x - p, y - p, w + 2 * p, h + 2 * p].map((v) => v.toFixed(1)).join(' ')}" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="${(m * 0.035).toFixed(2)}"/><circle cx="${start[0]}" cy="${start[1]}" r="${(m * 0.04).toFixed(2)}"/></svg>`;
}

/** Mejor vuelta guardada en este navegador. */
function record(id: string): string | null {
  try {
    const k = Object.keys(localStorage).find((q) => q.startsWith(`${RECORD_PREFIX}${trackName(id)}.`));
    const t = k && (JSON.parse(localStorage.getItem(k)!) as { best?: { time?: number } | null }).best?.time;
    return typeof t === 'number' ? fmtTime(t) : null;
  } catch { return null; }
}

/** Selector de circuito: mapa de España con las provincias, lista para quien prefiera leer, y ficha del elegido. */
export class TrackPicker {
  private readonly root = document.createElement('div');
  private chosen = DEFAULT_TRACK;
  private current = DEFAULT_TRACK;
  private q = <T extends Element>(s: string) => this.root.querySelector<T>(s)!;

  constructor(parent: HTMLElement, private readonly pick: (id: string) => void) {
    this.root.className = 'lobby picker';
    parent.appendChild(this.root);
    // Antes que los atajos del juego: aquí Escape cierra y las letras no conducen
    window.addEventListener('keydown', (e) => {
      if (!this.visible) return;
      e.stopImmediatePropagation();
      if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      const t = e.target as Element;
      if ((e.key === 'Enter' || e.key === ' ') && t.matches?.('svg [data-id]')) { e.preventDefault(); this.show(t.getAttribute('data-id')!, true); }
    }, true);
  }
  get visible() { return this.root.classList.contains('show'); }
  close() { this.root.classList.remove('show'); }

  /** `verb`: qué dice el botón de elegir. */
  open(current: string, verb: string) {
    this.current = current;
    current = this.chosen = provinceOf(current) ? current : DEFAULT_TRACK;
    if (!this.root.firstChild) this.build();
    this.q('.main').textContent = verb;
    for (const { id } of PROVINCES) this.root.querySelector(`.tracks [data-id="${id}"] em`)!.textContent = record(id) ?? '';
    this.show(current, true);
    this.root.classList.add('show');
    this.q<HTMLButtonElement>('.main').focus();
  }

  private build() {
    const names = PROVINCES.map((p) => ({ id: p.id, name: p.name === p.province ? p.name : `${p.name} (${p.province})` }));
    this.root.innerHTML = `
      <div class="box" role="dialog" aria-label="Elegir circuito">
        <header><div class="code">Elige circuito</div><span class="msg"></span><button class="act ghost close">Cerrar</button></header>
        <div class="pick">
          <div class="spain"><svg viewBox="${MAP_BOX}">
            <rect x="6" y="756" width="290" height="150" rx="8" class="inset"/>
            ${names.map(({ id, name }) => `<path d="${MAP[id]}" data-id="${id}" tabindex="0" role="button" aria-label="${esc(name)}"/>`).join('')}
            ${Object.entries(DOTS).map(([id, [x, y]]) => `<circle cx="${x}" cy="${y}" r="11" data-id="${id}"/><text x="${x + 18}" y="${y + 6}">${trackName(id)}</text>`).join('')}
          </svg></div>
          <div class="tracks">${names.map(({ id, name }) => `<button data-id="${id}"><span>${esc(name)}</span><em></em></button>`).join('')}</div>
          <div class="sheet"></div>
        </div>
        <footer><span class="hint">Mapa: © Instituto Geográfico Nacional, CC BY 4.0</span><button class="act main"></button></footer>
      </div>`;
    this.q('.close').addEventListener('click', () => this.close());
    this.root.addEventListener('click', (e) => { if (e.target === this.root) this.close(); });
    this.q('.main').addEventListener('click', () => { this.close(); this.pick(this.chosen); });
    for (const el of Array.from(this.root.querySelectorAll('[data-id]'))) {
      const id = el.getAttribute('data-id')!;
      el.addEventListener('click', () => this.show(id, true));
      el.addEventListener('dblclick', () => this.q<HTMLButtonElement>('.main').click());
      el.addEventListener('pointerenter', () => this.show(id, false));
      el.addEventListener('pointerleave', () => this.show(this.chosen, false));
    }
  }

  private show(id: string, choose: boolean) {
    if (choose) {
      this.chosen = id;
      for (const el of Array.from(this.root.querySelectorAll('[data-id]'))) el.classList.toggle('on', el.getAttribute('data-id') === id);
      const row = this.q<HTMLElement>(`.tracks [data-id="${id}"]`), list = row.parentElement!;
      if (row.offsetTop < list.scrollTop || row.offsetTop > list.scrollTop + list.clientHeight - 40) list.scrollTop = row.offsetTop - list.clientHeight / 2;
    }
    const p = provinceOf(id), best = record(id);
    this.q('.sheet').innerHTML = `${outlineSvg(id)}<div class="name">${esc(trackName(id))}</div>
      <p>${p ? `${p.name === p.province ? '' : `${esc(p.province)} · `}${LAND[p.land]}` : 'El circuito original'}${id === this.current ? ' · cargado ahora' : ''}</p>
      <dl><dt>Longitud</dt><dd>5,1 km</dd><dt>Curvas</dt><dd>${cornerCount(id)}</dd><dt>Tu mejor vuelta</dt><dd>${best ?? 'Sin tiempo'}</dd></dl>`;
  }
}
