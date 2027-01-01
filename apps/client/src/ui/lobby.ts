import { DIFFICULTIES, LIVERIES, MAX_BOTS, MAX_LAPS, type Difficulty, type AidRules, type ChatLine, type RaceOptions, type RoomState } from '@v10/shared';
import { trackName } from '@v10/track';
import { outlineSvg } from './trackPicker';
import type { NetClient } from '../net/netClient';
import { fmtTime } from './hud';

export const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
export const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
const AIDS: [keyof AidRules, string][] = [['abs', 'ABS'], ['tc', 'Tracción'], ['esc', 'Estabilidad'], ['autoShift', 'Cambio automático'], ['line', 'Trazada'], ['beginner', 'Modo principiante']];

/** Sala de espera (jugadores, decoración, opciones y chat) y tabla de resultados. */
export class Lobby {
  private readonly root = document.createElement('div');
  private readonly results = document.createElement('div');
  private q = <T extends HTMLElement>(s: string) => this.root.querySelector<T>(s)!;
  /** Se ha elegido nombre o decoración (para recordarlos). */
  onProfile: ((name: string, livery: number) => void) | null = null;

  constructor(parent: HTMLElement, private net: NetClient, private actions: { leave(): void; settings(): void; circuit(): void }) {
    this.root.className = 'lobby';
    this.root.innerHTML = `
      <div class="box">
        <header>
          <div><div class="cap">Sala</div><div class="code">${net.room}</div></div>
          <button class="act copy">Copiar enlace</button>
          <span class="msg"></span>
          <button class="act ghost set">Ajustes</button><button class="act ghost leave">Salir</button>
        </header>
        <div class="cols">
          <section>
            <div class="cap">Pilotos <span class="count"></span></div>
            <div class="players"></div>
            <div class="botlist"></div>
            <div class="cap">Tu nombre</div>
            <input class="name" maxlength="20" placeholder="Escribe tu nombre">
            <div class="cap">Tu coche <span class="team"></span></div>
            <div class="liveries">${LIVERIES.map((l, i) => `<button data-l="${i}" title="${esc(l.team)}" style="background:linear-gradient(115deg, ${hex(l.base)} 55%, ${hex(l.second)} 55% 82%, ${hex(l.accent)} 82%)"></button>`).join('')}</div>
          </section>
          <section>
            <div class="cap">Carrera <span class="who"></span></div>
            <button class="circuit"></button>
            <div class="row"><span>Vueltas</span><span class="step"><button data-laps="-1">−</button><b class="nlaps"></b><button data-laps="1">+</button></span></div>
            <div class="row"><span>Bots</span><span class="step"><button data-bots="-1">−</button><b class="nbots"></b><button data-bots="1">+</button></span></div>
            <div class="row"><span>Dificultad</span><button class="tog wide" data-diff></button></div>
            <div class="row"><span>Colisiones</span><button class="tog" data-opt="collisions"></button></div>
            <div class="cap">Ayudas permitidas</div>
            ${AIDS.map(([k, n]) => `<div class="row"><span>${n}</span><button class="tog" data-aid="${k}"></button></div>`).join('')}
          </section>
          <section class="chatbox">
            <div class="cap">Chat</div>
            <div class="chat"></div>
            <input class="say" maxlength="200" placeholder="Escribe y pulsa Intro">
          </section>
        </div>
        <footer><span class="hint"></span><button class="act main"></button></footer>
      </div>`;
    this.results.className = 'lobby';
    parent.append(this.root, this.results);

    this.q('.copy').addEventListener('click', () => {
      const done = (ok: boolean) => { this.q('.msg').textContent = ok ? 'Enlace copiado' : location.href; };
      if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(() => done(true), () => done(false)); else done(false);
    });
    this.q('.set').addEventListener('click', () => actions.settings());
    this.q('.circuit').addEventListener('click', () => actions.circuit());
    this.q('.leave').addEventListener('click', () => actions.leave());
    const name = this.q<HTMLInputElement>('.name');
    name.addEventListener('change', () => this.profile({ name: name.value }));
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
    this.root.querySelectorAll<HTMLButtonElement>('[data-l]').forEach((b) => b.addEventListener('click', () => this.profile({ livery: Number(b.dataset.l) })));
    this.root.querySelectorAll<HTMLButtonElement>('[data-laps]').forEach((b) => b.addEventListener('click', () => this.option((o) => { o.laps = Math.min(MAX_LAPS, Math.max(1, o.laps + Number(b.dataset.laps))); })));
    this.root.querySelectorAll<HTMLButtonElement>('[data-bots]').forEach((b) => b.addEventListener('click', () => this.option((o) => { o.bots = Math.min(MAX_BOTS, Math.max(0, o.bots + Number(b.dataset.bots))); })));
    this.q('[data-diff]').addEventListener('click', () => this.option((o) => { const k = Object.keys(DIFFICULTIES) as Difficulty[]; o.difficulty = k[(k.indexOf(o.difficulty) + 1) % k.length]; }));
    this.q('[data-opt]').addEventListener('click', () => this.option((o) => { o.collisions = !o.collisions; }));
    this.root.querySelectorAll<HTMLButtonElement>('[data-aid]').forEach((b) => b.addEventListener('click', () => this.option((o) => { const k = b.dataset.aid as keyof AidRules; o.aids[k] = !o.aids[k]; })));
    const say = this.q<HTMLInputElement>('.say');
    say.addEventListener('keydown', (e) => { if (e.key === 'Enter' && say.value.trim()) { net.command({ t: 'chat', text: say.value }); say.value = ''; } });
    this.q('.main').addEventListener('click', () => { if (net.isHost) net.command({ t: 'start' }); else net.command({ t: 'ready', on: !net.me?.ready }); });
  }

