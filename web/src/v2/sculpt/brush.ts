/**
 * Relief brushes on one square height grid (metres at cell centres), without the DOM or the world.
 *
 * They are built to leave the ground looking like ground:
 * - raise and lower carry a relief-scale noise proportional to the height they move, so a hill gets spurs and hollows
 *   instead of a smooth dome;
 * - smooth and flatten work on the broad shape and give the fine grain of the ground back;
 * - no stroke makes a slope steeper than MAX_SLOPE unless the ground already was;
 * - `weight` fades the brush towards what must not move (water, farms, towns), so it never leaves a step there.
 */
import type { GridRect } from '../../render/heightPatch';

export type SculptTool = 'raise' | 'lower' | 'smooth' | 'flatten' | 'roughen' | 'restore';
export const SCULPT_TOOLS: readonly SculptTool[] = ['raise', 'lower', 'smooth', 'flatten', 'roughen', 'restore'];

export interface SculptBrush {
  tool: SculptTool;
  /** Metres. */
  radius: number;
  /** Metres moved at the centre by one pass (raise, lower), height of the relief added (roughen). The others read it as a share of 60 m. */
  strength: number;
  /** 0: soft over the whole radius, 1: full strength up to the edge. */
  hardness: number;
}
export interface SculptGrid {
  n: number;
  /** Metres per cell. */
  cell: number;
  values: Float32Array;
}
/** Steepest slope a stroke makes (rise over run, 42 degrees). */
export const MAX_SLOPE = 0.9;
/** Dabs a pass over a point adds up to about one full strength. */
const DABS_PER_PASS = 5;
/** Share of the fine grain that smooth and flatten keep. */
const KEPT_GRAIN = 0.7;
const FULL_STRENGTH = 60;

const smoothstep = (t: number): number => {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
};

