/**
 * Which tier of baked ground tiles a square of a tilted frame is draped with (contract.ts). Called by the draped
 * ground for each square it draws.
 */
import type { TerrainHeights } from './heights';

/** Octaves of screen density a square's tier holds past the edges of its range before it changes: a camera that
 * moves a little, or a square that sits on a boundary, does not switch tiers back and forth. */
const HYSTERESIS = 0.25;

/** The tier of the tiles for a square whose nearest corner is `depth` metres along the view axis of a camera of focal
 * length `focal` (device pixels): the coarsest tier whose density is at least the density of the screen there, which
 * is the rule of the top view (tiles minified by less than 2 across the view axis, never magnified) and gives its tier
 * when the camera looks straight down. Capped at the tier of the square (one tile holds it) and at the finest tier
 * baked. Tier k has `tilePixels * 2^k / mapSize` pixels per metre. `previous`: the tier the square had in the last
 * frame (-1: none), kept while the density stays within HYSTERESIS of its range. */
export function drapeTier(focal: number, depth: number, mapSize: number, tilePixels: number, squareTier: number, finestTier: number, previous = -1): number {
  const level = Math.log2(focal / depth / (tilePixels / mapSize)),
    cap = Math.min(squareTier, finestTier);
  if (previous >= 0 && previous <= cap && level <= previous + HYSTERESIS && level > previous - 1 - HYSTERESIS) return previous;
  return Math.max(0, Math.min(Math.ceil(level - 1e-9), cap));
}

/** Finest subdivision needed to carry a tilted view's textures, even on a coarse height grid.
 * Patch coordinates are unsigned 16-bit indices into each axis of the quadtree. */
export function drapeLevels(focal: number, eyeHeight: number, mapSize: number, tilePixels: number, finestTier: number): number {
  return drapeTier(focal, Math.max(.01, eyeHeight), mapSize, tilePixels, 16, finestTier);
}

/** Equivalent depth for a square's projected pixel area. A ground texel at grazing incidence covers eyeHeight / depth
 * times the area of a face-on texel: distant flat squares take that area, so refining the foreground does not also
 * fill the cache with strips near the horizon. `relief`, the square's height range over its side, is the slope it may
 * hold: a slope turns the ground towards the eye (no grazing loss) and stretches the top-down texels along it, by up to
 * a tier. Cliffs at the side of a low view were draped as flat ground seen edge on, several tiers too coarse (fb4 SA2). */
export function drapeFootprintDepth(depth: number, eyeHeight: number, relief = 0): number {
  // Half the range: only the slopes that face the eye gain, and the range overstates the slope of a large square.
  const incidence = Math.min(1, eyeHeight / depth + 0.5 * relief);
  return depth / (Math.sqrt(incidence) * Math.min(2, Math.hypot(1, relief)));
}

/** Control points a side beyond which a square's relief range is the map's. */
const RANGE_CELLS = 48;
/** The shore offset of a coastal relief (shoreDetail.ts) stays under the local slope times a cell times its reach and
 * amplitudes: twice the local control range bounds it. */
const SHORE_MARGIN = 2;

/** The lowest and highest drawn ground (metres, exaggerated, before the tilt's rise) over squares of the map, cached by
 * square key for one relief and shaped ground: an unmoved camera reselecting its squares does not scan the relief again. */
export class SquareRanges {
  readonly range = new Float64Array(2);
  private readonly known = new Map<number, [number, number]>();
  private heights?: TerrainHeights;
  private shape?: TerrainHeights['shape'];

  /** Into `range`: the heights over the square (x, y, span) can lie within the range of the relief control points whose
   * spline support meets it (the spline stays within them), plus the shaped ground's own range. A square over more than
   * RANGE_CELLS control points a side takes the map's range: such a square is far and large, on screen anyway. */
  of(heights: TerrainHeights, key: number, x: number, y: number, span: number): Float64Array {
    const range = this.range;
    if (this.heights !== heights || this.shape !== heights.shape) {
      this.known.clear();
      this.heights = heights;
      this.shape = heights.shape;
    }
    const known = this.known.get(key);
    if (known) {
      [range[0], range[1]] = known;
      return range;
    }
    const n = heights.n,
      scale = n / heights.width;
    const i0 = Math.max(0, Math.floor(x * scale - 0.5) - 1),
      i1 = Math.min(n - 1, Math.ceil((x + span) * scale - 0.5) + 2),
      j0 = Math.max(0, Math.floor(y * scale - 0.5) - 1),
      j1 = Math.min(n - 1, Math.ceil((y + span) * scale - 0.5) + 2);
    let low = heights.low,
      high = heights.high;
    if (i1 - i0 <= RANGE_CELLS && j1 - j0 <= RANGE_CELLS) {
      let a = Infinity,
        b = -Infinity;
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const value = heights.data[j * n + i];
          if (value < a) a = value;
          if (value > b) b = value;
        }
      // A coastal relief adds the fractal shore offset near sea level (heights.ts), bounded by the local relief.
      const shore = heights.shore && a <= b - a && b >= a - b ? (b - a) * SHORE_MARGIN : 0;
      low = Math.max(a - shore, heights.floor) * heights.exaggeration;
      high = Math.max(b + shore, heights.floor) * heights.exaggeration;
    }
    range[0] = low + (heights.shape?.low ?? 0) * heights.exaggeration;
    range[1] = high + (heights.shape?.high ?? 0) * heights.exaggeration;
    this.known.set(key, [range[0], range[1]]);
    return range;
  }
}
