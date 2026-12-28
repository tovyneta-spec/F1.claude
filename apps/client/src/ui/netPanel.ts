import type { NetClient } from '../net/netClient';
import type { RemoteCars } from '../net/remoteCars';

const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

/** Panel de red: sala, estado, ping, retardo de interpolación y jugadores. */
export class NetPanel {
  private readonly root: HTMLElement;
  private last = 0;

  constructor(parent: HTMLElement, private net: NetClient, private remotes: RemoteCars) {
    this.root = document.createElement('div');
    this.root.className = 'hud-net';
    parent.appendChild(this.root);
  }

  update(now: number) {
    if (now - this.last < 250) return;
    this.last = now;
    const n = this.net;
    const status = n.status === 'online' ? (n.clock.synced ? '' : ' · sincronizando reloj')
      : n.status === 'connecting' ? ' · conectando…' : n.status === 'error' ? ` · ${n.error}` : ' · desconectado';
    const rows = [...n.players.values()].sort((a, b) => a.slot - b.slot).map((p) => {
      const me = p.id === n.myId;
      const r = this.remotes.remotes.get(p.id);
      const buf = n.buffers.get(p.id);
      const info = me ? 'tú' : buf && r?.valid ? `datos ${Math.round(buf.meanAge())} ms` : 'sin datos';
      return `<div class="row"><span><i style="background:${hex(me ? (n.players.get(n.myId)?.color || 0x1f6feb) : p.color)}"></i>${esc(me ? (p.name || 'Tú') : p.name)}</span><span class="mono">${info}</span></div>`;
    }).join('');
    this.root.innerHTML = `
      <div class="row"><span>Sala <b class="mono">${n.room}</b>${status}</span></div>
      <div class="row"><span>Ping</span><span class="mono">${n.clock.synced ? Math.round(n.clock.rtt) + ' ms' : '–'}</span></div>
      ${rows}`;
  }
}
