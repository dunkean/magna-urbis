/**
 * The distance to the coast (terrainWater.ts, `seaDistanceSurface`) while a brush moves the shore: measured again in a
 * window around the change, so that the sea takes its colours along the new shore as fast as the relief is redrawn.
 */
import { coastDistances } from '../../../rust/bridge/renderGeometry';
import { noteHeightPatch, type GridRect } from './heightPatch';
import { SHORE_DETAIL_REACH, shoreOffset } from './shoreDetail';

interface Raster {
  x: number;
  y: number;
  width: number;
  n: number;
  data: Float32Array;
}
/** Metres around a change in which the sea follows it, at most this share of the map. */
const REACH = 700;
const REACH_SHARE = 0.12;

/** Cubic B-spline weights of four samples and of their slope, for each pixel of one side of the window. */
function taps(side: number, from: number, cells: number, n: number): { at: Int32Array; weight: Float64Array; slope: Float64Array } {
  const at = new Int32Array(side * 4),
    weight = new Float64Array(side * 4),
    slope = new Float64Array(side * 4);
  for (let i = 0; i < side; i++) {
    const g = (from + i + 0.5) * cells - 0.5,
      base = Math.floor(g),
      t = g - base;
    weight.set([(1 - t) ** 3 / 6, (3 * t ** 3 - 6 * t * t + 4) / 6, (-3 * t ** 3 + 3 * t * t + 3 * t + 1) / 6, t ** 3 / 6], i * 4);
    slope.set([-((1 - t) ** 2) / 2, (3 * t * t - 4 * t) / 2, (-3 * t * t + 2 * t + 1) / 2, (t * t) / 2], i * 4);
    for (let k = 0; k < 4; k++) at[i * 4 + k] = Math.max(0, Math.min(n - 1, base + k - 1));
  }
  return { at, weight, slope };
}
/** The relief as the display draws it (cubic spline of the grid, with the fine detail of the shore) in a square window of
 * pixels `cells` grid cells wide. */
function drawnHeights(field: Raster, x0: number, y0: number, side: number, cells: number): Float32Array {
  const { data, n } = field,
    cell = field.width / n,
    out = new Float32Array(side * side),
    across = taps(side, x0, cells, n),
    down = taps(side, y0, cells, n);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      let h = 0,
        hx = 0,
        hy = 0;
      for (let j = y * 4; j < y * 4 + 4; j++) {
        const row = down.at[j] * n;
        let sum = 0,
          change = 0;
        for (let i = x * 4; i < x * 4 + 4; i++) {
          const value = data[row + across.at[i]];
          sum += value * across.weight[i];
          change += value * across.slope[i];
        }
        h += sum * down.weight[j];
        hx += change * down.weight[j];
        hy += sum * down.slope[j];
      }
      const rise = Math.hypot(hx, hy);
      out[y * side + x] = Math.abs(h) < rise * SHORE_DETAIL_REACH ? h + shoreOffset(field.x + (x0 + x + 0.5) * cells * cell, field.y + (y0 + y + 0.5) * cells * cell, h, rise / cell, cell) : h;
    }
  return out;
}

/** `coast` once the heights of `field` changed inside `rect` (its cells): a new raster, noted as a local edit of the old one. */
export function movedCoast(coast: Raster, field: Raster, rect: GridRect): Raster {
  const pixel = coast.width / coast.n,
    cells = field.n / coast.n,
    reach = Math.ceil(Math.min(REACH, coast.width * REACH_SHARE) / pixel),
    left = Math.floor(rect.x0 / cells) - reach,
    top = Math.floor(rect.y0 / cells) - reach,
    side = Math.min(coast.n, Math.ceil(Math.max(rect.x1 - rect.x0 + 1, rect.y1 - rect.y0 + 1) / cells) + 2 * reach),
    x0 = Math.max(0, Math.min(coast.n - side, left)),
    y0 = Math.max(0, Math.min(coast.n - side, top)),
    near = coastDistances(drawnHeights(field, x0, y0, side, cells), side, pixel, coast.width),
    data = coast.data.slice(),
    edge = (at: number, from: number): number => Math.min(from ? at + 0.5 : Infinity, from + side < coast.n ? side - at - 0.5 : Infinity);
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const own = near[y * side + x],
        far = Math.abs(own),
        at = (y0 + y) * coast.n + x0 + x,
        clear = Math.min(edge(x, x0), edge(y, y0)) * pixel;
      // A shore outside the window can be nearer than the one found inside: past its edge, the distance known before says it.
      data[at] = far <= clear || own > 0 !== data[at] > 0 ? own : Math.sign(own) * Math.max(clear, Math.min(far, Math.abs(data[at])));
    }
  noteHeightPatch(coast.data, data, { x0, y0, x1: x0 + side - 1, y1: y0 + side - 1 });
  return { ...coast, data };
}
