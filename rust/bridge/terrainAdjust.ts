import { interpolateDelta } from './waterNative';
import type { ExecutionRuntime } from '../../web/src/ui/executionProfile';
/**
 * Adjustments of sampled terrain regions: a height change kept
 * on a coarse grid (pre-hydrology conditioning), fractal refinement below the
 * source raster's cell, and placement of a generated neural surface.
 * Heights in metres, coordinates in metres from the map's north-west corner.
 */
interface SurfaceData {
  x: number;
  y: number;
  width: number;
  resolution: number;
  height: Float32Array;
  normalX: Float32Array;
  normalY: Float32Array;
  normalZ: Float32Array;
  minHeight: number;
  maxHeight: number;
}

/** Adds the gradient of `change` (metres per sample) to the retained normals. */
export function addGradient(data: SurfaceData, change: Float32Array): void {
  const n = data.resolution,
    cell = data.width / n;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x,
        xl = Math.max(0, x - 1),
        xr = Math.min(n - 1, x + 1),
        yt = Math.max(0, y - 1),
        yb = Math.min(n - 1, y + 1);
      const cx = change[y * n + xr] - change[y * n + xl],
        cy = change[yb * n + x] - change[yt * n + x];
      if (cx === 0 && cy === 0) continue;
      const nz = Math.max(1e-6, data.normalZ[i]);
      const dx = -data.normalX[i] / nz + cx / ((xr - xl) * cell),
        dy = -data.normalY[i] / nz + cy / ((yb - yt) * cell);
      const length = Math.sqrt(dx * dx + dy * dy + 1);
      data.normalX[i] = -dx / length;
      data.normalY[i] = -dy / length;
      data.normalZ[i] = 1 / length;
    }
  let min = Infinity,
    max = -Infinity;
  for (const h of data.height) {
    min = Math.min(min, h);
    max = Math.max(max, h);
  }
  data.minHeight = min;
  data.maxHeight = max;
}

/** Adds a height change kept on an `m²` grid over the map, interpolated by cubic B-splines. */
export async function applyDelta(data: SurfaceData, delta: Float32Array, m: number, mapWidth: number, runtime?: ExecutionRuntime): Promise<void> {
  const values = await interpolateDelta(delta, m, data.resolution, mapWidth, data, runtime);
  const change = new Float32Array(values.length);
  let any = false;
  for (let i = 0; i < values.length; i++) {
    const v = data.height[i] <= 0 ? Math.min(0, values[i]) : values[i];
    change[i] = v;
    data.height[i] += v;
    any ||= v !== 0;
  }
  if (any) addGradient(data, change);
}

// Gradient noise (Perlin 2002 fade) on an integer lattice, seeded by a hash.
/** Angle of the unit gradient of lattice corner (i, j). */
function gradientAngle(i: number, j: number, seed: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 4294967296) * Math.PI * 2;
}

export function seedHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h | 0;
}

/** Shape of the fractal refinement; shared by the CPU path and the WebGL renderer. */
export interface FractalDetail {
  /** Amplitude, in source cells, on a unit slope (45°). */
  amplitude: number;
  /** Hurst exponent: amplitude ∝ wavelength^H (low: rough, high: smooth). */
  hurst: number;
  /** Wavelength ratio between successive octaves. */
  lacunarity: number;
  octaves: number;
  /** First octave's wavelength, in source cells. */
  start: number;
  /** Slope exponent γ: amplitude ∝ (slope + flat)^γ (0: uniform, 1: linear). */
  slope: number;
  /** Slope floor: detail kept on flats. */
  flat: number;
  /** Height (metres) over which the detail fades in from the shore. */
  shore: number;
}
export const DEFAULT_FRACTAL_DETAIL: FractalDetail = { amplitude: 0.008, hurst: 1, lacunarity: 1.5, octaves: 8, start: 1, slope: 0.5, flat: 0.004, shore: 2 };
/** Octave rotations, shared with the WebGL renderer. */
export const FRACTAL_ROTATIONS = [0.3, 1.1, 2.2, 0.7, 2.9, 1.7, 0.1, 2.5, 1.4, 2.0, 0.5, 2.7];

/**
 * Fractal refinement below the source raster's cell `sourceCell`: self-affine
 * octaves whose amplitude follows a power of the local slope, so slopes gain
 * rills and rock while flats keep a faint texture. Octaves stop at two samples, so a coarse view is
 * unchanged and zooming in adds detail without pixels.
 */