function hash(x: number, y: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
/** Smooth value noise in -1..1 on a lattice of unit cells. */
function noise(x: number, y: number): number {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    u = smoothstep(x - ix),
    v = smoothstep(y - iy);
  const top = hash(ix, iy) * (1 - u) + hash(ix + 1, iy) * u,
    bottom = hash(ix, iy + 1) * (1 - u) + hash(ix + 1, iy + 1) * u;
  return (top * (1 - v) + bottom * v) * 2 - 1;
}
const OCTAVES = 4;
/** Ridged relief noise in about -1..1, fixed in the world: passes over the same place reinforce the same spurs.
 * Octaves finer than three cells are left out, the grid could not hold them. */
export function reliefNoise(x: number, y: number, wavelength: number, cell: number): number {
  let sum = 0,
    weight = 1,
    total = 0;
  for (let k = 0; k < OCTAVES; k++) {
    const length = wavelength / 2 ** k;
    if (k && length < 3 * cell) break;
    // Each octave turns by about 37 degrees, so the lattice never shows as aligned ridges.
    const turn = 0.65 * k,
      c = Math.cos(turn) / length,
      s = Math.sin(turn) / length;
    sum += weight * (1 - 2 * Math.abs(noise(x * c - y * s + 17.3 * k, x * s + y * c - 9.1 * k)));
    total += weight;
    weight *= 0.5;
  }
  return sum / total;
}

/** Separable box blur of a window, twice (close to a Gaussian of radius `r`), edges clamped. */
function blur(source: Float32Array, w: number, h: number, r: number): Float32Array {
  let from = source,
    to = new Float32Array(source.length);
  const spare = new Float32Array(source.length);
  const pass = (a: Float32Array, b: Float32Array, lines: number, length: number, line: number, step: number): void => {
    for (let j = 0; j < lines; j++) {
      const o = j * line,
        last = length - 1;
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += a[o + Math.max(0, Math.min(last, k)) * step];
      for (let i = 0; i < length; i++) {
        b[o + i * step] = sum / (2 * r + 1);
        sum += a[o + Math.min(last, i + r + 1) * step] - a[o + Math.max(0, i - r) * step];
      }
    }
  };
  for (let k = 0; k < 2; k++) {
    pass(from, spare, h, w, w, 1);
    pass(spare, to, w, h, 1, w);
    from = to;
    if (!k) to = new Float32Array(source.length);
  }
  return from;
}

/** One press of the brush, until its release, on a working copy of the grid. */
export class SculptStroke {
  /** Cells changed so far. */
  rect?: GridRect;
  private readonly start: Float32Array;
  private readonly cover?: Float32Array;
  private readonly target: number;

  constructor(
    /** Changed in place. */
    private readonly grid: SculptGrid,
    private readonly brush: SculptBrush,
    /** The heights `restore` goes back to. */
    private readonly original: Float32Array,
    /** Share (0..1) of the brush a cell takes: 0 where the ground must not move. */
    private readonly weight: (cell: number) => number,
    /** Lowest altitude a dry cell may be brought to. */
    private readonly floor: number,
    x: number,
    y: number,
  ) {
    this.start = grid.values.slice();
    if (brush.tool === 'roughen') this.cover = new Float32Array(grid.values.length);
    this.target = this.broadHeight(x, y);
  }

  /** Mean height around the press: one bump under the cursor does not set the altitude of a platform. */
  private broadHeight(x: number, y: number): number {
    const { n, cell, values } = this.grid,
      reach = Math.max(1, Math.round((this.brush.radius * 0.15) / cell)),
      cx = Math.floor(x / cell),
      cy = Math.floor(y / cell);
    let sum = 0,
      count = 0;
    for (let j = Math.max(0, cy - reach); j <= Math.min(n - 1, cy + reach); j++)
      for (let i = Math.max(0, cx - reach); i <= Math.min(n - 1, cx + reach); i++) {
        sum += values[j * n + i];
        count++;
      }
    return count ? sum / count : 0;
  }

  /** Presses the brush at a point (metres). `share`: part of a whole dab. Returns the cells changed. */
  dab(x: number, y: number, share = 1): GridRect | undefined {
    const { n, cell, values } = this.grid,
      { tool, strength, hardness } = this.brush,
      radius = Math.max(this.brush.radius, 1.5 * cell);
    const x0 = Math.max(0, Math.ceil((x - radius) / cell - 0.5)),
      x1 = Math.min(n - 1, Math.floor((x + radius) / cell - 0.5)),
      y0 = Math.max(0, Math.ceil((y - radius) / cell - 0.5)),
      y1 = Math.min(n - 1, Math.floor((y + radius) / cell - 0.5));
    if (x1 < x0 || y1 < y0) return undefined;
    const soft = Math.max(0.08, 1 - hardness),
      pull = Math.min(1, share * (0.12 + (0.5 * strength) / FULL_STRENGTH)),
      broad = tool === 'smooth' || tool === 'flatten' ? this.broadShape(x0, y0, x1, y1, radius) : undefined,
      wavelength = Math.max(radius * 0.9, 8 * cell);
    let changed = false;
    for (let j = y0; j <= y1; j++)
      for (let i = x0; i <= x1; i++) {
        const px = (i + 0.5) * cell,
          py = (j + 0.5) * cell,
          distance = Math.hypot(px - x, py - y) / radius;
        if (distance >= 1) continue;
        const at = j * n + i,
          alpha = smoothstep((1 - distance) / soft) * this.weight(at);
        if (alpha <= 0) continue;
        const old = values[at];
        let next = old;
        if (tool === 'raise' || tool === 'lower') {
          const move = (strength / DABS_PER_PASS) * share * alpha * (1 + 0.45 * reliefNoise(px, py, wavelength, cell));
          next += tool === 'raise' ? move : -move;
        } else if (tool === 'roughen') {
          // The relief added is bounded by the strength: holding the brush reaches it and stops there.
          const before = this.cover![at],
            after = Math.max(before, Math.min(alpha, before + alpha * pull));
          this.cover![at] = after;
          next += (after - before) * strength * reliefNoise(px, py, wavelength, cell);
        } else {
          const w = x1 - x0 + 1,
            k = (j - y0) * w + i - x0,
            target = tool === 'restore' ? this.original[at] : (tool === 'flatten' ? this.target : broad!.shape[k]) + KEPT_GRAIN * broad!.grain[k];
          next += (target - old) * alpha * pull;
        }
        if (next < this.floor && next < old) next = Math.min(old, this.floor);
        if (next === old) continue;
        values[at] = next;
        changed = true;
      }
    if (!changed) return undefined;
    if (tool !== 'restore' && tool !== 'smooth') this.settle(x0, y0, x1, y1);
    const rect = { x0, y0, x1, y1 };
    this.rect = this.rect ? { x0: Math.min(this.rect.x0, x0), y0: Math.min(this.rect.y0, y0), x1: Math.max(this.rect.x1, x1), y1: Math.max(this.rect.y1, y1) } : rect;
    return rect;
  }

  /** The broad shape under the brush now, and the fine grain of the ground before the stroke. */
  private broadShape(x0: number, y0: number, x1: number, y1: number, radius: number): { shape: Float32Array; grain: Float32Array } {
    const { n, cell, values } = this.grid,
      grainRadius = Math.max(1, Math.min(4, Math.round((radius * 0.08) / cell))),
      shapeRadius = Math.max(grainRadius, Math.round((radius * 0.25) / cell)),
      pad = 2 * shapeRadius,
      w = x1 - x0 + 1,
      h = y1 - y0 + 1,
      pw = w + 2 * pad,
      ph = h + 2 * pad;
    const now = new Float32Array(pw * ph),
      before = new Float32Array(pw * ph);
    for (let j = 0; j < ph; j++) {
      const row = Math.max(0, Math.min(n - 1, y0 + j - pad)) * n;
      for (let i = 0; i < pw; i++) {
        const at = row + Math.max(0, Math.min(n - 1, x0 + i - pad));
        now[j * pw + i] = values[at];
        before[j * pw + i] = this.start[at];
      }
    }
    const low = blur(before, pw, ph, grainRadius),
      wide = blur(now, pw, ph, shapeRadius);
    const shape = new Float32Array(w * h),
      grain = new Float32Array(w * h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const from = (j + pad) * pw + i + pad;
        shape[j * w + i] = wide[from];
        grain[j * w + i] = before[from] - low[from];
      }
    return { shape, grain };
  }

  /** Holds the ground moved by the stroke within a slope limit, from the untouched ground inwards: a brush held in place
   * ends in a hill whose foot stays under the brush, not in a wall. Steeper ground that was there before stays. */
  private settle(x0: number, y0: number, x1: number, y1: number): void {
    const { n, cell, values } = this.grid,
      start = this.start,
      wavelength = Math.max(this.brush.radius * 0.5, 6 * cell);
    const limits = new Float32Array((x1 - x0 + 1) * (y1 - y0 + 1));
    // Uneven, or a high hill would be a perfect cone.
    for (let y = y0, k = 0; y <= y1; y++) for (let x = x0; x <= x1; x++, k++) limits[k] = cell * MAX_SLOPE * (0.75 + 0.25 * reliefNoise((x + 0.5) * cell, (y + 0.5) * cell, wavelength, cell));
    const hold = (x: number, y: number): void => {
      const at = y * n + x,
        old = values[at],
        origin = start[at];
      if (old === origin) return;
      const limit = limits[(y - y0) * (x1 - x0 + 1) + x - x0],
        up = old > origin;
      let next = old;
      const against = (other: number): void => {
        const allowed = Math.max(limit, Math.abs(origin - start[other]));
        next = up ? Math.min(next, values[other] + allowed) : Math.max(next, values[other] - allowed);
      };
      if (x > 0) against(at - 1);
      if (x < n - 1) against(at + 1);
      if (y > 0) against(at - n);
      if (y < n - 1) against(at + n);
      values[at] = up ? Math.max(origin, next) : Math.min(origin, next);
    };
    for (let round = 0; round < 2; round++) {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) hold(x, y);
      for (let y = y1; y >= y0; y--) for (let x = x1; x >= x0; x--) hold(x, y);
    }
  }
}
