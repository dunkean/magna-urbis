/**
 * The relief of a map for the world view (contract.ts): the control grid of the terrain (n x n heights at cell
 * centres over the map square, the grid the 2D ground renderer shades) read as its cubic B-spline surface.
 *
 * On the CPU the camera stands on it and picking reads it (`heightAt`); on the GPU the terrain mesh displaces its
 * vertices with the same spline of the same grid (drapedGround.ts, terrainShader.ts), so the eye, the picked
 * point and the drawn ground agree, and the geometry is the surface whose shading the baked ground tiles carry. The
 * towns' shaped ground (groundShape.ts) is added to it on both sides.
 *
 * Built by the composed view once per terrain. Scaled views inherit the live grid and town ground.
 */
import type { WorldRelief } from './contract';
import type { GroundShape } from './groundShape';
import type { RiverBed } from './riverBed';
import type { GridRect } from '../heightPatch';
import { shoreOffset } from '../shoreDetail';

const wx = new Float64Array(4),
  wy = new Float64Array(4),
  dx = new Float64Array(4),
  dy = new Float64Array(4),
  columns = new Float64Array(4),
  rows = new Float64Array(4);
/** Derivatives of the spline weights (per cell). */
function splineSlopes(t: number, out: Float64Array): void {
  out[0] = -0.5 * (1 - t) ** 2;
  out[1] = 1.5 * t * t - 2 * t;
  out[2] = -1.5 * t * t + t + 0.5;
  out[3] = 0.5 * t * t;
}
/** Weights of the four control points around a position `t` (0..1) past the second one. */
function splineWeights(t: number, out: Float64Array): void {
  const cube = t * t * t;
  out[0] = (1 - t) ** 3 / 6;
  out[1] = (3 * cube - 6 * t * t + 4) / 6;
  out[2] = (-3 * cube + 3 * t * t + 3 * t + 1) / 6;
  out[3] = cube / 6;
}

/** Two reliefs drawn alike: their heights differ only where a stroke of a brush or a water edit moved them. */
export const sameReliefFrame = (a: TerrainHeights, b: TerrainHeights): boolean => a === b || (a.n === b.n && a.width === b.width && a.floor === b.floor && a.shore === b.shore && a.exaggeration === b.exaggeration);
/** A move of the ground a house does not show (m), and the control points its spline and shore detail read around a place. */
const STILL = 0.01,
  SPLINE_REACH = 3;
/** Whether the natural ground of a box (m) is still what `from`, an earlier grid of this relief, gave there. */
export function sameNaturalGround(from: Float32Array, { data, n, width }: TerrainHeights, minX: number, minY: number, maxX: number, maxY: number): boolean {
  if (from === data) return true;
  if (from.length !== data.length) return false;
  const cell = (v: number, reach: number): number => Math.max(0, Math.min(n - 1, Math.floor((v / width) * n) + reach)),
    x0 = cell(minX, -SPLINE_REACH),
    x1 = cell(maxX, SPLINE_REACH);
  for (let y = cell(minY, -SPLINE_REACH), last = cell(maxY, SPLINE_REACH); y <= last; y++) for (let at = y * n + x0; at <= y * n + x1; at++) if (Math.abs(from[at] - data[at]) > STILL) return false;
  return true;
}

export class TerrainHeights implements WorldRelief {
  low: number;
  high: number;
  /** Bumped by a live edit of the grid. */
  revision = 0;
  /** WorldRelief.solidAt: set by the owner of an Underdark relief (v2/display/composedView.ts). */
  solidAt?: (x: number, y: number) => boolean;
  /** The ground shaped for the towns of the map, set whole by its maker (v2/display/worldVolumes.ts) for each town content. */
  shape?: GroundShape;
  /** Drawn channels affect picking and bank vegetation. Bridges and buildings
   * remain seated on the uncut groundAt surface, as they do across moats. */
  riverBed?: RiverBed;

  constructor(
    /** Control heights in metres, row by row from the north-west corner. */
    public data: Float32Array,
    readonly n: number,
    /** Side of the map in metres. */
    readonly width: number,
    /** Lowest ground drawn, in metres: the sea level where water covers what lies below; -Infinity to draw it all. */
    readonly floor: number,
    /** Vertical exaggeration of the appearance. */
    readonly exaggeration: number,
    /** A coastal map: the relief carries the fractal shore detail of the drawn coastline (render/shoreDetail.ts). */
    readonly shore = false,
  ) {
    let low = Infinity,
      high = -Infinity;
    for (let i = 0; i < data.length; i++) {
      const value = data[i];
      if (value < low) low = value;
      if (value > high) high = value;
    }
    // The spline stays within the range of its control points.
    this.low = (Number.isFinite(low) ? Math.max(low, floor) : 0) * exaggeration;
    this.high = (Number.isFinite(high) ? Math.max(high, floor) : 0) * exaggeration;
  }

  /** A change of viewing scale never changes the town's physical support.
   * Inherit the grid, edit revision and shape (also when published later).
   * A river cut stays local to the drawn view because it is in display metres. */
  readonly unscaled?: TerrainHeights;
  atScale(scale: number): TerrainHeights {
    const source = this.unscaled ?? this;
    if (source.exaggeration !== 1 || !(scale > 0) || !Number.isFinite(scale)) throw new RangeError('Expected physical terrain and positive relief scale');
    if (this.exaggeration === scale) return this;
    if (scale === 1) return source;
    return Object.create(source, {
      unscaled: { value: source },
      exaggeration: { value: scale },
      low: { get: () => source.low * scale },
      high: { get: () => source.high * scale },
      riverBed: { writable: true, value: undefined },
    }) as TerrainHeights;
  }

