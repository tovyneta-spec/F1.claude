import { V3 } from '@v10/shared';
import type { MaterialId } from '../../../config/car.config';

export interface SurfaceSample {
  height: number;
  normal: V3;
  material: MaterialId;
}

/** Superficie consultable: la implementa el circuito (o un plano en los tests). */
export interface Surface {
  sample(x: number, z: number, out: SurfaceSample): void;
}

export const newSample = (): SurfaceSample => ({ height: 0, normal: new V3(0, 1, 0), material: 'asphalt' });

/** Plano infinito de asfalto (pista de pruebas en los tests). */
export class FlatSurface implements Surface {
  constructor(private height = 0, private material: MaterialId = 'asphalt') {}
  sample(_x: number, _z: number, out: SurfaceSample): void {
    out.height = this.height;
    out.normal.set(0, 1, 0);
    out.material = this.material;
  }
}
