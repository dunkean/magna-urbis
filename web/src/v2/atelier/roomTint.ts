/** Marks one room in a built cutaway, so choosing a room never rebuilds the mesh. */
import { polygonContains } from '../../gen/core/geom';
import { STRIDE, type HouseModel } from '../interiors/model';
import type { Point } from './types';

const TRIANGLE = 3 * STRIDE;

/** Tints the floor of a room, `height` above the origin of the model. Returns what restores it. */
export function tintRoom({ data, centre }: HouseModel, outline: Point[], height: number): () => void {
  const plain: [number, Float32Array][] = [];
  for (let i = 0; i < data.length; i += TRIANGLE) {
    const corners = [i, i + STRIDE, i + 2 * STRIDE];
    // A floor faces up and has a flooring pattern, unlike the hidden base of a wall at the same height.
    if (data[i + 4] !== 1 || !data[i + 11] || corners.some(k => Math.abs(data[k + 1] - height) > 1e-4)) continue;
    const middle = { x: centre.x + corners.reduce((sum, k) => sum + data[k], 0) / 3, y: centre.y + corners.reduce((sum, k) => sum + data[k + 2], 0) / 3 };
    if (!polygonContains(outline, middle)) continue;
    for (const k of corners) {
      const colour = data.subarray(k + 6, k + 9);
      plain.push([k + 6, colour.slice()]);
      colour.set([colour[0] * 0.35, colour[1] * 0.35 + 0.45, colour[2] * 0.35 + 0.4]);
    }
  }
  return () => {
    for (const [at, colour] of plain) data.set(colour, at);
  };
}
