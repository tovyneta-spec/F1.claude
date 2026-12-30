import type { Standing } from '@v10/shared';
import type { NetClient } from '../net/netClient';
import { esc, hex } from './lobby';

const ROW = 31;

/** Torre de clasificación, semáforo, bandera amarilla y estado de la conexión. */
export class RaceHud {
  readonly root = document.createElement('div');
  private readonly rows = new Map<number, HTMLElement>();
  private q = (s: string) => this.root.querySelector<HTMLElement>(s)!;
  private lit = -1;
  private last = 0;

  constructor(parent: HTMLElement, private net: NetClient) {
    this.root.className = 'hud racehud';
    this.root.innerHTML = `
      <div class="tower card"><div class="title cap"><span class="ttl"></span><span class="ping"></span></div><div class="rows"></div></div>
      <div class="lights">${'<i></i>'.repeat(5)}</div>
      <div class="flag"><span>Bandera amarilla</span></div>
      <div class="offline"></div>`;
    parent.appendChild(this.root);
  }

  /** Luces encendidas (0-5) o null para ocultar el semáforo. */
  lights(n: number | null) {
    const v = n ?? -1;
    if (v === this.lit) return;
    this.lit = v;
    this.q('.lights').classList.toggle('show', n !== null);
    this.root.querySelectorAll('.lights i').forEach((l, i) => l.classList.toggle('on', i < v));
  }
  yellow(on: boolean) { this.q('.flag').classList.toggle('show', on); }

  update(now: number) {
    if (now - this.last < 100) return;
    this.last = now;
    const n = this.net, st = n.state;
    const off = this.q('.offline'), txt = n.status === 'reconnecting' ? 'Sin conexión. Reconectando…' : n.status === 'connecting' ? 'Conectando…' : '';
    if (off.textContent !== txt) { off.textContent = txt; off.classList.toggle('show', !!txt); }
    const race = st?.phase === 'race';
    this.q('.tower').style.display = race ? '' : 'none';
    if (!race) { this.rows.forEach((r) => r.remove()); this.rows.clear(); return; }
    this.q('.ping').textContent = n.clock.synced ? `${Math.round(n.clock.rtt)} ms` : '';
    const list = n.standings, lead = list[0];
    this.q('.ttl').textContent = lead ? `Vuelta ${lead.lap}/${st!.options.laps}` : 'Parrilla';
    this.q('.rows').style.height = `calc(${list.length * ROW} * var(--u))`;
    const seen = new Set<number>();
    list.forEach((s, i) => {
      const p = n.players.get(s.id);
      if (!p) return;
      seen.add(s.id);
      let r = this.rows.get(s.id);
      if (!r) {
        r = document.createElement('div');
        r.className = 'tr';
        r.innerHTML = `<b></b><i style="background:${hex(p.color)}"></i><span class="n">${esc(p.name)}</span><span class="l"></span><span class="g"></span>`;
        this.rows.set(s.id, r);
        this.q('.rows').appendChild(r);
      }
      // El cambio de puesto se anima moviendo la fila, y destella en verde o rojo
      const prev = Number(r.dataset.i ?? i);
      if (prev !== i) { r.classList.remove('gain', 'loss'); void r.offsetWidth; r.classList.add(i < prev ? 'gain' : 'loss'); }
      r.dataset.i = String(i);
      r.style.transform = `translateY(calc(${i * ROW} * var(--u)))`;
      r.classList.toggle('me', s.id === n.myId);
      r.classList.toggle('out', s.status === 'out');
      r.firstElementChild!.textContent = String(i + 1);
      // Retraso real con cada jugador, de su equipo al mío; resaltado si llega sin pasar por el servidor
      const l = r.querySelector('.l')!, b = !p.bot && p.connected && s.id !== n.myId ? n.buffers.get(s.id) : undefined;
      l.textContent = b?.latest() ? `${Math.max(1, Math.round(b.meanAge()))} ms` : '';
      l.classList.toggle('direct', !!b && !!n.links?.isDirect(s.id));
      r.lastElementChild!.textContent = gapText(s, i, p.connected);
    });
    for (const [id, r] of this.rows) if (!seen.has(id)) { r.remove(); this.rows.delete(id); }
  }
}

function gapText(s: Standing, i: number, connected: boolean): string {
  if (s.status === 'out') return 'Retirado';
  if (!connected && s.status === 'run') return 'Bot al volante';
  if (s.status === 'finished' && i === 0) return 'Meta';
  if (i === 0) return 'Líder';
  if (s.lapsDown > 0) return `+${s.lapsDown} V`;
  return s.gap === null ? '' : `+${s.gap.toFixed(1)}`;
}
