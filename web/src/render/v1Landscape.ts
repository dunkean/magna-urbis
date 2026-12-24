/** V1 cartographic appearance of retained Rust terrain. No generation. */
import type { SettlementRaster } from '../../../rust/bridge/settlements';
import type { World } from '../gen/types';
import { DEFAULTS } from '../gen/options';
import { renderTerrainPixels } from './raster';
import { worldWaterPixels } from './terrainWater';
import { biomePalette } from './biomes';
import type { BiomeName } from '../gen/biomes';
import { PALETTES, ruralInk } from './styles';
import { regionalRoadSurface } from './roadSurfaces';
import { LAND_SNOW_ALPHA, landSnowRagged, mapLandSeason, mapLandSeasonRevision, mapSnowCover } from './seasonPalette';
import type { LandBackdrop } from './cartography/contract';

const landHeights = new WeakMap<SettlementRaster, { heights: ImageData; maxHeight: number }>();

/** Date-free relief for the overlay shader. Packing both bytes into opaque texels permits
 * linear interpolation on any WebGL2 device. The native Canvas path needs no height texture. */
export function landBackdrop(summer: HTMLCanvasElement, raster: SettlementRaster, top?: number): LandBackdrop {
  return {
    summer,
    canvas: () => seasonLand(summer, raster),
    uniforms() {
      let relief = landHeights.get(raster);
      if (!relief || (top !== undefined && relief.maxHeight !== Math.max(1, top))) {
        let maxHeight = Math.max(1, top ?? 1);
        if (top === undefined) for (const h of raster.height) maxHeight = Math.max(maxHeight, h);
        const heights = new ImageData(raster.n, raster.n);
        for (let i = 0; i < raster.height.length; i++) {
          const h = Math.round(65535 * Math.max(0, Math.min(1, raster.height[i] / maxHeight)));
          heights.data[4 * i] = h >>> 8;
          heights.data[4 * i + 1] = h & 255;
          heights.data[4 * i + 3] = 255;
        }
        landHeights.set(raster, (relief = { heights, maxHeight }));
      }
      return { ...relief, ...mapLandSeason() };
    },
  };
}

export type V1LandscapeStyle = 'parchment' | 'atlas';
export function v1RoadPaint(kind: 'major' | 'minor' | 'track', width: number, scale: number, style: V1LandscapeStyle) {
  const pal = PALETTES[style];
  if (kind === 'track') return { fill: ruralInk(pal), casing: null, width: Math.max(1.6 * scale, 0.9), casingWidth: 0, opacity: pal.rural.track };
  const surface = regionalRoadSurface(kind, scale, width);
  return { fill: pal.roadFill, casing: pal.roadEdge, width: surface.fill * scale, casingWidth: surface.casing * scale, opacity: 1 };
}

/** The same colour ramp, grain, light and water material used by the V1 map.
 * Terrain and hydrology buffers remain owned by the Rust generation snapshot. */
export function v1LandscapeWorld(r: SettlementRaster, biome: BiomeName = 'temperate'): World {
  const grid = { w: r.n, h: r.n, cell: r.width / r.n, data: r.height };
  const empty = { ...grid, data: new Float32Array(0) };
  return {
    seed: 'retained-landscape',
    mapSize: r.width,
    options: { ...DEFAULTS, biome, labels: false, legend: false },
    stats: {},
    terrain: { height: grid, slope: empty, flow: empty, water: r.water, seaLevel: 0, seaFraction: 0, coastline: [], lakes: [], rivers: [], receiver: new Int32Array(0), filled: r.height, downSide: 'S', seaSide: null },
  };
}
export function v1LandscapePixels(r: SettlementRaster, style: V1LandscapeStyle, biome: BiomeName = 'temperate') {
  const world = v1LandscapeWorld(r, biome),
    pal = biomePalette(style, biome);
  const pixels = renderTerrainPixels(world, pal, { pixels: Math.min(1024, r.n * 2) });
  const water = worldWaterPixels(world, pal);
  for (let y = 0; y < pixels.h; y++)
    for (let x = 0; x < pixels.w; x++) {
      const i = Math.min(r.n - 1, Math.floor((y * r.n) / pixels.h)) * r.n + Math.min(r.n - 1, Math.floor((x * r.n) / pixels.w));
      if (r.water[i] > 0 && r.water[i] < 4) pixels.rgb.set(water.rgb.subarray(i * 3, i * 3 + 3), (y * pixels.w + x) * 3);
    }
  return pixels;
}

const SNOW_STEPS = 128,
  SNOW_SIDE = 512;
/** Snow of the date by altitude (white, alpha = cover), ragged near its line; undefined: none anywhere. The GPU overlay's
 * shader lays the same snow on its own copy of the land (gpu/shaders.ts). */
function snowSheet(r: SettlementRaster): HTMLCanvasElement | undefined {
  let top = 1;
  for (const h of r.height) if (h > top) top = h;
  const table = Float32Array.from({ length: SNOW_STEPS + 1 }, (_, i) => mapSnowCover((top * i) / SNOW_STEPS)),
    even = table.every(v => Math.abs(v - table[0]) < 0.01);
  if (even && table[0] < 0.01) return undefined;
  const n = Math.min(SNOW_SIDE, r.n),
    sheet = Object.assign(document.createElement('canvas'), { width: n, height: n }),
    ctx = sheet.getContext('2d')!,
    image = ctx.createImageData(n, n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const h = Math.max(0, r.height[Math.floor((y * r.n) / n) * r.n + Math.floor((x * r.n) / n)]),
        ragged = even ? h : Math.max(0, h + 260 * (landSnowRagged(((x + 0.5) / n) * SNOW_SIDE - 0.5, ((y + 0.5) / n) * SNOW_SIDE - 0.5) - 0.5)),
        i = (y * n + x) * 4;
      image.data[i] = 246;
      image.data[i + 1] = 247;
      image.data[i + 2] = 243;
      image.data[i + 3] = 255 * LAND_SNOW_ALPHA * table[Math.min(SNOW_STEPS, Math.round((ragged / top) * SNOW_STEPS))];
    }
  ctx.putImageData(image, 0, 0);
  return sheet;
}
const seasonSheets = new WeakMap<HTMLCanvasElement, { key: number; canvas: HTMLCanvasElement }>();
/** A lit land at the date of the map: the tint of its open ground and the snow of the zone's calendar, over the kept
 * summer sheet. Two fills and a stretched snow sheet: the relief and the water mask are never computed again. */
function seasonLand(land: HTMLCanvasElement, r: SettlementRaster): HTMLCanvasElement {
  const key = mapLandSeasonRevision(),
    found = seasonSheets.get(land);
  if (found?.key === key) return found.canvas;
  const tint = mapLandSeason().tint.slice(0, 3),
    snow = snowSheet(r),
    plain = !snow && tint.every(v => v > 0.995);
  const canvas = plain ? land : Object.assign(document.createElement('canvas'), { width: land.width, height: land.height });
  if (!plain) {
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(land, 0, 0);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = `rgb(${tint.map(v => Math.round(v * 255)).join(',')})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // The tint also fills the water and the woods left out: the land masks it again.
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(land, 0, 0);
    if (snow) {
      ctx.globalCompositeOperation = 'source-atop';
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(snow, 0, 0, canvas.width, canvas.height);
    }
  }
  seasonSheets.set(land, { key, canvas });
  return canvas;
}
