import { buildLayout } from './builder';
import type { Track } from './track';

/**
 * Pista de pruebas de la fase 2 (se sigue usando en algunos tests de físicas y
 * de red). Recta de 2 km, horquilla con grava, enlazadas rápidas, diagonal,
 * chicane, cambio de rasante, curva peraltada y curva media.
 */
export function createTestTrack(): Track {
  return buildLayout({
    defaults: { width: 14, runoff: 'grass', runoffWidth: 18, barrier: 'neumaticos' },
    segments: [
      { kind: 'straight', length: 2000, label: 'Recta principal', y: 0 },
      { kind: 'arc', radius: 18, angleDeg: 180, outside: { runoff: 'gravel' }, label: 'Horquilla', y: -2 },
      { kind: 'straight', length: 'solve', y: -5 },
      { kind: 'arc', radius: 150, angleDeg: -30, label: 'Rápida derecha' },
      { kind: 'straight', length: 'solve', label: 'Diagonal', y: -6 },
      { kind: 'arc', radius: 150, angleDeg: 30, label: 'Rápida izquierda', y: 1 },
      { kind: 'straight', length: 250 },
      { kind: 'arc', radius: 25, angleDeg: -50, outside: { runoff: 'asphalt' }, label: 'Chicane' },
      { kind: 'arc', radius: 25, angleDeg: 50, outside: { runoff: 'asphalt' }, y: 2 },
      { kind: 'straight', length: 300, label: 'Rasante', y: 5 },
      { kind: 'arc', radius: 90, angleDeg: 90, bankDeg: 8, label: 'Peraltada', y: 1 },
      { kind: 'straight', length: 300 },
      { kind: 'arc', radius: 50, angleDeg: 90, label: 'Media', y: 0 },
    ],
    meta: {
      name: 'Pista de pruebas',
      sectors: [0, 0.34, 0.68],
      drsZones: [[0.05, 0.4]],
      drsDetection: [0.97],
      gridStart: 0.04,
    },
  });
}