  private profile(p: { name?: string; livery?: number }) {
    const me = this.net.me;
    if (!me) return;
    const name = (p.name ?? me.name).trim() || me.name, livery = p.livery ?? me.livery;
    this.net.command({ t: 'profile', name, livery });
    this.onProfile?.(name, livery);
  }
  private option(f: (o: RaceOptions) => void) {
    if (!this.net.isHost || !this.net.state) return;
    const o = structuredClone(this.options(this.net.state));
    f(o);
    this.draft = { o, until: performance.now() + 1000 };
    this.net.command({ t: 'options', options: o });
    this.update(this.net.state);
  }
  /** Opciones a la vista: las recién tocadas, aunque el servidor aún no haya contestado (clics seguidos con latencia). */
  private options(st: RoomState): RaceOptions { return this.draft && performance.now() < this.draft.until ? this.draft.o : st.options; }
  private draft: { o: RaceOptions; until: number } | null = null;

  update(st: RoomState) {
    this.root.classList.toggle('show', st.phase === 'lobby');
    this.results.classList.toggle('show', st.phase === 'results');
    const host = this.net.isHost, me = this.net.me;
    if (st.phase === 'results') this.showResults(st, host);
    if (!me) return;
    const humans = st.players.filter((p) => !p.bot), bots = st.players.filter((p) => p.bot);
    this.q('.count').textContent = `${humans.length}/8`;
    this.q('.botlist').innerHTML = bots.length ? `Bots: ${bots.map((p) => `<span style="border-color:${hex(p.color)}">${esc(p.name)}</span>`).join(' ')}` : '';
    this.q('.players').innerHTML = humans.map((p) => `<div class="pl ${p.connected ? '' : 'off'}"><i style="background:${hex(p.color)}"></i><b>${esc(p.name)}${p.id === me.id ? ' <em>tú</em>' : ''}</b><span class="${p.ready || p.id === st.hostId ? 'ok' : ''}">${p.loading ? 'Cargando circuito…' : !p.connected ? 'Reconectando…' : p.id === st.hostId ? 'Anfitrión' : p.ready ? 'Listo' : 'Esperando'}</span></div>`).join('');
    const name = this.q<HTMLInputElement>('.name');
    if (document.activeElement !== name) name.value = me.name;
    this.q('.team').textContent = LIVERIES[me.livery].team;
    const taken = new Set(humans.filter((p) => p.id !== me.id).map((p) => p.livery));
    this.root.querySelectorAll<HTMLButtonElement>('[data-l]').forEach((b, i) => { b.disabled = taken.has(i); b.className = i === me.livery ? 'on' : ''; });
    const o = this.options(st);
    this.q('.who').textContent = host ? '' : '(las elige el anfitrión)';
    const circuit = this.q<HTMLButtonElement>('.circuit');
    if (circuit.dataset.id !== o.track) { circuit.dataset.id = o.track; circuit.innerHTML = `${outlineSvg(o.track)}<b>${esc(trackName(o.track))}</b><span></span>`; }
    circuit.disabled = !host; circuit.querySelector('span')!.textContent = host ? 'Cambiar' : '';
    this.q('.nlaps').textContent = String(o.laps);
    this.q('.nbots').textContent = String(o.bots);
    const diff = this.q<HTMLButtonElement>('[data-diff]');
    diff.textContent = DIFFICULTIES[o.difficulty].name; diff.disabled = !host;
    const tog = (b: HTMLButtonElement, on: boolean) => { b.textContent = on ? 'Sí' : 'No'; b.className = `tog ${on ? 'on' : ''}`; b.disabled = !host; };
    tog(this.q('[data-opt]'), o.collisions);
    this.root.querySelectorAll<HTMLButtonElement>('[data-aid]').forEach((b) => tog(b, o.aids[b.dataset.aid as keyof AidRules]));
    this.root.querySelectorAll<HTMLButtonElement>('[data-laps], [data-bots]').forEach((b) => { b.disabled = !host; });
    const waiting = st.players.filter((p) => p.loading || (p.connected && p.id !== st.hostId && !p.ready));
    const main = this.q<HTMLButtonElement>('.main');
    main.textContent = host ? 'Empezar carrera' : me.ready ? 'Cancelar' : 'Estoy listo';
    main.disabled = host && waiting.length > 0;
    this.q('.hint').textContent = host ? (waiting.length ? `Faltan por estar listos: ${waiting.map((p) => p.name).join(', ')}` : humans.length === 1 ? 'Envía el enlace a tus amigos, o corre contra bots' : 'Todos listos') : me.ready ? 'Esperando a que el anfitrión empiece' : '';
  }

