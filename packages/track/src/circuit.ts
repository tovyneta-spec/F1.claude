import { buildPathLayout, type PathDecor, type PathLayoutSpec } from './pathLayout';
import type { Track } from './track';

/**
 * Circuito «Sierra 125» (ficticio), según el plano de ambientación del usuario
 * (docs/diseno/sierra-125-decoracion-integral.svg): 18 curvas, 6 sectores
 * temáticos, sentido horario. El plano dice «esquema, no a escala»: se escala a
 * 5,1 km (PLAN §4.2 pide ≈ 5 km) y se suaviza donde es más cerrado que 20 m de radio.
 * Las curvas T1–T18 son las uniones Bézier del plano, donde están sus etiquetas.
 */
export const SIERRA_PATH =
  'M 182.8 449.0 C 279.6 440.0 706.3 431.0 820.0 449.0 C 933.7 467.0 876.2 525.5 865.0 557.0 C 853.8 588.5 756.2 609.5 752.5 638.0 C 748.8 666.5 824.5 695.0 842.5 728.0 C 860.5 761.0 876.2 805.2 860.5 836.0 C 844.8 866.8 784.8 913.2 748.0 912.5 C 711.2 911.8 664.8 823.2 640.0 831.5 C 615.2 839.8 633.2 940.2 599.5 962.0 C 565.8 983.8 483.2 973.2 437.5 962.0 C 391.8 950.8 331.0 923.0 325.0 894.5 C 319.0 866.0 408.2 823.2 401.5 791.0 C 394.8 758.8 292.0 733.2 284.5 701.0 C 277.0 668.8 322.0 606.5 356.5 597.5 C 391.0 588.5 457.8 657.5 491.5 647.0 C 525.2 636.5 565.8 560.0 559.0 534.5 C 552.2 509.0 490.8 489.5 451.0 494.0 C 411.2 498.5 355.8 560.0 320.5 561.5 C 285.2 563.0 262.5 521.8 239.5 503.0 C 216.6 484.2 86.0 458.0 182.8 449.0';

const WALL = { barrier: 'hormigon' as const };
const GRAVEL = (w = 26) => ({ runoff: 'gravel' as const, runoffWidth: w, barrier: 'neumaticos' as const });
const TARMAC = (w = 20) => ({ runoff: 'asphalt' as const, runoffWidth: w, barrier: 'neumaticos' as const });
const WIDE = { curb: 'ancho' as const };

/** Colores de los 6 sectores temáticos del plano. */
export const SIERRA_THEMES = [
  { name: 'Llegada', from: 'meta', to: 'J3', color: '#43a5b6' },
  { name: 'Cantil', from: 'J3', to: 'J6', color: '#c27a49' },
  { name: 'Ola', from: 'J6', to: 'J9', color: '#56a889' },
  { name: 'Cresta', from: 'J9', to: 'J12', color: '#d59a36' },
  { name: 'Terraza', from: 'J12', to: 'J15', color: '#dd7157' },
  { name: 'Viento', from: 'J15', to: 'meta', color: '#438da5' },
];

