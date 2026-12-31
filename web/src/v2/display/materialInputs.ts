import { climateOf, type TerrainData, type TerrainSettings } from '../../../../rust/bridge/terrain';
import { seedHash } from '../../../../rust/bridge/terrainAdjust';
import { retainedCaveField } from '../../../../rust/bridge/terrainCave';
import type { ForestField, ForestOccupation } from '../../../../rust/bridge/terrainForest';
import { shoreRingFor } from '../../../../rust/bridge/terrainForestBeach';
import { hydrologySegments } from '../../../../rust/bridge/hydrologyRender';
import { calendarSeason, seaIceAt, seasonWeights } from '../../../../rust/bridge/terrainRenderV2Zones';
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
import { terrainWaterRevision, type nativeCitiesOf } from '../nativeProducts';
import { retainedDecorOf } from '../decorTerrain';
import { marineTerrain } from '../terrainProjection';
import type { MaterialConfiguration, MaterialRaster, MaterialSource } from '../../render/ground/source';
import { heightPatch, type GridRect } from '../../render/heightPatch';
import { movedCoast } from '../../render/shoreEdit';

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
  // A retained overview holds a binary mask (1 = rock): its soft field keeps 128 on the wall like the physical one.
  if (t.caveMask?.length) return { ...frame, n: t.resolution, data: retainedCaveField(t.caveMask, t.resolution) };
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
  const decor = terrain && retainedDecorOf(terrain)?.raster;
  const coast = t.globalMinHeight < 0 ? seaDistanceSurface(marineTerrain(t, decor)) : undefined;
  const { water, hydrology } = t;
  const lake = water
    ? { data: water.lakeField.values, n: water.lakeField.n, levelAt: (i: number) => (water.lake[i] ? (water.lakeLevel ?? water.hydro.filled)[i] : undefined) }
    : hydrology
      ? { data: hydrology.waterField, n: hydrology.resolution, levelAt: (i: number) => (hydrology.lakeLabels[i] ? (hydrology.lakeMeta[(hydrology.lakeLabels[i] - 1) * 6 + 1] ?? hydrology.filled[i]) : undefined) }
      : terrain?.water.includes(2)
        ? { data: Float32Array.from(terrain.water, kind => (kind === 2 ? 1 : -1)), n: terrain.height.w, levelAt: (i: number) => (terrain.water[i] === 2 ? (decor?.waterLevel ?? terrain.filled)[i] : undefined) }
        : undefined;
  const packed = lake && lakeTextureData(lake.data, lake.n, t.width, lake.levelAt);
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

/** Terrains whose shore a brush moved, with the cells it changed since the terrain before. */
const movedShores = new WeakMap<TerrainData, GridRect>();
export const noteMovedShore = (terrain: TerrainData, rect: GridRect): void => void movedShores.set(terrain, rect);

/** The relief brush made one terrain from the other: only heights differ, inside a noted rectangle. */
export function editedRelief(from: TerrainData, to: TerrainData): boolean {
  const before = from.field?.data ?? from.height,
    after = to.field?.data ?? to.height;
  return from.water === to.water && from.hydrology === to.hydrology && (before === after || !!heightPatch(before, after));
}
/** The coast, the lakes and the rock of `from` stand for the edited relief `to`. False when more than heights differs. */
export function carryTerrainSource(from: TerrainData, to: TerrainData): boolean {
  const cached = terrainSources.get(from),
    after = to.field?.data ?? to.height;
  if (!cached || !editedRelief(from, to)) return false;
  if (terrainSources.has(to)) return true;
  const { source } = cached,
    height = { ...source.height, data: after },
    shore = movedShores.get(to);
  terrainSources.set(to, { ...cached, source: source.height.data === after ? source : { ...source, height, coast: shore && source.coast ? movedCoast(source.coast, height, shore) : source.coast } });
  return true;
}

export function materialSource(terrain: MaterialSource, field?: ForestField, occupation?: ForestOccupation): MaterialSource {
  return {
    ...terrain,
    forest: field && { x: field.x, y: field.y, width: field.width, n: field.n, data: field.rgba },
    bank: field?.bank && { x: field.x, y: field.y, width: field.width, n: field.n, data: field.bank },
    occupation: occupation && { x: occupation.x, y: occupation.y, width: occupation.width, n: occupation.n, data: occupation.rgba },
    landDetail: occupation?.detail && { x: occupation.detail.x, y: occupation.detail.y, width: occupation.detail.width, n: occupation.detail.n, data: occupation.detail.rgba },
    beach: field?.beach,
    landClass: occupation?.detail?.classes,
  };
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
    water: { coldOffset: -year.cool, thaw: year.thaw ? blend(year.thaw) : 0, seaIce: seaIceAt(zone, year.seaIce, weights), lakeDrawdown: drawn.drop, lakeIce: drawn.ice, riverMouths: false, proceduralLakeShore, fresh: freshWater(season), reach: freshWaterReach(zone), bed: waterBed(zone) },
  } as const satisfies Extract<MaterialWorldInputs, { kind: 'physical' }>;
  return { world, season };
}

