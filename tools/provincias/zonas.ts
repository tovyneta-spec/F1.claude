/** Tiempos ideales de los atajos vigilados de cada provincia → packages/track/src/provincias.zonas.ts. Repetir si cambian los trazados o el coche. */
import fs from 'node:fs';
import path from 'node:path';
import { computeRacingLine, computeSpeedProfile, createProvince, cutZoneIdealTimes, PROVINCES } from '@v10/track';
import { carConfig } from '../../config/car.config';

const rows = PROVINCES.map((p) => { const t = createProvince(p.id), l = computeRacingLine(t); return `  '${p.id}': [${cutZoneIdealTimes(t, computeSpeedProfile(t, carConfig, 0.92, l), l.ds).map((v) => v.toFixed(3)).join(', ')}],`; });
fs.writeFileSync(path.join(import.meta.dirname, '../../packages/track/src/provincias.zonas.ts'), `/** Generado por tools/provincias/zonas.ts: no editar a mano. Segundos ideales de cada atajo vigilado. */
export const PROVINCE_ZONES: Record<string, number[]> = {
${rows.join('\n')}
};
`);
