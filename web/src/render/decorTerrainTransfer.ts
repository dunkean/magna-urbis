import { retainedCaveField } from '../../../rust/bridge/terrainCave';
import { CAVE_ROCK_DEPTH } from '../../../rust/bridge/settlements';
import { decorBiome } from '../ui/decorClimate';
import { decodeWaterField } from './terrainWater';
import { intersection } from '../gen/geo/bool';
import type { VectorGeography } from '../../../rust/bridge/urbanGeography';
import type { TerrainData } from '../../../rust/bridge/terrain';
import { rasterStats, type Decor } from '../ui/decor';
import { cropWaterSvg, retainedWaterMaterial } from '../ui/decorWater';
import { resolveSurfaceFrame } from '../surface/adapters/frame';

/** Crop on cell boundaries: FP32 elevations and every hydrological cell remain bit-identical. */
export function cropTerrain(decor: Decor, x: number, y: number, width: number): Decor {
  const r = decor.raster,
    cell = r.width / r.n;
  const sourceFrame = resolveSurfaceFrame(decor);
  if (![x, y, width].every(Number.isFinite) || width <= 0 || x < 0 || y < 0 || x + width > r.width + 0.001 || y + width > r.width + 0.001) throw new Error('La sélection carrée doit rester dans le terrain.');
  const n = Math.max(2, Math.min(r.n, Math.round(width / cell)));
  const ix = Math.max(0, Math.min(r.n - n, Math.round(x / cell))),
    iy = Math.max(0, Math.min(r.n - n, Math.round(y / cell)));
  x = ix * cell;
  y = iy * cell;
  width = n * cell;
  const crop = <T extends Float32Array | Int32Array | Uint8Array>(source: T): T => {
    const out = source.slice(0, n * n);
    for (let row = 0; row < n; row++) out.set(source.subarray((iy + row) * r.n + ix, (iy + row) * r.n + ix + n), row * n);
    return out as T;
  };
  const box = [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + width },
    { x, y: y + width },
  ];
  const clip = (rings: { x: number; y: number }[][]): { x: number; y: number }[][][] => {
    if (!rings.length) return [];
    return intersection({ outer: rings[0], holes: rings.slice(1) }, box).map(poly => [poly.outer, ...poly.holes].map(ring => ring.map(p => ({ x: p.x - x, y: p.y - y }))));
  };
  const geometry: VectorGeography | undefined = r.geometry
    ? { land: r.geometry.land.flatMap(ring => clip([ring]).flat()), water: r.geometry.water.flatMap(clip), springs: r.geometry.springs?.filter(p => p.x >= x && p.y >= y && p.x <= x + width && p.y <= y + width).map(p => ({ x: p.x - x, y: p.y - y })) }
    : undefined;
  const material = retainedWaterMaterial(decor);
  const raster = { width, n, height: crop(r.height), water: crop(r.water), waterLevel: crop(r.waterLevel), riverWidth: crop(r.riverWidth), riverIds: crop(r.riverIds), geometry };
  const cropFrame = { x, y, width, sourceWidth: sourceFrame.fullSource.widthM, coordinateFrame: 'crop-local' as const, sourceOriginX: sourceFrame.terrainSourceOrigin.x + x, sourceOriginZ: sourceFrame.terrainSourceOrigin.z + y };
  return {
    raster,
    meta: {
      ...decor.meta,
      width,
      label: `${decor.meta.label} · portion ${(width / 1000).toFixed(2)} km`,
      regeneration: decor.meta.regeneration && { ...decor.meta.regeneration, crops: [...decor.meta.regeneration.crops, { x, y, width }] },
      settlements: [],
      roads: null,
      roadConfig: null,
      terrainDisplay: decor.meta.terrainDisplay && { ...decor.meta.terrainDisplay, referenceWidth: decor.meta.terrainDisplay.referenceWidth ?? r.width },
      waterMaterial: { ...material, x: (material.x ?? 0) + x, y: (material.y ?? 0) + y, extent: width },
      waterSvg: cropWaterSvg(decor.meta.waterSvg, x, y, width),
      waterMaterialSvg: decor.meta.waterMaterialSvg === undefined ? undefined : cropWaterSvg(decor.meta.waterMaterialSvg, x, y, width),
      stats: { ...decor.meta.stats, ...rasterStats(raster), roadKm: 0 },
      pipeline: { stage: 'terrain', parent: decor.meta.id, crop: cropFrame },
    },
  };
}

/** Retained raster for the provisional terrain renderer; generation reads the original raster directly. */
export function terrainFromDecor(decor: Decor): TerrainData {
  const r = decor.raster,
    size = r.n * r.n,
    cell = r.width / r.n;
  const normalX = new Float32Array(size),
    normalY = new Float32Array(size),
    normalZ = new Float32Array(size);
  for (let y = 0; y < r.n; y++)
    for (let x = 0; x < r.n; x++) {
      const i = y * r.n + x;
      const dx = (r.height[y * r.n + Math.min(r.n - 1, x + 1)] - r.height[y * r.n + Math.max(0, x - 1)]) / (2 * cell);
      const dy = (r.height[Math.min(r.n - 1, y + 1) * r.n + x] - r.height[Math.max(0, y - 1) * r.n + x]) / (2 * cell);
      const norm = Math.hypot(dx, dy, 1);
      normalX[i] = -dx / norm;
      normalY[i] = -dy / norm;
      normalZ[i] = 1 / norm;
    }
  // An Underdark raster marks rock with a deep depth marker; a cave lake keeps its own level.
  const caveMask = decorBiome(decor.meta) === 'underdark' || decor.meta.tags.relief === 'cavern' ? Uint8Array.from(r.water, (value, i) => Number(value === 2 && r.height[i] - r.waterLevel[i] > CAVE_ROCK_DEPTH / 2)) : new Uint8Array();
  const material = decor.meta.waterMaterial;
  const waterSurface = material?.sea ? { distance: decodeWaterField(material.sea.distance), n: material.sea.n, width: material.width, x: -(material.x ?? 0), y: -(material.y ?? 0), referenceWidth: material.referenceWidth } : undefined;
  return {
    waterSurface,
    x: 0,
    y: 0,
    width: r.width,
    resolution: r.n,
    height: r.height,
    caveMask,
    normalX,
    normalY,
    normalZ,
    minHeight: decor.meta.stats.minHeight,
    maxHeight: decor.meta.stats.maxHeight,
    globalMinHeight: decor.meta.terrainDisplay?.globalMinHeight ?? decor.meta.stats.minHeight,
    globalMaxHeight: decor.meta.terrainDisplay?.globalMaxHeight ?? decor.meta.stats.maxHeight,
    motifSize: decor.meta.terrainDisplay?.motifSize ?? r.width,
    generationMs: 0,
    field: { n: r.n, data: r.height, exact: true, floor: decor.meta.terrainDisplay?.floor ?? 0, cave: caveMask.length ? retainedCaveField(caveMask, r.n) : undefined },
  };
}