export function prepareWorldMaterial(style: NonNullable<ReturnType<typeof styleStack>>['material'], world: Extract<MaterialWorldInputs, { kind: 'physical' }>) {
  return prepareMaterialRecipe(style, { kind: 'flat', height: 0 }) ?? prepareMaterialRecipe(style, world);
}

/** Saved terrain carries river paths and measured widths in its own local map coordinates. */
export function projectedRiverSegments(rivers: World['terrain']['rivers'], envelopes: MoatEnvelopes): Float32Array {
  const segments: number[] = [];
  for (const { path, width } of rivers) {
    const cut = envelopes.empty ? undefined : envelopes.courseCut(path.flatMap(({ x, y }) => [x, y]));
    const end = cut?.segment ?? path.length - 2;
    for (let i = 0; i <= end; i++) {
      const a = path[i],
        b = path[i + 1],
        endWidth = width[i + 1] ?? width[i] ?? 0,
        startWidth = width[i] ?? endWidth,
        t = i === cut?.segment ? cut.t : 1;
      if (t <= 0) break;
      segments.push(a.x, a.y, a.x + t * (b.x - a.x), a.y + t * (b.y - a.y), startWidth, startWidth + t * (endWidth - startWidth), 40 / 255, 94 / 255, 98 / 255);
    }
  }
  return Float32Array.from(segments);
}

export function materialConfiguration(t: TerrainData, effective: TerrainSettings, r: ResolvedAppearance, source: Pick<World, 'seed' | 'terrain'>, cities: ReturnType<typeof nativeCitiesOf>, waterVisible: boolean, moats: string): MaterialConfiguration | undefined {
  const stack = styleStack(r);
  if (!stack) return undefined;
  const material = stack.material;
  const style = (material.kind === 'physical' || material.kind === 'paintedMap') && !waterVisible ? { ...material, water: undefined } : material;
  const water = style.kind === 'physical' || style.kind === 'paintedMap' ? style.water : undefined;
  const { world, season } = materialWorldInputs(effective, r, source.seed, !!t.water, [t.globalMinHeight, t.globalMaxHeight]);
  const initiallyPrepared = prepareWorldMaterial(style, world);
  if (!initiallyPrepared) return undefined;

  const mouths: number[] = [];
  let rivers: Float32Array | undefined;
  const riverMode = effective.hydrology?.riverMode ?? 'vector';
  const vectorMouths = !!t.water?.rivers && (riverMode === 'vector' || t.water.editedNetwork);
  if (water) {
    const envelopes = new MoatEnvelopes(cities.flatMap(city => city.layouts));
    if (t.water) {
      rivers = riverSegments(
        t.water,
        { style: r.ground.style, showLakes: water.lakes, showOxbows: water.oxbows, riverArea: t.water.riverArea ?? 0.02, riverMode, overlay: 'none', season, material: true, thread: true, cut: envelopes.empty ? undefined : points => envelopes.courseCut(points) },
        mouths,
      );
    } else if (t.hydrology) rivers = hydrologySegments(t.hydrology, '#285e62');
    else if (source.terrain.rivers.length) rivers = projectedRiverSegments(source.terrain.rivers, envelopes);
  }
  // Vector channels supply a shore-clipped plume where they meet open water. The shallow-water capsule blend
  // is for gridded or projected channels, which have no explicit mouth geometry.
  const recipe = vectorMouths || mouths.length ? prepareMaterialRecipe(style, { ...world, water: { ...world.water, riverMouths: true } }) : initiallyPrepared;
  if (!recipe) return undefined;
  const waterLook = water && [water.lakes, water.oxbows, water.width, effective.hydrology?.riverMode, drawnWaterKey(season)];
  const min = Math.min(0, t.globalMinHeight) - 4;
  const roof = recipe.kind === 'physical' && recipe.terrain?.kind === 'cavern' ? recipe.terrain.roof * 7.25 : 0;
  return {
    recipe,
    heightEncoding: { min: Math.fround(min), span: Math.fround(Math.max(0, t.globalMaxHeight) + Math.max(64, roof) - min) },
    // Not the ground style: material river paths do not depend on it, and Satellite and painted satellite share their tiles.
    waterGeometryKey: waterLook ? JSON.stringify([terrainWaterRevision(t, source.terrain), ...waterLook, moats]) : '',
    waterLookKey: JSON.stringify(waterLook ?? null),
    riverRegime: !!t.water,
    cartographicRivers: water?.width === 'cartographic',
    rivers,
    estuaries: mouths.length ? Float32Array.from(mouths) : undefined,
  };
}
