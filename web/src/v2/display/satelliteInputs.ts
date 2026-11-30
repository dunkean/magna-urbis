import { climateOf, type TerrainData, type TerrainSettings } from '../../../../rust/bridge/terrain';
import { seedHash } from '../../../../rust/bridge/terrainAdjust';
import type { ForestField, ForestOccupation } from '../../../../rust/bridge/terrainForest';
import { shoreRingFor } from '../../../../rust/bridge/terrainForestBeach';
import { hydrologySegments } from '../../../../rust/bridge/hydrologyRender';
import { calendarSeason, seasonWeights } from '../../../../rust/bridge/terrainRenderV2Zones';
import type { ResolvedAppearance } from '../../render/appearanceRecipe';
import { lakeTextureData, seaDistanceSurface } from '../../render/terrainWater';
import { freshWater, freshWaterReach, waterBed } from '../../render/waterPalette';
import { drawnWaterKey, waterClimate } from '../../render/waterRegime';
import { lakeShores, riverSegments } from '../../ui/vectorWaterRender';
import { MoatEnvelopes } from '../../render/moatEnvelope';
import type { nativeCitiesOf } from '../nativeProducts';
import type { SatelliteMaterial, SatelliteSource } from './satelliteTileProtocol';

function lakeCoverage(t: TerrainData, packed: Float32Array | undefined): SatelliteSource['lakeCoverage'] {
  if (!packed || !t.water) return undefined;
  const path = lakeShores(t.water);
  if (!path) return undefined;
  const n = Math.min(2048, Math.max(256, Math.ceil(t.width / 4)));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(n / t.width, 0, 0, n / t.width, 0, 0);
  ctx.fill(new Path2D(path), 'evenodd');
  const rgba = ctx.getImageData(0, 0, n, n).data;
  const data = new Uint8Array(n * n);
  for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4 + 3];
  return { x: t.x, y: t.y, width: t.width, n, data };
}

const terrainSources = new WeakMap<TerrainData, SatelliteSource>();

export function satelliteTerrainSource(t: TerrainData): SatelliteSource {
  const cached = terrainSources.get(t);
  if (cached) return cached;
  const frame = { x: t.x, y: t.y, width: t.width },
    height = { ...frame, n: t.field?.n ?? t.resolution, data: t.field?.data ?? t.height };
  const coast = t.globalMinHeight < 0 ? seaDistanceSurface(t) : undefined;
  const lake = t.water ? { data: t.water.lakeField.values, n: t.water.hydro.n } : t.hydrology ? { data: t.hydrology.waterField, n: t.hydrology.resolution } : undefined;
  const packed = lake && lakeTextureData(lake.data, lake.n, t.width);
  const source: SatelliteSource = {
    height,
    shore: coast && shoreRingFor(height),
    coast: coast && { x: coast.x, y: coast.y, width: coast.width, n: coast.n, data: coast.distance },
    lake: lake && packed ? { ...frame, n: lake.n, data: packed } : undefined,
    lakeCoverage: lakeCoverage(t, packed),
  };
  terrainSources.set(t, source);
  return source;
}

export function satelliteSource(terrain: SatelliteSource, field?: ForestField, occupation?: ForestOccupation): SatelliteSource {
  return {
    ...terrain,
    forest: field && { x: field.x, y: field.y, width: field.width, n: field.n, data: field.rgba },
    bank: field?.bank && { x: field.x, y: field.y, width: field.width, n: field.n, data: field.bank },
    occupation: occupation && { x: occupation.x, y: occupation.y, width: occupation.width, n: occupation.n, data: occupation.rgba },
    beach: field?.beach,
  };
}

export function satelliteMaterial(t: TerrainData, effective: TerrainSettings, r: ResolvedAppearance, worldSeed: string, cities: ReturnType<typeof nativeCitiesOf>, water: boolean, heightMin: number, heightSpan: number, moats?: string): SatelliteMaterial {
  const zone = effective.climateZone,
    date = r.ground.season,
    climate = climateOf(effective),
    season = { zone, season: date, calendar: r.ground.calendar },
    year = calendarSeason(zone, season.calendar),
    weights = seasonWeights(date);
  const blend = (values: readonly number[]) => values.reduce((sum, value, i) => sum + value * weights[i], 0);
  const mouths: number[] = [];
  let rivers: Float32Array | undefined;
  if (water && t.water) {
    const moats = new MoatEnvelopes(cities.flatMap(city => city.layouts));
    rivers = riverSegments(
      t.water,
      {
        style: r.ground.style,
        showLakes: r.ground.lakes,
        showOxbows: r.ground.oxbows,
        riverArea: t.water.riverArea ?? 0.02,
        riverMode: effective.hydrology?.riverMode ?? 'vector',
        overlay: 'none',
        season,
        material: true,
        thread: true,
        cut: moats.empty ? undefined : points => moats.courseCut(points),
      },
      mouths,
    );
  } else if (water && t.hydrology) {
    rivers = hydrologySegments(t.hydrology, '#285e62');
  }
  return {
    seed: seedHash(worldSeed),
    temperature: climate.temperature,
    rainfall: climate.precipitation,
    date,
    heightMin,
    heightSpan,
    water,
    lakes: r.ground.lakes,
    waves: Number(r.composition.networks.water.waves),
    coldOffset: -year.cool,
    thaw: year.thaw ? blend(year.thaw) : 0,
    seaIce: zone && blend(year.seaIce),
    lakeDrawdown: waterClimate(season).drop,
    waterGeometryKey: JSON.stringify([water, r.ground.lakes, r.ground.oxbows, effective.hydrology?.riverMode, drawnWaterKey(season), moats]),
    riverRegime: !!t.water,
    fresh: freshWater(season),
    reach: freshWaterReach(zone),
    bed: waterBed(zone),
    rivers,
    estuaries: mouths.length ? Float32Array.from(mouths) : undefined,
  };
}
