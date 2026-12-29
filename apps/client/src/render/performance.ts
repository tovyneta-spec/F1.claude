import type { Environment, Quality } from './environment';

export const QUALITY_ORDER: Quality[] = ['baja', 'media', 'alta'];

export function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

/** Punto de partida según la gráfica; la prueba de arranque lo confirma o lo baja. */
export function guessQuality(gpu: string): Quality {
  if (/swiftshader|llvmpipe|basic render|software/i.test(gpu)) return 'baja';
  if (/apple|rtx|gtx|geforce|radeon (rx|pro)|quadro|\barc\b/i.test(gpu)) return 'alta';
  if (/iris|radeon|vega/i.test(gpu)) return 'media';
  if (/intel|mali|adreno/i.test(gpu)) return 'baja';
  return 'media';
}

/** Calidad inicial en modo automático, antes de crear el renderer del juego. */
export function detectQuality(): Quality {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return 'baja';
  const q = guessQuality(gpuName(gl));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return q;
}

/** Margen de la resolución interna de cada calidad (PLAN §5). */
export const RES_RANGE: Record<Quality, [number, number]> = { alta: [0.85, 1], media: [0.7, 1], baja: [0.5, 1] };
const STEP = 0.05;

/**
 * Decide la escala de resolución a partir del tiempo de fotograma. Baja en cuanto
 * no llega a 60 FPS; sube solo tras un rato estable, y si al subir vuelve a ir mal,
 * espera cada vez más antes de reintentarlo (para que no oscile).
 */
export class ResolutionGovernor {
  private avg = 16.7;
  private bad = 0;
  private good = 0;
  private wait = 6;
  private sinceUp = Infinity;
  constructor(public scale: number, private readonly min: number, private readonly max: number) {}

  /** Tiempo de fotograma en ms. Devuelve true si la escala ha cambiado. */
  frame(ms: number): boolean {
    if (ms > 250) return false; // pestaña oculta o carga: no cuenta
    const s = ms / 1000;
    this.avg += (ms - this.avg) * Math.min(1, s * 3);
    this.sinceUp += s;
    this.bad = this.avg > 18.2 ? this.bad + s : 0;
    this.good = this.avg < 17.4 ? this.good + s : 0;
    if (this.bad > 0.8 && this.scale > this.min + 1e-3) {
      if (this.sinceUp < 4) this.wait = Math.min(120, this.wait * 2);
      return this.apply(this.scale - STEP);
    }
    if (this.good > this.wait && this.scale < this.max - 1e-3) { this.sinceUp = 0; return this.apply(this.scale + STEP); }
    return false;
  }
  private apply(v: number) {
    this.scale = Math.round(Math.min(this.max, Math.max(this.min, v)) * 100) / 100;
    this.bad = this.good = 0;
    this.avg = 17.5;
    return true;
  }
}

/** Prueba de 2 s al arrancar: mediana del tiempo de fotograma, tras dejar que compile todo. */
export class StartupProbe {
  private t = 0;
  private readonly ms: number[] = [];
  /** Devuelve la mediana al terminar; hasta entonces, null. */
  frame(ms: number): number | null {
    if (document.hidden) return null;
    this.t += ms;
    if (this.t < 1500) return null;
    this.ms.push(ms);
    if (this.t < 3500) return null;
    return this.ms.sort((a, b) => a - b)[this.ms.length >> 1];
  }
}

/** Medición para el informe de rendimiento (PLAN §10). */
export class Benchmark {
  private readonly frames: number[] = [];
  private readonly cpu: { fisica: number[]; dibujo: number[] } = { fisica: [], dibujo: [] };
  private calls = 0;
  private tris = 0;
  private t = 0;
  constructor(private env: Environment, private seconds = 40) {}

  /** Una vez por fotograma. Devuelve el informe al acabar. */
  frame(ms: number, physMs: number, renderMs: number): Record<string, string> | null {
    this.t += ms / 1000;
    if (this.t < 3) return null; // calentamiento
    this.frames.push(ms); this.cpu.fisica.push(physMs); this.cpu.dibujo.push(renderMs);
    const i = this.env.renderer.info.render;
    this.calls = Math.max(this.calls, i.calls); this.tris = Math.max(this.tris, i.triangles);
    if (this.t < this.seconds + 3) return null;
    const pct = (a: number[], q: number) => [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))];
    const f = this.frames, mean = f.reduce((a, b) => a + b, 0) / f.length;
    const size = this.env.renderer.domElement;
    return {
      Gráfica: gpuName(this.env.renderer.getContext()),
      Navegador: navigator.userAgent.replace(/^.*?\) /, ''),
      Calidad: `${this.env.quality} · ${size.width}×${size.height} (ventana ${innerWidth}×${innerHeight} a ${devicePixelRatio}x)`,
      'FPS medio': (1000 / mean).toFixed(1),
      'FPS del 1 % peor': (1000 / pct(f, 0.99)).toFixed(1),
      'Fotograma (mediana / p95)': `${pct(f, 0.5).toFixed(1)} / ${pct(f, 0.95).toFixed(1)} ms`,
      'CPU: física (mediana / p95)': `${pct(this.cpu.fisica, 0.5).toFixed(1)} / ${pct(this.cpu.fisica, 0.95).toFixed(1)} ms`,
      'CPU: dibujo (mediana / p95)': `${pct(this.cpu.dibujo, 0.5).toFixed(1)} / ${pct(this.cpu.dibujo, 0.95).toFixed(1)} ms`,
      'Llamadas de dibujo (máx.)': String(this.calls),
      'Triángulos (máx.)': `${(this.tris / 1e6).toFixed(2)} M`,
      Fotogramas: String(f.length),
    };
  }
}
