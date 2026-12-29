/** Los 10 pilotos ficticios de los bots: uno por decoración, cada uno con su carácter. */
export interface BotProfile {
  name: string;
  style: string;
  /** Ganas de adelantar (0-1): se lanza desde más lejos y con menos ventaja. */
  attack: number;
  /** Cuánto cierra el interior cuando le atacan (0-1). */
  defend: number;
  /** Multiplica la probabilidad de fallo. */
  errors: number;
  /** Variación del ritmo sobre la dificultad (−0,01 = 1 % más lento). */
  pace: number;
  /** Reacción al apagarse el semáforo (s). */
  reaction: number;
}

export const BOTS: readonly BotProfile[] = [
  { name: 'Leo Varsky', style: 'constante', attack: 0.45, defend: 0.5, errors: 0.4, pace: 0, reaction: 0.26 },
  { name: 'Iris Montcada', style: 'agresiva', attack: 1, defend: 0.8, errors: 1.7, pace: 0.008, reaction: 0.2 },
  { name: 'Tadeo Rulfi', style: 'defensivo', attack: 0.35, defend: 1, errors: 0.8, pace: -0.018, reaction: 0.3 },
  { name: 'Kaia Brandt', style: 'rápida', attack: 0.7, defend: 0.5, errors: 1, pace: 0.012, reaction: 0.24 },
  { name: 'Bruno Salcedo', style: 'kamikaze', attack: 1, defend: 0.3, errors: 2.4, pace: 0.005, reaction: 0.17 },
  { name: 'Mei Arakawa', style: 'metódica', attack: 0.55, defend: 0.4, errors: 0.3, pace: -0.003, reaction: 0.28 },
  { name: 'Otto Lindqvist', style: 'prudente', attack: 0.2, defend: 0.25, errors: 0.5, pace: -0.01, reaction: 0.38 },
  { name: 'Zoe Ferrán', style: 'oportunista', attack: 0.85, defend: 0.45, errors: 0.9, pace: 0.002, reaction: 0.22 },
  { name: 'Dario Vexler', style: 'nervioso', attack: 0.75, defend: 0.7, errors: 2, pace: 0.004, reaction: 0.19 },
  { name: 'Ximena Cor', style: 'veterana', attack: 0.6, defend: 0.85, errors: 0.5, pace: -0.006, reaction: 0.25 },
];

export type Difficulty = 'muyfacil' | 'facil' | 'media' | 'dificil';
export const DIFFICULTIES: Record<Difficulty, { name: string; /** Ritmo sobre la vuelta ideal. */ pace: number; /** Fallos por vuelta de un piloto medio. */ errorsPerLap: number; /** Los que se escapan levantan el pie hasta que llegue un jugador. */ waits?: boolean }> = {
  muyfacil: { name: 'Muy fácil', pace: 0.78, errorsPerLap: 0.5, waits: true },
  facil: { name: 'Fácil', pace: 0.93, errorsPerLap: 0.7 },
  media: { name: 'Media', pace: 0.97, errorsPerLap: 0.35 },
  dificil: { name: 'Difícil', pace: 1, errorsPerLap: 0.15 },
};
/** Los bots usan los identificadores 201-210: 201 + decoración. */
export const BOT_ID = 201;
export const MAX_CARS = 10;
