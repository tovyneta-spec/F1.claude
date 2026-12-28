import { buildLayout } from './builder';
import type { Track } from './track';

/**
 * Pista de pruebas de la fase 2 (provisional, no es el circuito definitivo).
 * Recta de 2 km para punta y frenada, horquilla con grava, enlazadas rápidas,
 * diagonal larga, chicane, cambio de rasante, curva peraltada y curva media.
 */
export function createTestTrack(): Track {
  return buildLayout({
    halfWidth: 7,
    defaultRunoff: 'grass',
    segments: [
      { kind: 'straight', length: 2000, label: 'Recta principal' },
      { kind: 'arc', radius: 18, angleDeg: 180, runoffOutside: 'gravel', runoffInside: 'grass', label: 'Horquilla' },
      { kind: 'straight', length: 'solve' },
      { kind: 'arc', radius: 150, angleDeg: -30, label: 'Rápida derecha' },
      { kind: 'straight', length: 'solve', label: 'Diagonal' },
      { kind: 'arc', radius: 150, angleDeg: 30, label: 'Rápida izquierda' },
      { kind: 'straight', length: 250 },
      { kind: 'arc', radius: 25, angleDeg: -50, runoffOutside: 'asphalt', label: 'Chicane' },
      { kind: 'arc', radius: 25, angleDeg: 50, runoffOutside: 'asphalt' },
      { kind: 'straight', length: 300, label: 'Rasante' },
      { kind: 'arc', radius: 90, angleDeg: 90, bankDeg: 8, label: 'Peraltada' },
      { kind: 'straight', length: 300 },
      { kind: 'arc', radius: 50, angleDeg: 90, label: 'Media' },
    ],
    elevation: [
      [0, 0], [0.4, 0], [0.47, -4], [0.6, -6], [0.7, 2], [0.73, 6], [0.76, 1], [0.86, 0], [1, 0],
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
