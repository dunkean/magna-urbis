import type { GroundModule } from '../module';
import glsl from './landClass.glsl?raw';
import { landClassUniforms } from '../../style/landClasses';
import { smoothstep } from '../../util';
import { season } from './climate';
import { RICE_OFFSETS } from '../../riceCalendar';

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
    uRiceBed: [0.35 + 0.014 * water, 0.288 + 0.129 * water, 0.205 + 0.197 * water, water],
    uRiceLeaf: [0.462 - 0.09 * growth + 0.323 * gold, 0.592 - 0.1 * growth + 0.082 * gold, 0.205 + 0.065 * gold, cover],
  };
}

// The refined land-use classes' materials (style/landClasses.ts), over the parent's paint on Satellite and the Painted map.
export const landClass: GroundModule = {
  name: 'landClass', glsl, requires: ['noise', 'crops'], inputs: ['landClass', 'landDetail'],
  uniforms(ctx) {
    const s = season(ctx);
    const date = s.date - 0.062 * s.rain - 0.036 * smoothstep(2, 12, s.winterCooling);
    const beds = RICE_OFFSETS.map((offset, i) => {
      const { uRiceBed: water, uRiceLeaf: leaf } = paddySeason(Math.max(0, Math.min(1, date + offset)));
      const mature = smoothstep(0.35, 0.51, date + offset);
      const ripe = smoothstep(0.49, 0.64, date + offset);
      // Shallow and turbid pools carry a warmer reflection. Vigorous
      // unripe rice darkens before it turns straw yellow.
      water[0] += 0.061 * (i % 3) * water[3];
      water[1] += 0.041 * (i % 3) * water[3];
      leaf[0] += 0.09 * (1 - mature) - 0.12 * mature + 0.06 * ripe;
      leaf[1] += 0.036 - 0.09 * mature + 0.09 * ripe;
      leaf[2] -= 0.057;
      return { water, leaf };
    });
    return { ...uniforms, uRiceBed: beds.flatMap(b => b.water), uRiceLeaf: beds.flatMap(b => b.leaf) };
  },
};
