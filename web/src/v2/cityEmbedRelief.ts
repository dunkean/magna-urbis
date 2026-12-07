/** The colored plan's relief: a multiply hillshade of the retained heights, computed once in the worker (a few thousand
 * cells) and drawn as one low-resolution image under the plan's ink. */
import type { World } from '../gen/types';

export interface PlanRelief {
  /** Side of the square image covering the whole map. */
  n: number;
  /** Multiply value per cell, 255 = unchanged. */
  shade: Uint8Array;
}

/** Lowest and highest dry ground (m): what the relief actually generated. */
export function landHeightRange(world: World): [number, number] {
  let min = Infinity,
    max = -Infinity;
  for (const z of world.terrain.height.data) {
    const land = Math.max(0, z);
    if (land < min) min = land;
    if (land > max) max = land;
  }
  return Number.isFinite(min) ? [min, max] : [0, 0];
}

/** Undefined for a flat map: a range of a few metres would only show noise. `exaggeration` steepens the slopes. */
export function planRelief(world: World, exaggeration = 4, minRange = 4): PlanRelief | undefined {
  const { w, h, data } = world.terrain.height;
  const [min, max] = landHeightRange(world);
  if (w < 3 || h !== w || !(max - min >= minRange)) return undefined;
  const cell = world.mapSize / w,
    shade = new Uint8Array(w * w);
  // Light from the north-west, 45° high; the flat value maps to 255 so only the slopes facing away darken.
  const light = [-0.5, -0.5, Math.SQRT1_2],
    at = (x: number, y: number) => Math.max(0, data[Math.min(w - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))]);
  for (let y = 0; y < w; y++)
    for (let x = 0; x < w; x++) {
      const dx = ((at(x + 1, y) - at(x - 1, y)) * exaggeration) / (2 * cell),
        dy = ((at(x, y + 1) - at(x, y - 1)) * exaggeration) / (2 * cell);
      const length = Math.hypot(dx, dy, 1),
        lambert = (-dx * light[0] - dy * light[1] + light[2]) / length;
      shade[y * w + x] = Math.round(255 * Math.min(1, Math.max(0.5, 1 - 1.4 * (light[2] - lambert))));
    }
  return { n: w, shade };
}