export function applyFractalDetail(data: SurfaceData, sourceCell: number, seed: number, detail: FractalDetail = DEFAULT_FRACTAL_DETAIL): void {
  const n = data.resolution,
    cell = data.width / n;
  const octaves: number[] = [],
    lacunarity = Math.max(1.1, detail.lacunarity);
  const count = Math.min(FRACTAL_ROTATIONS.length, Math.round(detail.octaves));
  for (let wavelength = sourceCell * detail.start; wavelength >= 2 * cell && octaves.length < count; wavelength /= lacunarity) octaves.push(wavelength);
  if (!octaves.length || !detail.amplitude) return;
  // Amplitude of each sample: slope, and fade near the shore so that the coast keeps its line (0: sea).
  const scale = new Float64Array(n * n),
    sum = new Float64Array(n * n);
  for (let i = 0; i < scale.length; i++) {
    const h = data.height[i];
    if (h <= 0) continue;
    const slope = Math.sqrt(data.normalX[i] ** 2 + data.normalY[i] ** 2) / Math.max(1e-6, data.normalZ[i]);
    scale[i] = detail.amplitude * (detail.slope === 0.5 ? Math.sqrt(slope + detail.flat) : Math.pow(slope + detail.flat, detail.slope)) * sourceCell * (detail.shore > 0 ? Math.min(1, h / detail.shore) : 1);
  }
  octaves.forEach((wavelength, k) => {
    const c = Math.cos(FRACTAL_ROTATIONS[k]),
      s = Math.sin(FRACTAL_ROTATIONS[k]),
      amplitude = Math.pow(wavelength / sourceCell, detail.hurst) * 1.4,
      octaveSeed = seed + k * 7919;
    // The lattice corners this octave meets over the region, their gradients computed once.
    const xs = [data.x, data.x + data.width],
      ys = [data.y, data.y + data.width];
    const us = xs.flatMap(x => ys.map(y => (x * c - y * s) / wavelength)),
      ws = xs.flatMap(x => ys.map(y => (x * s + y * c) / wavelength));
    const i0 = Math.floor(Math.min(...us)) - 1,
      j0 = Math.floor(Math.min(...ws)) - 1,
      columns = Math.floor(Math.max(...us)) + 3 - i0,
      rows = Math.floor(Math.max(...ws)) + 3 - j0;
    const gx = new Float64Array(columns * rows).fill(NaN),
      gy = new Float64Array(columns * rows);
    const corner = (i: number, j: number): number => {
      const slot = (j - j0) * columns + (i - i0);
      if (Number.isNaN(gx[slot])) {
        const angle = gradientAngle(i, j, octaveSeed);
        gx[slot] = Math.cos(angle);
        gy[slot] = Math.sin(angle);
      }
      return slot;
    };
    for (let y = 0; y < n; y++) {
      const wy = data.y + (y + 0.5) * cell;
      let li = NaN,
        lj = NaN,
        s00 = 0,
        s10 = 0,
        s01 = 0,
        s11 = 0;
      for (let x = 0; x < n; x++) {
        const at = y * n + x;
        if (scale[at] === 0) continue;
        const wx = data.x + (x + 0.5) * cell,
          px = (wx * c - wy * s) / wavelength,
          py = (wx * s + wy * c) / wavelength,
          i = Math.floor(px),
          j = Math.floor(py),
          fx = px - i,
          fy = py - j;
        if (i !== li || j !== lj) {
          li = i;
          lj = j;
          s00 = corner(i, j);
          s10 = corner(i + 1, j);
          s01 = corner(i, j + 1);
          s11 = corner(i + 1, j + 1);
        }
        const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10),
          v = fy * fy * fy * (fy * (fy * 6 - 15) + 10),
          p00 = gx[s00] * fx + gy[s00] * fy,
          p10 = gx[s10] * (fx - 1) + gy[s10] * fy,
          p01 = gx[s01] * fx + gy[s01] * (fy - 1),
          p11 = gx[s11] * (fx - 1) + gy[s11] * (fy - 1);
        sum[at] += (p00 + (p10 - p00) * u + (p01 - p00) * v + (p00 - p10 - p01 + p11) * u * v) * amplitude;
      }
    }
  });
  const change = new Float32Array(n * n);
  for (let i = 0; i < change.length; i++) {
    if (scale[i] === 0) continue;
    const v = sum[i] * scale[i];
    change[i] = v;
    data.height[i] += v;
  }
  addGradient(data, change);
}

/** Physical neural fields use identity coordinates for refinement registration. */
export function neuralWindow(_extent: number, width: number, _mode: 'crop' | 'scale', _slopes: boolean, _coastMask: number): { x: number; y: number; width: number; heightScale: number } {
  if (!Number.isFinite(width) || width <= 0) throw new Error('Invalid neural surface extent.');
  return { x: 0, y: 0, width, heightScale: 1 };
}

export function fitNeuralSurface(heights: Float32Array, extent: number, width: number, mode: 'crop' | 'scale', slopes: boolean, coastMask: number): Float32Array {
  if (!Number.isFinite(extent) || extent <= 0 || extent !== width) throw new Error('Neural surface extent must match the requested map extent.');
  neuralWindow(extent, width, mode, slopes, coastMask);
  return heights;
}

/** Rust cubic B-spline interpolation shared by conditioning and display deltas. */
export { upsampleDelta } from './waterNative';
