import { climateOf, type TerrainData, type TerrainSettings } from '../../../../rust/bridge/terrain';
import { seedHash } from '../../../../rust/bridge/terrainAdjust';
import type { ForestField, ForestOccupation } from '../../../../rust/bridge/terrainForest';
import { shoreRingFor } from '../../../../rust/bridge/terrainForestBeach';
import { hydrologySegments } from '../../../../rust/bridge/hydrologyRender';
import { calendarSeason, seasonWeights } from '../../../../rust/bridge/terrainRenderV2Zones';
import type { World } from '../../gen/types';
import type { ResolvedAppearance } from '../../render/appearanceRecipe';
import { prepareMaterialRecipe } from '../../render/style/resolve';
import { styleStack, type MaterialWorldInputs } from '../../render/style/spec';
import { lakeTextureData, seaDistanceSurface } from '../../render/terrainWater';
import { freshWater, freshWaterReach, waterBed } from '../../render/waterPalette';
import { drawnWaterKey, waterClimate } from '../../render/waterRegime';
import { lakeShores, riverSegments } from '../../ui/vectorWaterRender';
import { MoatEnvelopes } from '../../render/moatEnvelope';
import { underdarkCavernOf } from '../../render/underdarkCavern';
import type { nativeCitiesOf } from '../nativeProducts';
import { MATERIAL_GRID_ORDER, type MaterialConfiguration, type MaterialRaster, type MaterialSource, type MaterialSourceIdentity } from './materialTileProtocol';

