import type { GroundModule } from '../module';
import glsl from './landClass.glsl?raw';
import { landClassUniforms } from '../../style/landClasses';
import { smoothstep } from '../../util';
import { season } from './climate';

const uniforms = landClassUniforms();

/** Albedo and water/leaf fractions. The rice stand closes over the water
 * before drainage, then leaves straw on damp soil (world/cropPlants.ts). */
export function paddySeason(date: number) {
  const water = smoothstep(0.08, 0.19, date) * (1 - smoothstep(0.49, 0.66, date));
  const growth = smoothstep(0.16, 0.45, date);
  const gold = smoothstep(0.51, 0.66, date);
  const cut = smoothstep(0.66, 0.73, date);
  const cover = (0.09 + 0.8 * growth) * (1 - 0.74 * cut);
  return {
    uRiceBed: [0.35 - 0.06 * water, 0.288 + 0.157 * water, 0.205 + 0.268 * water, water],
    uRiceLeaf: [0.462 - 0.09 * growth + 0.323 * gold, 0.592 - 0.1 * growth + 0.082 * gold, 0.205 + 0.065 * gold, cover],
  };
}

// The refined land-use classes' materials (style/landClasses.ts), over the parent's paint on Satellite and the Painted map.
export const landClass: GroundModule = {
  name: 'landClass', glsl, requires: ['noise', 'crops'], inputs: ['landClass', 'landDetail'],
  uniforms(ctx) {
    const s = season(ctx);
    const date = s.date - 0.062 * s.rain - 0.036 * smoothstep(2, 12, s.winterCooling);
    return { ...uniforms, ...paddySeason(date) };
  },
};
