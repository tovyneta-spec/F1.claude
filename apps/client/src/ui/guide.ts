import type { Track } from '@v10/track';
import { keyLabel, type Action, type Input } from '../core/input';

/** Lo que la guía necesita saber del coche en cada fotograma. */
export interface GuideState { s: number; speed: number; drsZone: boolean; drsOpen: boolean }

/**
 * Vuelta guiada: una frase cada vez, en el momento en que hace falta. Se sale
 * de ella al acabar la vuelta, al reiniciar o al volver al menú.
 */
export class Guide {
  private readonly root = document.createElement('div');
  active = false;
  private done = 0;
  private last = 0;
  private shown = '';
  private started = false;
  private drsTold = false;
  private hideAt = 0;

  constructor(parent: HTMLElement, private track: Track, private input: Input, private finished: () => void) {
    this.root.className = 'guide card';
    parent.appendChild(this.root);
  }

  start(s: number) { this.active = true; this.done = 0; this.last = s; this.started = this.drsTold = false; this.hideAt = 0; }
  stop() { this.active = false; this.hideAt = 0; this.say(''); }

  private say(html: string) {
    if (html === this.shown) return;
    this.shown = html;
    if (html) this.root.innerHTML = html;
    this.root.classList.toggle('show', !!html);
  }

  update(st: GuideState, now: number, visible: boolean) {
    this.root.classList.toggle('hidden', !visible);
    if (this.hideAt && now > this.hideAt) this.stop();
    if (!this.active) return;
    const L = this.track.length;
    let ds = st.s - this.last;
    if (ds < -L / 2) ds += L; else if (ds > L / 2) ds -= L;
    this.done += ds; this.last = st.s;
    if (st.speed > 16) this.started = true;
    if (this.done > L) { this.active = false; this.hideAt = now + 9000; this.say('<b>Vuelta completada</b> Ya puedes correr contra bots: crea una sala y elige la dificultad «Muy fácil»'); this.finished(); return; }
    const k = (a: Action) => `<kbd>${keyLabel(this.input.keys[a][0] ?? '–')}</kbd>`;
    const c = (n: string) => this.track.meta.corners?.find((x) => x.name === n), at = (n: string, before: number) => { const x = c(n); return !!x && st.s > x.from - before && st.s < x.to + 20; };
    const tn = this.track.meta.tunnel;
    if (st.drsOpen) this.drsTold = true;
    this.say(
      !this.started ? `Mantén pulsada ${k('throttle')} para acelerar`
        : at('T1', 260) ? '<b>Línea roja: hay que frenar</b> En este modo el coche frena solo. Tú gira y sigue la línea'
          : this.done < 700 ? `Gira con ${k('left')} y ${k('right')} para seguir la línea del suelo`
            : at('T2', 120) ? `Si te sales o te quedas atascado, el coche vuelve solo. También puedes pulsar ${k('reset')}`
              : at('T5', 160) ? `Puedes frenar tú antes con ${k('brake')}: entrarás más despacio y girarás mejor`
                : tn && st.s > tn.from - 220 && st.s < tn.to ? '<b>Túnel</b> Aquí los muros están cerca: ve por el centro'
                  : st.drsZone && !this.drsTold ? `<b>Zona de DRS</b> Pulsa ${k('drs')} para correr más en la recta`
                    : '');
  }
}