function lakeCoverage(t: TerrainData, packed: Float32Array | undefined): MaterialSource['lakeCoverage'] {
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

const terrainSources = new WeakMap<TerrainData, { source: MaterialSource; cave?: Uint8Array }>();
const galleryMasks = new WeakMap<Uint8Array, Uint8Array>();

export function materialCaveRaster(t: TerrainData, terrain?: World['terrain']): MaterialRaster<Uint8Array> | undefined {
  const frame = { x: t.x, y: t.y, width: t.width };
  const detail = t.field?.cave;
  if (detail?.length && t.field) return { ...frame, n: t.field.n, data: detail };
  if (t.caveMask?.length) return { ...frame, n: t.resolution, data: t.caveMask };
  const mask = terrain?.caverns?.mask;
  if (!mask?.length || !terrain) return undefined;
  const { w, h, cell } = terrain.height;
  if (w !== h || mask.length !== w * h) return undefined;
  let rock = galleryMasks.get(mask);
  if (!rock) {
    rock = Uint8Array.from(mask, floor => (floor ? 0 : 255));
    galleryMasks.set(mask, rock);
  }
  return { x: t.x, y: t.y, n: w, width: w * cell, data: rock };
}

export function materialTerrainSource(t: TerrainData, terrain?: World['terrain']): MaterialSource {
  const cave = materialCaveRaster(t, terrain);
  const cached = terrainSources.get(t);
  if (cached && cached.cave === cave?.data) return cached.source;
  const frame = { x: t.x, y: t.y, width: t.width },
    height = { ...frame, n: t.field?.n ?? t.resolution, data: t.field?.data ?? t.height };
  const coast = t.globalMinHeight < 0 ? seaDistanceSurface(t) : undefined;
  const lake = t.water ? { data: t.water.lakeField.values, n: t.water.hydro.n } : t.hydrology ? { data: t.hydrology.waterField, n: t.hydrology.resolution } : undefined;
  const packed = lake && lakeTextureData(lake.data, lake.n, t.width);
  const source: MaterialSource = {
    height,
    cave,
    shore: coast && shoreRingFor(height),
    coast: coast && { x: coast.x, y: coast.y, width: coast.width, n: coast.n, data: coast.distance },
    lake: lake && packed ? { ...frame, n: lake.n, data: packed } : undefined,
    lakeCoverage: lakeCoverage(t, packed),
  };
  terrainSources.set(t, { source, cave: cave?.data });
  return source;
}

export function materialSource(terrain: MaterialSource, field?: ForestField, occupation?: ForestOccupation): MaterialSource {
  return {
    ...terrain,
    forest: field && { x: field.x, y: field.y, width: field.width, n: field.n, data: field.rgba },
    bank: field?.bank && { x: field.x, y: field.y, width: field.width, n: field.n, data: field.bank },
    occupation: occupation && { x: occupation.x, y: occupation.y, width: occupation.width, n: occupation.n, data: occupation.rgba },
    landDetail: occupation?.detail && { x: occupation.detail.x, y: occupation.detail.y, width: occupation.detail.width, n: occupation.detail.n, data: occupation.detail.rgba },
    beach: field?.beach,
  };
}

const productHashes = new WeakMap<Float32Array | Uint8Array, Promise<string>>();
const encoder = new TextEncoder();

async function digest(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

/** Hash the retained products once, without using session-local product revisions or settings guesses. */
export async function materialSourceIdentity(source: MaterialSource, world: string): Promise<MaterialSourceIdentity | null> {
  if (!globalThis.crypto?.subtle) return null;
  try {
    const products = await Promise.all(
      MATERIAL_GRID_ORDER.map(async kind => {
        const field = source[kind];
        if (!field) return null;
        const { x, y, width, n, data } = field;
        let hash = productHashes.get(data);
        if (!hash) {
          const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
          hash = digest(data.buffer instanceof ArrayBuffer ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : Uint8Array.from(view));
          productHashes.set(data, hash);
        }
        return [kind, x, y, width, n, await hash];
      }),
    );
    return { world, products: await digest(encoder.encode(JSON.stringify(products))) };
  } catch {
    return null;
  }
}

export function materialWorldInputs(effective: TerrainSettings, r: ResolvedAppearance, worldSeed: string, proceduralLakeShore: boolean, heightRange?: readonly [number, number]) {
  const zone = effective.climateZone,
    date = r.ground.season,
    climate = climateOf(effective),
    season = { zone, season: date, calendar: r.ground.calendar },
    year = calendarSeason(zone, season.calendar),
    weights = seasonWeights(date);
  const blend = (values: readonly number[]) => values.reduce((sum, value, i) => sum + value * weights[i], 0);
  const drawn = waterClimate(season);
  const world = {
    kind: 'physical',
    seed: seedHash(worldSeed),
    climate: { temperature: climate.temperature, rainfall: climate.precipitation, zone },
    cave: underdarkCavernOf(r.composition.recipe),
    heightRange,
    water: { coldOffset: -year.cool, thaw: year.thaw ? blend(year.thaw) : 0, seaIce: zone && blend(year.seaIce), lakeDrawdown: drawn.drop, lakeIce: drawn.ice, riverMouths: false, proceduralLakeShore, fresh: freshWater(season), reach: freshWaterReach(zone), bed: waterBed(zone) },
  } as const satisfies Extract<MaterialWorldInputs, { kind: 'physical' }>;
  return { world, season };
}

export function prepareWorldMaterial(style: NonNullable<ReturnType<typeof styleStack>>['material'], world: Extract<MaterialWorldInputs, { kind: 'physical' }>) {
  return prepareMaterialRecipe(style, { kind: 'flat', height: 0 }) ?? prepareMaterialRecipe(style, world);
}

export function materialConfiguration(t: TerrainData, effective: TerrainSettings, r: ResolvedAppearance, worldSeed: string, cities: ReturnType<typeof nativeCitiesOf>, waterVisible: boolean, moats: string): MaterialConfiguration | undefined {
  const stack = styleStack(r);
  if (!stack) return undefined;
  const material = stack.material;
  const style = (material.kind === 'physical' || material.kind === 'paintedMap') && !waterVisible ? { ...material, water: undefined } : material;
  const water = style.kind === 'physical' || style.kind === 'paintedMap' ? style.water : undefined;
  const { world, season } = materialWorldInputs(effective, r, worldSeed, !!t.water, [t.globalMinHeight, t.globalMaxHeight]);
  const initiallyPrepared = prepareWorldMaterial(style, world);
  if (!initiallyPrepared) return undefined;

  const mouths: number[] = [];
  let rivers: Float32Array | undefined;
  if (water && t.water) {
    const envelopes = new MoatEnvelopes(cities.flatMap(city => city.layouts));
    rivers = riverSegments(
      t.water,
      {
        style: r.ground.style,
        showLakes: water.lakes,
        showOxbows: water.oxbows,
        riverArea: t.water.riverArea ?? 0.02,
        riverMode: effective.hydrology?.riverMode ?? 'vector',
        overlay: 'none',
        season,
        material: true,
        thread: true,
        cut: envelopes.empty ? undefined : points => envelopes.courseCut(points),
      },
      mouths,
    );
  } else if (water && t.hydrology) {
    rivers = hydrologySegments(t.hydrology, '#285e62');
  }
  const recipe = mouths.length ? prepareMaterialRecipe(style, { ...world, water: { ...world.water, riverMouths: true } }) : initiallyPrepared;
  if (!recipe) return undefined;
  const min = Math.min(0, t.globalMinHeight) - 4;
  const roof = recipe.kind === 'physical' && recipe.terrain?.kind === 'cavern' ? recipe.terrain.roof * 7.25 : 0;
  return {
    recipe,
    heightEncoding: { min: Math.fround(min), span: Math.fround(Math.max(0, t.globalMaxHeight) + Math.max(64, roof) - min) },
    waterGeometryKey: water ? JSON.stringify([r.ground.style, water.lakes, water.oxbows, water.width, effective.hydrology?.riverMode, drawnWaterKey(season), moats]) : '',
    riverRegime: !!t.water,
    cartographicRivers: water?.width === 'cartographic',
    rivers,
    estuaries: mouths.length ? Float32Array.from(mouths) : undefined,
  };
}