/** Decoración del plano, en sus coordenadas (se coloca detrás de las barreras). */
export const SIERRA_DECOR: PathDecor[] = [
  { kind: 'jardin', at: [862.2, 413.7] },
  { kind: 'jardin', at: [916.2, 536.8] },
  { kind: 'jardin', at: [806.2, 625.9] },
  { kind: 'jardin', at: [897, 735.3] },
  { kind: 'jardin', at: [910.5, 859] },
  { kind: 'jardin', at: [785.7, 952.6] },
  { kind: 'jardin', at: [672.2, 876.1] },
  { kind: 'jardin', at: [611.9, 1015.6] },
  { kind: 'jardin', at: [419, 1013.8] },
  { kind: 'jardin', at: [285.8, 933.1] },
  { kind: 'jardin', at: [358.1, 824.7] },
  { kind: 'jardin', at: [229.6, 704.1] },
  { kind: 'jardin', at: [307.3, 573] },
  { kind: 'jardin', at: [450.6, 610.2] },
  { kind: 'jardin', at: [567.3, 480.1] },
  { kind: 'jardin', at: [428.9, 443.6] },
  { kind: 'jardin', at: [273, 533.8] },
  { kind: 'jardin', at: [192.8, 474] },
  { kind: 'banderin', at: [535.2, 512.6], color: '#43a5b6' },
  { kind: 'banderin', at: [816, 489.1], color: '#43a5b6' },
  { kind: 'banderin', at: [765.5, 536], color: '#43a5b6' },
  { kind: 'banderin', at: [752.9, 746.2], color: '#c27a49' },
  { kind: 'banderin', at: [792.4, 801.4], color: '#c27a49' },
  { kind: 'banderin', at: [764.8, 828.8], color: '#c27a49' },
  { kind: 'banderin', at: [738.3, 812.4], color: '#56a889' },
  { kind: 'banderin', at: [585, 885], color: '#56a889' },
  { kind: 'banderin', at: [455, 912], color: '#56a889' },
  { kind: 'banderin', at: [398, 867.6], color: '#d59a36' },
  { kind: 'banderin', at: [419.1, 893.8], color: '#d59a36' },
  { kind: 'banderin', at: [369.7, 676.3], color: '#d59a36' },
  { kind: 'banderin', at: [367.7, 679.9], color: '#dd7157' },
  { kind: 'banderin', at: [394.7, 691.2], color: '#dd7157' },
  { kind: 'banderin', at: [610, 623.4], color: '#dd7157' },
  { kind: 'banderin', at: [532.6, 430.1], color: '#438da5' },
  { kind: 'banderin', at: [335.1, 472.7], color: '#438da5' },
  { kind: 'banderin', at: [324.3, 484.1], color: '#438da5' },
  { kind: 'banderin', at: [192.2, 402.9], color: '#43a5b6' },
  { kind: 'escultura-arco', at: [925, 480], label: 'T1 · arco ámbar' },
  { kind: 'escultura-roca', at: [920, 880], label: 'T5 · roca / luz' },
  { kind: 'escultura-ola', at: [400, 1050], label: 'T9 · pabellón ola' },
  { kind: 'escultura-jardin', at: [285, 640], label: 'T13 · jardín' },
  { kind: 'escultura-viento', at: [245, 500], label: 'T17 · viento' },
  { kind: 'portal-meta', at: [502, 449] },
  { kind: 'pantalla-led', at: [403.5, 398] },
  { kind: 'pantalla-led', at: [628.5, 398] },
  { kind: 'plaza-cuadros', at: [179.5, 482] },
  // Fase 10 · grandes hitos de la capa de arte v2 (lejos del asfalto; el cliente los aparta lo que ocupan)
  { kind: 'reloj', at: [925, 425] },
  { kind: 'hotel', at: [803, 300] },
  { kind: 'anillo', at: [672, 735] },
  { kind: 'torre-trofeo', at: [758, 1020] },
  { kind: 'arbol-luces', at: [262, 880] },
  { kind: 'noria', at: [285, 1035] },
  ...[700, 731, 762, 793, 824, 855, 886].map((x) => ({ kind: 'camion', at: [x, 975] as [number, number] })),
  ...([[890, 270], [942, 300], [980, 350], [985, 790], [190, 640], [560, 740], [150, 520]] as [number, number][]).map((at) => ({ kind: 'globo', at })),
];

