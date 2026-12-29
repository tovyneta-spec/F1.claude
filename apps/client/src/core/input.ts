/**
 * Entrada abstracta: teclas → acciones. Un mando se añadirá como otra fuente
 * que escribe en el mismo estado (valores analógicos directos).
 */
export type Action =
  | 'throttle' | 'brake' | 'left' | 'right'
  | 'shiftUp' | 'shiftDown' | 'drs' | 'reset' | 'restart'
  | 'camera' | 'telemetry' | 'pause'
  | 'aidAbs' | 'aidTc' | 'aidEsc' | 'aidGear' | 'aidLine';

export const ACTION_LABELS: Record<Action, string> = {
  throttle: 'Acelerar', brake: 'Frenar', left: 'Izquierda', right: 'Derecha',
  shiftUp: 'Subir marcha', shiftDown: 'Bajar marcha', drs: 'DRS', reset: 'Volver a pista', restart: 'Reiniciar vuelta',
  camera: 'Cambiar cámara', telemetry: 'Telemetría', pause: 'Pausa',
  aidAbs: 'Ayuda: ABS', aidTc: 'Ayuda: control de tracción', aidEsc: 'Ayuda: estabilidad',
  aidGear: 'Ayuda: cambio automático', aidLine: 'Ayuda: trazada',
};

export const DEFAULT_KEYS: Record<Action, string[]> = {
  throttle: ['ArrowUp', 'KeyW'], brake: ['ArrowDown', 'KeyS'],
  left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'],
  shiftUp: ['KeyE'], shiftDown: ['KeyQ'], drs: ['Space'], reset: ['KeyR'], restart: ['Backspace'],
  camera: ['KeyC'], telemetry: ['KeyT'], pause: ['Escape', 'KeyP'],
  aidAbs: ['Digit1'], aidTc: ['Digit2'], aidEsc: ['Digit3'], aidGear: ['Digit4'], aidLine: ['Digit5'],
};

const STORAGE = 'v10club.keys.v1';

export class Input {
  keys: Record<Action, string[]>;
  private down = new Set<string>();
  private pressed = new Set<Action>();
  private capture: ((code: string) => void) | null = null;

  constructor() {
    this.keys = this.load();
    window.addEventListener('keydown', (e) => {
      if (this.capture) { e.preventDefault(); const c = this.capture; this.capture = null; c(e.code); return; }
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (!this.down.has(e.code)) {
        for (const a of Object.keys(this.keys) as Action[]) if (this.keys[a].includes(e.code)) this.pressed.add(a);
      }
      this.down.add(e.code);
      if (this.isBound(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.down.delete(e.code));
    window.addEventListener('blur', () => this.down.clear());
  }

  private isBound(code: string) { return Object.values(this.keys).some((k) => k.includes(code)); }

  /** Acción mantenida. */
  held(a: Action): boolean { return this.keys[a].some((k) => this.down.has(k)); }
  /** Flanco de pulsación (se consume al leerlo). */
  consume(a: Action): boolean { const p = this.pressed.has(a); this.pressed.delete(a); return p; }

  /** Olvida lo pulsado y no leído (en los menús las teclas no conducen). */
  clear() { this.pressed.clear(); }

  /** Espera la próxima tecla y la asigna como principal a la acción. */
  rebind(a: Action, done: () => void) {
    this.capture = (code) => {
      for (const k of Object.keys(this.keys) as Action[]) this.keys[k] = this.keys[k].filter((c) => c !== code);
      this.keys[a] = [code, ...this.keys[a].slice(1)].slice(0, 2);
      this.save();
      done();
    };
  }
  resetDefaults() { this.keys = structuredClone(DEFAULT_KEYS); this.save(); }

  private load(): Record<Action, string[]> {
    try {
      const raw = localStorage.getItem(STORAGE);
      if (raw) return { ...structuredClone(DEFAULT_KEYS), ...JSON.parse(raw) };
    } catch { /* valores por defecto */ }
    return structuredClone(DEFAULT_KEYS);
  }
  private save() { localStorage.setItem(STORAGE, JSON.stringify(this.keys)); }
}

export function keyLabel(code: string): string {
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace('Arrow', '↑').replace('↑Up', '↑').replace('↑Down', '↓').replace('↑Left', '←').replace('↑Right', '→').replace('Space', 'Espacio').replace('Escape', 'Esc').replace('Backspace', 'Retroceso');
}