  /** The relief brush moved the ground inside `rect` (sculpt/session.ts). While the stroke lasts what stands on the map keeps its
   * seat; the stroke's end gives a new relief, and everything is seated again. */
  follow(data: Float32Array, rect: GridRect): void {
    let low = Infinity,
      high = -Infinity;
    for (let y = rect.y0; y <= rect.y1; y++)
      for (let x = rect.x0; x <= rect.x1; x++) {
        const value = data[y * this.n + x];
        if (value < low) low = value;
        if (value > high) high = value;
      }
    this.data = data;
    this.low = Math.min(this.low, Math.max(low, this.floor) * this.exaggeration);
    this.high = Math.max(this.high, high * this.exaggeration);
    this.revision++;
  }

  heightAt(x: number, y: number): number {
    const natural = this.naturalAt(x, y);
    const level = this.shape ? natural + this.shape.drawnAt(x, y) * this.exaggeration : natural;
    return this.riverBed && level > 0 ? this.riverBed.levelAt(x, y, level) : level;
  }
  groundAt(x: number, y: number): number {
    const natural = this.naturalAt(x, y);
    return this.shape ? natural + this.shape.groundAt(x, y) * this.exaggeration : natural;
  }
  /** The relief of the terrain alone, no ground shaped. */
  naturalAt(x: number, y: number): number {
    return this.naturalMetresAt(x, y) * this.exaggeration;
  }
  /** Natural elevation before vertical exaggeration. */
  naturalMetresAt(x: number, y: number): number {
    const n = this.n,
      data = this.data,
      gx = Math.max(0, Math.min(1, x / this.width)) * n - 0.5,
      gy = Math.max(0, Math.min(1, y / this.width)) * n - 0.5;
    const bx = Math.floor(gx),
      by = Math.floor(gy);
    splineWeights(gx - bx, wx);
    splineWeights(gy - by, wy);
    // Most inland samples have four consecutive controls in each row.
    // Preserve the row sums and their order. Coasts need the indices
    // again for the gradient, and the outer cells repeat edge controls.
    if (!this.shore && bx >= 1 && by >= 1 && bx + 2 < n && by + 2 < n) {
      let height = 0;
      for (let j = 0, at = (by - 1) * n + bx - 1; j < 4; j++, at += n) {
        const sum = data[at] * wx[0] + data[at + 1] * wx[1] + data[at + 2] * wx[2] + data[at + 3] * wx[3];
        height += sum * wy[j];
      }
      return Math.max(height, this.floor);
    }
    for (let i = 0; i < 4; i++) {
      columns[i] = Math.max(0, Math.min(n - 1, bx + i - 1));
      rows[i] = Math.max(0, Math.min(n - 1, by + i - 1)) * n;
    }
    let height = 0;
    for (let j = 0; j < 4; j++) {
      let sum = 0;
      for (let i = 0; i < 4; i++) sum += data[rows[j] + columns[i]] * wx[i];
      height += sum * wy[j];
    }
    if (this.shore) {
      // The gradient from the same sixteen controls, for the offset that vanishes 1.5 cells off the zero line.
      splineSlopes(gx - bx, dx);
      splineSlopes(gy - by, dy);
      let sx = 0,
        sy = 0;
      for (let j = 0; j < 4; j++) {
        for (let i = 0; i < 4; i++) {
          const h = data[rows[j] + columns[i]];
          sx += h * dx[i] * wy[j];
          sy += h * wx[i] * dy[j];
        }
      }
      const cell = this.width / n;
      height += shoreOffset(x, y, height, Math.hypot(sx, sy) / cell, cell);
    }
    return Math.max(height, this.floor);
  }
  /** Natural ground slope (metres per metre, before exaggeration): the gradient length of the plain spline, without the
   * shore detail or a town's shaped ground. It is the gradient the 2D crown search reads (inputs.glsl mHeightSurface at
   * level 0) for its cliff test, so the modelled trees leave the same rock faces bare (terrain3dTrees.ts TreeInputs.slope). */
  naturalSlopeAt(x: number, y: number): number {
    const n = this.n,
      data = this.data,
      gx = Math.max(0, Math.min(1, x / this.width)) * n - 0.5,
      gy = Math.max(0, Math.min(1, y / this.width)) * n - 0.5;
    const bx = Math.floor(gx),
      by = Math.floor(gy);
    splineWeights(gx - bx, wx);
    splineWeights(gy - by, wy);
    splineSlopes(gx - bx, dx);
    splineSlopes(gy - by, dy);
    for (let i = 0; i < 4; i++) {
      columns[i] = Math.max(0, Math.min(n - 1, bx + i - 1));
      rows[i] = Math.max(0, Math.min(n - 1, by + i - 1)) * n;
    }
    let sx = 0,
      sy = 0;
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < 4; i++) {
        const h = data[rows[j] + columns[i]];
        sx += h * dx[i] * wy[j];
        sy += h * wx[i] * dy[j];
      }
    return Math.hypot(sx, sy) / (this.width / n);
  }
}
