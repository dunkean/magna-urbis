import type { FrameCamera } from './contract';
/**
 * Which tier of baked ground tiles a square of a tilted frame is draped with (contract.ts). Called by the draped
 * ground for each square it draws.
 */
import type { TerrainHeights } from './heights';
import { SHAPE_BLOCK } from './shapeNodes';

/** Octaves of screen density a square's tier holds past the edges of its range before it changes: a camera that
 * moves a little, or a square that sits on a boundary, does not switch tiers back and forth. */
const HYSTERESIS = 0.25;

/** A visible tile's place in the tilted bake queue. Depth leads and the view centre breaks ties over a short depth band. */
export function drapePriority(depth: number, focusDepth: number, centreOffset: number): number {
  return depth + 0.125 * focusDepth * Math.min(1, centreOffset);
}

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
  return drapeTier(focal, Math.max(0.01, eyeHeight), mapSize, tilePixels, 16, finestTier);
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
/** Squares whose ranges a generation of the cache holds: several selections of patches.ts (MAX_PATCHES squares at
 * most), so a camera that moves keeps the squares it comes back to, while a long flight keeps two generations at most. */
const RANGE_GENERATION = 4096;

/** The lowest and highest drawn ground (metres, exaggerated, before the tilt's rise) over squares of the map, cached by
 * square key for one relief and shaped ground: an unmoved camera reselecting its squares does not scan the relief again.
 * Two generations of RANGE_GENERATION squares: a full one becomes the older, a square found there is carried into the
 * newer, and the older is dropped at the next turn. A range depends only on its square and the relief, so a square
 * dropped and asked again gets the same one. */
export class SquareRanges {
  readonly range = new Float64Array(2);
  private known = new Map<number, [number, number]>();
  private older = new Map<number, [number, number]>();
  private heights?: TerrainHeights;
  private shape?: TerrainHeights['shape'];
  private revision = -1;

  /** Into `range`: the heights over the square (x, y, span) can lie within the range of the relief control points whose
   * spline support meets it (the spline stays within them), plus the shaped ground's own range. A square over more than
   * RANGE_CELLS control points a side takes the map's range: such a square is far and large, on screen anyway. */
  of(heights: TerrainHeights, key: number, x: number, y: number, span: number): Float64Array {
    const range = this.range;
    if (this.heights !== heights || this.shape !== heights.shape || this.revision !== heights.revision) {
      this.revision = heights.revision;
      this.known.clear();
      this.older.clear();
      this.heights = heights;
      this.shape = heights.shape;
    }
    let known = this.known.get(key);
    if (!known && (known = this.older.get(key))) this.keep(key, known);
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
      const local = span * scale <= 4;
      let a = Infinity,
        b = -Infinity,
        dx = 0,
        dy = 0;
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const value = heights.data[j * n + i];
          if (value < a) a = value;
          if (value > b) b = value;
          if (local) {
            if (i > i0) dx = Math.max(dx, Math.abs(value - heights.data[j * n + i - 1]));
            if (j > j0) dy = Math.max(dy, Math.abs(value - heights.data[(j - 1) * n + i]));
          }
        }
      // A coastal relief adds the fractal shore offset near sea level (heights.ts), bounded by the local relief.
      const shore = heights.shore && a <= b - a && b >= a - b ? (b - a) * SHORE_MARGIN : 0;
      low = Math.max(a - shore, heights.floor) * heights.exaggeration;
      high = Math.max(b + shore, heights.floor) * heights.exaggeration;
      if (local && !shore && high > low) {
        // A cubic B-spline derivative is a convex combination of adjacent
        // control differences per cell. Bound both axes over the entire
        // support, including ridges whose gradient vanishes at the centre.
        // Near the eye a patch can be much smaller than a control cell.
        const centre = heights.naturalAt(x + span / 2, y + span / 2);
        const reach = 0.5 * (dx + dy) * span * scale * heights.exaggeration + 0.01;
        low = Math.max(low, centre - reach);
        high = Math.min(high, centre + reach);
      }
    }
    // A cut on the far side of the map cannot affect an unshaped patch.
    // Limit this lookup to the small squares that benefit most from it.
    const shape = heights.shape;
    let shaped = span > SHAPE_BLOCK;
    if (shape && !shaped) {
      for (let j = Math.floor(y / SHAPE_BLOCK); j <= Math.floor((y + span) / SHAPE_BLOCK) && j < shape.side; j++) for (let i = Math.floor(x / SHAPE_BLOCK); i <= Math.floor((x + span) / SHAPE_BLOCK) && i < shape.side; i++) if (shape.index[j * shape.side + i] >= 0) shaped = true;
    }
    range[0] = low + (shaped && shape ? shape.low * heights.exaggeration : 0);
    range[1] = high + (shaped && shape ? shape.high * heights.exaggeration : 0);
    this.keep(key, [range[0], range[1]]);
    return range;
  }

  /** Number of squares held, both generations (tests). */
  get size(): number {
    return this.known.size + this.older.size;
  }

  private keep(key: number, value: [number, number]): void {
    if (this.known.size >= RANGE_GENERATION) {
      const dropped = this.older;
      this.older = this.known;
      this.known = dropped;
      dropped.clear();
    }
    this.known.set(key, value);
  }
}

/** Clip w of the near plane the boxes of tilted squares are cut at (squareOnScreen). */
const NEAR_W = 1e-3;
/** The twelve edges of a box whose corner c has x = c & 1, y = c >> 1 & 1, z = c >> 2. */
const BOX_EDGES = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];

/** Test the relief box once before either tile source records demand or protects storage. */
export function squareOnScreen(camera: FrameCamera, sx: number, sy: number, span: number, low: number, high: number, clip: Float64Array): boolean {
  const { target: t, targetViewProjection: m, rise } = camera;
  const z0 = low * rise - t[2],
    z1 = high * rise - t[2];
  for (let c = 0; c < 8; c++) {
    const x = (sx + (c & 1)) * span - t[0],
      y = (sy + ((c >> 1) & 1)) * span - t[1],
      z = c & 4 ? z1 : z0;
    clip[c * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
    clip[c * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    clip[c * 3 + 2] = m[3] * x + m[7] * y + m[11] * z + m[15];
  }
  // The bounding rectangle on screen of the box clipped by the near plane w = NEAR_W: its corners in front, and the
  // points where its edges cross that plane. A box wholly behind it is not on screen.
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  const add = (x: number, y: number, w: number): void => {
    minX = Math.min(minX, x / w);
    maxX = Math.max(maxX, x / w);
    minY = Math.min(minY, y / w);
    maxY = Math.max(maxY, y / w);
  };
  for (let c = 0; c < 8; c++) if (clip[c * 3 + 2] > NEAR_W) add(clip[c * 3], clip[c * 3 + 1], clip[c * 3 + 2]);
  for (let e = 0; e < 24; e += 2) {
    const a = BOX_EDGES[e] * 3,
      b = BOX_EDGES[e + 1] * 3,
      wa = clip[a + 2],
      wb = clip[b + 2];
    if (wa > NEAR_W === wb > NEAR_W) continue;
    const k = (wa - NEAR_W) / (wa - wb);
    add(clip[a] + (clip[b] - clip[a]) * k, clip[a + 1] + (clip[b + 1] - clip[a + 1]) * k, NEAR_W);
  }
  return maxX >= -1 && minX <= 1 && maxY >= -1 && minY <= 1;
}
