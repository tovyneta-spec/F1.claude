/**
 * Las 10 decoraciones ficticias (equipos inventados). Solo datos: el cliente las
 * pinta sobre el atlas de la carrocería y el servidor usa el color principal
 * para identificar a cada jugador.
 */
export type LiveryPattern = 'stripe' | 'gradient' | 'split' | 'chevron' | 'bands' | 'arrow';

export interface Livery {
  team: string;
  number: number;
  /** Colores en hexadecimal: base, secundario, detalle. */
  base: number;
  second: number;
  accent: number;
  pattern: LiveryPattern;
  /** Colores del casco (base y franja) y del mono. */
  helmet: [number, number];
  suit: number;
}

export const LIVERIES: readonly Livery[] = [
  { team: 'Cobalto Racing', number: 4, base: 0x1f6feb, second: 0xf4f4f0, accent: 0xffc400, pattern: 'stripe', helmet: [0xffffff, 0x1f6feb], suit: 0x1b3f8c },
  { team: 'Escarlata GP', number: 7, base: 0xe5484d, second: 0x1a1a1a, accent: 0xf4f4f0, pattern: 'split', helmet: [0xe5484d, 0xffffff], suit: 0x9e1c22 },
  { team: 'Boreal', number: 12, base: 0x30a46c, second: 0x0f2e22, accent: 0xd8f34a, pattern: 'gradient', helmet: [0xd8f34a, 0x30a46c], suit: 0x1d5e40 },
  { team: 'Ámbar Motorsport', number: 18, base: 0xf5a524, second: 0x202020, accent: 0xffffff, pattern: 'chevron', helmet: [0x202020, 0xf5a524], suit: 0x202020 },
  { team: 'Nébula', number: 21, base: 0x8e4ec6, second: 0xf2c6ff, accent: 0x111111, pattern: 'bands', helmet: [0xf2c6ff, 0x8e4ec6], suit: 0x4c2275 },
  { team: 'Marea Azul', number: 25, base: 0x12a594, second: 0x0b2b3a, accent: 0xffffff, pattern: 'arrow', helmet: [0xffffff, 0x12a594], suit: 0x0b2b3a },
  { team: 'Vértice', number: 30, base: 0xd6409f, second: 0x161616, accent: 0x7ad8ff, pattern: 'stripe', helmet: [0x161616, 0xd6409f], suit: 0x161616 },
  { team: 'Índigo Works', number: 33, base: 0x6e56cf, second: 0xffffff, accent: 0xff7a59, pattern: 'split', helmet: [0xffffff, 0x6e56cf], suit: 0x3a2b80 },
  { team: 'Fénix', number: 47, base: 0xf76b15, second: 0xffd166, accent: 0x1a1a1a, pattern: 'gradient', helmet: [0xffd166, 0xf76b15], suit: 0x8a3609 },
  { team: 'Plata Ingeniería', number: 51, base: 0xa6aab0, second: 0x1c1f24, accent: 0x00c2a8, pattern: 'chevron', helmet: [0x1c1f24, 0x00c2a8], suit: 0x1c1f24 },
];