  chat(lines: ChatLine[]) {
    const c = this.q('.chat');
    c.innerHTML = lines.map((l) => `<p><b style="color:${hex(l.color)}">${esc(l.name)}</b> ${esc(l.text)}</p>`).join('');
    c.scrollTop = c.scrollHeight;
  }

  private showResults(st: RoomState, host: boolean) {
    const rows = st.results ?? [], first = rows[0], fast = Math.min(...rows.map((r) => r.best ?? Infinity));
    this.results.classList.toggle('podium', first?.time != null);
    this.results.innerHTML = `
      <div class="box narrow">
        <header><div><div class="cap">${esc(trackName(st.options.track))} · ${st.options.laps} ${st.options.laps === 1 ? 'vuelta' : 'vueltas'}</div><div class="code">${first?.time != null ? `Gana ${esc(first.name)}` : 'Carrera terminada'}</div></div></header>
        <table><tr><th></th><th>Piloto</th><th>Tiempo</th><th>Mejor vuelta</th><th>Sanción</th></tr>${rows.map((r, i) => `
          <tr class="${r.id === this.net.myId ? 'me' : ''}"><td class="p">${r.time === null ? '–' : i + 1}</td>
          <td><i style="background:${hex(LIVERIES[r.livery].base)}"></i><b>${esc(r.name)}</b> <span class="cap">${esc(LIVERIES[r.livery].team)}</span></td>
          <td>${r.time === null ? 'No terminó' : i === 0 ? fmtTime(r.time) : r.laps < first.laps ? `+${first.laps - r.laps} ${first.laps - r.laps === 1 ? 'vuelta' : 'vueltas'}` : `+${(r.time - first.time!).toFixed(3)}`}</td>
          <td class="${r.best === fast && r.best !== null ? 'fast' : ''}">${fmtTime(r.best)}</td><td>${r.penalty ? `+${r.penalty} s` : ''}</td></tr>`).join('')}</table>
        <footer><span class="hint">${host ? '' : 'El anfitrión os lleva de vuelta a la sala'}</span>${host ? '<button class="act main">Volver a la sala</button>' : '<button class="act ghost">Salir</button>'}</footer>
      </div>`;
    this.results.querySelector('.main')?.addEventListener('click', () => this.net.command({ t: 'lobby' }));
    this.results.querySelector('.ghost')?.addEventListener('click', () => this.actions.leave());
  }
}