export const SIERRA: PathLayoutSpec = {
  d: SIERRA_PATH,
  start: [502, 449],
  length: 5100,
  minRadius: 20,
  defaults: { width: 13, runoff: 'grass', runoffWidth: 14, barrier: 'neumaticos' },
  corners: [
    { name: 'T1', joint: 1, outside: GRAVEL(30) },
    { name: 'T2', joint: 2, outside: TARMAC(18) },
    { name: 'T3', joint: 3, outside: TARMAC(22), inside: WIDE },
    { name: 'T4', joint: 4, outside: GRAVEL(24) },
    { name: 'T5', joint: 5, outside: GRAVEL(28), bankDeg: 4 },
    { name: 'T6', joint: 6, outside: TARMAC(22) },
    { name: 'T7', joint: 7, outside: TARMAC(24), inside: WIDE },
    { name: 'T8', joint: 8, outside: GRAVEL(26) },
    { name: 'T9', joint: 9 },
    { name: 'T10', joint: 10, outside: GRAVEL(26), inside: WIDE },
    { name: 'T11', joint: 11, outside: TARMAC(18), inside: WIDE },
    { name: 'T12', joint: 12, outside: GRAVEL(22) },
    { name: 'T13', joint: 13, outside: TARMAC(16) },
    { name: 'T14', joint: 14, outside: TARMAC(16) },
    { name: 'T15', joint: 15, outside: TARMAC(16) },
    { name: 'T16', joint: 16, outside: GRAVEL(24) },
    { name: 'T17', joint: 17, outside: GRAVEL(24) },
    // La etiqueta T18 está antes de la horquilla que da a la recta: se busca el vértice algo después.
    { name: 'T18', joint: 18, shift: 130, search: 70, outside: TARMAC(26), inside: WIDE },
  ],
  zones: [
    // Recta principal: muro de boxes a la izquierda (norte, lado del portal; el carril de boxes queda detrás) y muro a la derecha.
    { from: 'T18>@20', to: 'T1<@-140', width: 15, left: { runoff: 'asphalt', runoffWidth: 2, ...WALL }, right: { runoffWidth: 12, ...WALL } },
    // Cantil: muro de roca por el interior de T4–T6.
    { from: 'T4<@-40', to: 'T6>', right: { runoffWidth: 9, ...WALL } },
    // Túnel del Río Espejo (T8–T9): los muros se acercan poco a poco hasta la bóveda de cristal.
    ...([[14, 30, 11], [30, 44, 7], [44, 162, 3.5], [162, 176, 7], [176, 192, 11]] as const).map(([a, b, w]) => ({
      from: `T8>@${a}`, to: `T8>@${b}`, both: { runoff: 'asphalt' as const, runoffWidth: w, ...WALL },
    })),
    // Cresta: pista más estrecha.
    { from: 'T10<@-60', to: 'T12>@40', width: 12 },
  ],
  // Altimetría: llegada llana, sube por el cantil, baja a la ola, cresta en T12–T13 y bajada por terraza y viento.
  elevation: [
    ['meta', 12], ['T1<', 12], ['T2', 10], ['T3', 8], ['T4', 15], ['T5', 22], ['T6', 27], ['T7', 22], ['T8', 14],
    ['T9', 9], ['T10', 14], ['T11', 23], ['T12', 32], ['T13', 35], ['T14', 30], ['T15', 25], ['T16', 21], ['T17', 17], ['T18', 13],
  ],
  themes: SIERRA_THEMES,
  decor: SIERRA_DECOR,
  meta: {
    name: 'Sierra 125',
    // Tres sectores de cronometraje que agrupan los seis temáticos de dos en dos.
    sectors: [0, 'J6', 'J12'],
    drsZones: [['T18>@80', 'T1<@-110'], ['T8>@40', 'T10<@-90']],
    drsDetection: ['T18<@-60', 'T8<@-50'],
    gridStart: 'meta@-15',
    pits: { from: 'meta@-260', to: 'meta@140', side: 1 },
    tunnel: { from: 'T8>@62', to: 'T8>@146' },
    cutZones: [
      { name: 'Enlazadas de la Cresta (T10–T11)', from: 'T10<', to: 'T11>' },
      { name: 'Eses de la Terraza (T13–T15)', from: 'T13<', to: 'T15>' },
    ],
  },
};

export function createSierra(): Track {
  return buildPathLayout(SIERRA);
}
