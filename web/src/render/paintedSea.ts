import type { TerrainData } from '../../../rust/bridge/terrain';
import { contourLevels } from '../../../rust/bridge/renderGeometry';
import { smoothstep } from '../gen/core/field';
import { hexToRgb } from './styles';
import { seaDistanceSurface, type WaterSurface } from './terrainWater';
import type { WaterStyle } from './waterStyle';

const BAND_COUNT = 24;
const bands = new WeakMap<WaterSurface, Map<number, string[]>>();

function coastBands(surface: WaterSurface, bandWidth: number): string[] {
  let widths = bands.get(surface);
  if (!widths) {
    widths = new Map();
    bands.set(surface, widths);
  }
  const cached = widths.get(bandWidth);
  if (cached) return cached;

  const { distance, n, width } = surface;
  const side = n + 4;
  // Extend edge values by one cell, then close contours in a negative outer ring.
  const field = new Float32Array(side * side).fill(-width);
  for (let row = 1; row < side - 1; row++) {
    const source = Math.max(0, Math.min(n - 1, row - 2)) * n;
    field.set(distance.subarray(source, source + n), row * side + 2);
    field[row * side + 1] = distance[source];
    field[row * side + side - 2] = distance[source + n - 1];
  }
  const cell = width / n;
  const levels = Array.from({ length: BAND_COUNT - 1 }, (_, index) => -bandWidth * Math.log1p(-(index + 1) / BAND_COUNT));
  const paths = contourLevels(field, side, side, levels, cell, -1.5 * cell, -1.5 * cell).map(lines =>
    lines
      .filter(path => path.closed && path.pts.length >= 3)
      .map(path => `M${path.pts.map(({ x, y }) => `${x.toFixed(2)},${y.toFixed(2)}`).join('L')}Z`)
      .join(''),
  );
  widths.set(bandWidth, paths);
  return paths;
}

/** Replays the Painted Satellite coast wash as nested distance contours inside the retained shoreline. */
export function paintedSeaReplay(terrain: TerrainData, outline: string, ramp: WaterStyle, climate: { temperature: number; precipitation: number }): string {
  const surface = seaDistanceSurface(terrain);
  // Painted ink uses a 1.1% falloff at the standard 1.6% water band width.
  const paths = coastBands(surface, surface.referenceWidth * ramp.bandFraction * (0.011 / 0.016));
  const shore = hexToRgb(ramp.stops[0][1]);
  const ocean = hexToRgb(ramp.stops[ramp.stops.length - 1][1]);
  const warm = smoothstep(climate.temperature, 17, 25);
  const cold = 1 - smoothstep(climate.temperature, -1, 6);
  const arid = 1 - smoothstep(climate.precipitation, 150, 500);
  const warmScale = [0.93, 1.03, 0.97];
  const coldScale = [0.9, 0.93, 0.96];
  const aridScale = [0.98, 1, 1.04];
  const paint = (index: number) => {
    const edge = 0.8 * (1 - (index + 0.5) / BAND_COUNT);
    const color = ocean.map((deep, i) => {
      const ink = (deep + (shore[i] - deep) * edge) * (1 + (warmScale[i] - 1) * warm);
      const pigment = ink + ((aridScale[i] - 1) * ink + 0.02 * 255) * arid;
      return Math.round(Math.max(0, Math.min(255, pigment * (1 + (coldScale[i] - 1) * cold))));
    });
    return `rgb(${color.join(',')})`;
  };
  const fills = paths.map((path, i) => (path ? `<path d="${path}" fill="${paint(i + 1)}" fill-rule="evenodd"/>` : '')).join('');
  const { width, x, y } = terrain;
  return `<defs><clipPath id="painted-sea-outline"><path d="${outline}" clip-rule="evenodd"/></clipPath></defs><svg width="${width}" height="${width}" overflow="hidden"><g class="water-sea" clip-path="url(#painted-sea-outline)"><rect width="${width}" height="${width}" fill="${paint(0)}"/><g transform="translate(${surface.x - x} ${surface.y - y})">${fills}</g></g></svg>`;
}
