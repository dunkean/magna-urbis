import { layoutExtent, type Layout } from '../../../rust/bridge/urban';
import { regionalOutsideUrban } from '../../../rust/bridge/urbanNetwork';
import type { RoadOutput, RoadSite, SettlementRaster } from '../../../rust/bridge/settlements';
import { Rng } from '../gen/core/rng';
import { createGrid, slopeGrid, blurGrid, visitSegmentCells } from '../gen/core/grid';
import { distanceField } from '../gen/core/field';
import { differenceS, unionS } from '../gen/geo/bool';
import { DEFAULTS, SITE_ARCHETYPES, classOfPop, sizeForPop } from '../gen/options';
import type { Relief, SiteArchetype } from '../gen/options';
import type { BiomeName } from '../gen/biomes';
import type { LandArea, PolyH, SiteFields, TerrainLayer, Vec2, World } from '../gen/types';
import { generateRuralNative, generateNaturalCoverNative, type SoilGrid } from '../../../rust/bridge/landuseNative';
import type { ExecutionRuntime } from './executionProfile';
import { buildForestField, type ForestField, type ForestFieldInput, type ForestSettings } from '../../../rust/bridge/terrainForest';
import { CLIMATE_VALUES } from '../../../rust/bridge/terrainClimate';
import { seedHash } from '../../../rust/bridge/terrainAdjust';
import { softenRuralGround } from '../render/countryside';
import { forestCorridors } from '../render/forestRoom';
import { captureRequest, capturingRequests } from '../v2/requestCapture';

export interface UrbanLanduseSite extends RoadSite {
  archetype?: string;
  siteType?: string;
  offers?: Partial<Record<SiteArchetype, number>>;
  resources?: string[];
  profile?: import('../../../rust/bridge/urbanConfig').ProgrammeContext;
}
/** Temporary compatibility input; the retained Rust terrain and plans remain authoritative. */
export interface UrbanLanduseInput {
  runtime?: ExecutionRuntime;
  ruralOptions?: { streetAlignedHomes?: boolean; denserSmallholdings?: boolean; fieldEnclosure?: number; fieldMaterial?: 'hedge' | 'wall' | 'fence' };
  raster: SettlementRaster;
  climate?: string;
  cropSurplus?: number;
  /** Share of the fields a full map would give the town that this map holds (regionSettings.ts `farmlandShare`, Rust
   * plan `farmlandShare`); absent = 1. */
  farmlandShare?: number;
  farmingIntensity?: number;
  rivers?: TerrainLayer['rivers'];
  crossings?: Vec2[][];
  soil?: SoilGrid;
  activityReserve?: PolyH[];
  urbanGreen?: LandArea[];
  seed: string;
  biome: BiomeName;
  relief: Relief;
  city?: UrbanLanduseSite;
  neighbours: UrbanLanduseSite[];
  roads?: RoadOutput;
  /** undefined: urban generation disabled; []: an actual empty plan. */
  layouts?: Layout[];
  /** Same unoccupied terrain, climate and controls as Render3D, before rural clearings. */
  forest?: { input?: ForestFieldInput; settings: ForestSettings; field?: ForestField; key?: string };
}
export type UrbanLanduseScene = Pick<World, 'seed' | 'options' | 'mapSize' | 'landuse' | 'stats'> & {
  /** Retained known programme inputs; rural cover currently consumes site geography and culture. */
  context?: { archetype: SiteArchetype; offers: Partial<Record<SiteArchetype, number>>; resources: string[]; profile?: import('../../../rust/bridge/urbanConfig').ProgrammeContext };
};
function siteArchetype(site: UrbanLanduseSite): SiteArchetype {
  const value = site.archetype ?? site.siteType;
  return SITE_ARCHETYPES.includes(value as SiteArchetype) ? (value as SiteArchetype) : 'plain';
}
export interface UrbanLanduseRequest {
  id: number;
  input: UrbanLanduseInput;
}
export type UrbanLanduseResponse = { id: number; scene: UrbanLanduseScene } | { id: number; error: string };

/** Display adapter only. The caller supplies the retained relief bitmap to the renderer. */
export function urbanLanduseRenderWorld(scene: UrbanLanduseScene, r: SettlementRaster): World {
  const height = { w: r.n, h: r.n, cell: r.width / r.n, data: r.height };
  const empty = createGrid(r.n, r.n, height.cell);
  return {
    ...scene,
    options: { ...scene.options, landuse: true, contours: false, labels: false, legend: false },
    terrain: { height, slope: empty, flow: empty, water: r.water, seaLevel: 0, seaFraction: 0, coastline: [], lakes: [], rivers: [], receiver: new Int32Array(0), filled: r.height, downSide: 'S', seaSide: null },
  };
}

function extent(site: RoadSite): PolyH {
  return {
    outer: Array.from({ length: 48 }, (_, i) => {
      const angle = (i * Math.PI) / 24;
      return { x: site.center.x + site.radius * Math.cos(angle), y: site.center.y + site.radius * Math.sin(angle) };
    }),
    holes: [],
  };
}

function ruralFootprint(layout: Layout): PolyH[] {
  const open = unionS(layout.blocks.filter((b, i) => b.kind === 'reserve' && !layout.programme?.reservations.some(reserve => reserve.block === i)).map(b => b.shape));
  return differenceS(layout.structure && layout.structure.mechanism !== 'legacy' ? layout.structure.allocated : unionS(layout.quarters.map(q => q.shape)), open);
}

/** Raster-only site fields (slope, water masks, water/sea/river distances, habitability): the same for every town of a
 * raster, so they are computed once per retained raster (and ahead of time, while the engine builds the town). Read-only. */
interface RuralBase {
  slope: ReturnType<typeof slopeGrid>;
  wet: Uint8Array;
  sea: Uint8Array;
  riverMask: Uint8Array;
  wide: Uint8Array;
  seaCount: number;
  waterCount: number;
  waterDistance: ReturnType<typeof distanceField>;
  dSea: Float32Array;
  dMain: Float32Array;
  hab: Float32Array;
  slopeS: Float32Array;
}
const ruralBases = new WeakMap<Float32Array, { water: Uint8Array; riverWidth: Float32Array; waterLevel: Float32Array; width: number; n: number; base: RuralBase }>();
function ruralBase(r: SettlementRaster): RuralBase {
  const hit = ruralBases.get(r.height);
  if (hit && hit.water === r.water && hit.riverWidth === r.riverWidth && hit.waterLevel === r.waterLevel && hit.width === r.width && hit.n === r.n) return hit.base;
  const n = r.n,
    cell = r.width / n,
    count = n * n;
  const height = { w: n, h: n, cell, data: r.height };
  const slope = slopeGrid(height);
  const wet = new Uint8Array(count),
    sea = new Uint8Array(count),
    riverMask = new Uint8Array(count);
  const wide = new Uint8Array(count);
  let seaCount = 0,
    waterCount = 0;
  for (let i = 0; i < count; i++) {
    // Cave rock is encoded as water class 2 for Rust; it is not a water source for irrigation.
    if (r.water[i] > 0 && r.water[i] < 4 && !r.rock?.[i]) {
      wet[i] = 1;
      waterCount++;
    }
    if (r.water[i] === 1) {
      sea[i] = 1;
      seaCount++;
    }
    if (r.water[i] === 3) {
      riverMask[i] = r.riverWidth[i] >= 4.5 ? 1 : 2;
      wide[i] = r.riverWidth[i] > 3.7 ? 1 : 0;
    }
  }
  const waterDistance = distanceField(wet, n, n, cell, r.waterLevel);
  const base: RuralBase = {
    slope,
    wet,
    sea,
    riverMask,
    wide,
    seaCount,
    waterCount,
    waterDistance,
    dSea: distanceField(sea, n, n, cell).dist,
    dMain: distanceField(
      Uint8Array.from(riverMask, v => (v === 1 ? 1 : 0)),
      n,
      n,
      cell,
    ).dist,
    hab: Float32Array.from(r.height, (h, i) => (waterCount ? h - waterDistance.val![i] : 99)),
    slopeS: blurGrid(slope, Math.max(1, Math.round(100 / cell)), 2).data,
  };
  ruralBases.set(r.height, { water: r.water, riverWidth: r.riverWidth, waterLevel: r.waterLevel, width: r.width, n: r.n, base });
  return base;
}
/** Compute the raster-only rural fields of `raster` now (call it while waiting on the engine); the land-use stage then reuses them. */
export function prewarmUrbanLanduse(raster: SettlementRaster): void {
  ruralBase(ruralResolution({ raster } as UrbanLanduseInput).raster);
}

/** Adapt cell-centred metres and water levels, without generating or relocating anything. */
export function urbanLanduseWorld(input: UrbanLanduseInput): World {
  const { raster: r, city } = input,
    n = r.n,
    cell = r.width / n,
    count = n * n;
  const height = { w: n, h: n, cell, data: r.height };
  const { slope, sea: _sea, riverMask, wide, seaCount, waterCount, waterDistance, dSea, dMain, hab, slopeS } = ruralBase(r);
  const bridgeZone = new Uint8Array(count);
  const terrain: TerrainLayer = {
    height,
    slope,
    water: r.water,
    flow: createGrid(n, n, cell),
    seaLevel: 0,
    seaFraction: seaCount / count,
    // The drawn water (sea, lakes, river banks), the domains the towns are built against: the land use is cut by
    // it. Without it the fields were decided on the coarse water raster only and ran over the drawn rivers.
    coastline: [],
    lakes: [],
    rivers: input.rivers ?? [],
    waterGeometry: r.geometry?.water,
    receiver: new Int32Array(count).fill(-1),
    filled: r.height,
    downSide: 'S',
    seaSide: null,
  };
  const world: World = {
    seed: input.seed,
    mapSize: r.width,
    terrain,
    stats: {},
    options: { ...DEFAULTS, seed: input.seed, biome: input.biome, relief: input.relief, mapSize: r.width, culture: city?.culture ?? DEFAULTS.culture, size: sizeForPop(city?.population ?? 0), population: city?.population ?? 0 },
  };
  if (!city) return world;
  // Regional geometry is authoritative outside towns; the retained native graph
  // replaces it inside. This also keeps old approaches out of rural cost fields.
  world.roads = regionalOutsideUrban(input.roads, input.layouts ?? []).map(road => ({ path: road.path, width: road.widths[0] ?? 3, kind: road.rank < 2 ? 'major' : road.rank === 2 ? 'minor' : 'track' }));
  // Urban streets also guide field access; retain each segment's physical width.
  for (const layout of input.layouts ?? [])
    for (const street of layout.streets) {
      if (['boundary', 'wall-lane', 'private', 'collective'].includes(street.role)) continue;
      for (let i = 1; i < street.path.length; i++) {
        const width = ((street.widths[i - 1] ?? 3) + (street.widths[i] ?? street.widths[i - 1] ?? 3)) / 2;
        if (width > 0) world.roads.push({ path: [street.path[i - 1], street.path[i]], width, kind: 'minor' });
      }
    }
  const crossings = [
    ...(input.crossings ?? []).map(path => ({ path, kind: 'bridge' })),
    ...(input.roads?.segments ?? []).flatMap(road => road.crossings),
    ...(input.layouts ?? []).flatMap(layout => layout.streets.filter(street => ['bridge', 'ford', 'causeway'].includes(street.role)).map(street => ({ path: street.path, kind: street.role }))),
  ];
  const pass = new Uint8Array(count);
  for (const { path, kind } of crossings)
    for (let i = 1; i < path.length; i++) {
      visitSegmentCells(height, path[i - 1], path[i], index => {
        bridgeZone[index] = 1;
        pass[index] = Math.max(pass[index], kind === 'ford' ? 2 : 3);
      });
    }
  const fields: SiteFields = { dWater: waterDistance.dist, dSea, dMain, hab, slopeS, riverMask, bridgeZone, wide };
  // A shallow brook is fordable on foot even when there is no road crossing.
  for (let i = 0; i < count; i++) {
    if (r.water[i] === 0) pass[i] = 1;
    else if (r.rock?.[i] || r.water[i] === 4) pass[i] = 0;
    else if (pass[i] === 0 && r.water[i] === 3 && r.riverWidth[i] > 0 && !wide[i]) pass[i] = 2;
  }
  const index = Math.max(0, Math.min(n - 1, Math.floor(city.center.y / cell))) * n + Math.max(0, Math.min(n - 1, Math.floor(city.center.x / cell)));
  world.site = {
    center: city.center,
    archetype: siteArchetype(city),
    offers: { ...city.offers },
    reserveRadius: layoutExtent(input.layouts?.filter(layout => layout.key === city.key))?.radius ?? city.radius,
    cost: { w: n, h: n, cell, data: new Float32Array(0) },
    travel: { from: index, pass },
    fields,
  };
  world.settlements = input.neighbours.filter(s => s.key !== city.key).map((s, i) => ({ ...s, index: i + 1, cls: classOfPop(s.population), archetype: siteArchetype(s), extent: extent(s).outer, region: [], detail: 'lazy' }));
  return world;
}

/** The forest field is Rust (native or WASM): resolved first when the caller did not retain one, then the sync generation runs. */
export async function generateUrbanLanduse(input: UrbanLanduseInput): Promise<UrbanLanduseScene> {
  if (input.forest?.field || input.biome === 'underdark' || input.biome === 'underdark-caverns') return generateUrbanLanduseWith(input);
  const resolved = ruralResolution(input),
    r = resolved.raster;
  const forestInput = resolved.forest?.input ?? ({ seed: seedHash(resolved.seed), climate: [CLIMATE_VALUES.temperate.temperature, CLIMATE_VALUES.temperate.precipitation], height: { x: 0, y: 0, width: r.width, n: r.n, data: r.height }, water: r.water } satisfies ForestFieldInput);
  // The field request runs while the site fields are built below (both read the same retained raster).
  return generateUrbanLanduseWith(resolved, buildForestField(forestInput, resolved.forest && { ...resolved.forest.settings, enabled: true }, input.runtime));
}

export async function generateUrbanLanduseWith(input: UrbanLanduseInput, building?: ForestField | Promise<ForestField>): Promise<UrbanLanduseScene> {
  const start = performance.now();
  input = ruralResolution(input);
  const world = urbanLanduseWorld(input),
    root = new Rng('magna-urbis:' + input.seed);
  const r = input.raster,
    built = await building;
  const forest = input.biome === 'underdark' || input.biome === 'underdark-caverns' ? undefined : (input.forest?.field ?? built);
  if (forest && (Math.abs(forest.x) > 0.001 || Math.abs(forest.y) > 0.001 || Math.abs(forest.width - r.width) > 0.001)) {
    throw new Error('Le couvert forestier et le terrain doivent partager la même emprise.');
  }
  if (capturingRequests()) {
    // The test API's replay capture (v2/requestCapture.ts): the resampled raster and the forest field this run reads.
    const { raster, runtime: _runtime, forest: cover, ...fields } = input;
    captureRequest('landuse', undefined, { ...fields, forest: { settings: cover?.settings, field: forest } }, raster);
  }
  const naturalForest =
    forest &&
    Float32Array.from(r.height, (_, i) => {
      const x = Math.min(forest.n - 1, Math.floor((((i % r.n) + 0.5) / r.n) * forest.n));
      const y = Math.min(forest.n - 1, Math.floor(((Math.floor(i / r.n) + 0.5) / r.n) * forest.n));
      // Box average when the cartographic raster is coarser than the control field.
      const x0 = Math.floor(((i % r.n) / r.n) * forest.n),
        y0 = Math.floor((Math.floor(i / r.n) / r.n) * forest.n);
      const x1 = Math.max(x0 + 1, Math.floor((((i % r.n) + 1) / r.n) * forest.n));
      const y1 = Math.max(y0 + 1, Math.floor(((Math.floor(i / r.n) + 1) / r.n) * forest.n));
      if (forest.n <= r.n) return forest.rgba[(y * forest.n + x) * 4] / 255;
      let sum = 0;
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) sum += forest.rgba[(yy * forest.n + xx) * 4];
      return sum / ((x1 - x0) * (y1 - y0) * 255);
    });
  const profile = input.city?.profile ?? input.layouts?.find(layout => layout.key === input.city?.key)?.programme?.context;
  if (input.city) {
    const settlementFootprints = input.layouts && Object.fromEntries(input.layouts.map(layout => [layout.key, ruralFootprint(layout)]));
    const footprint = unionS([...(input.layouts === undefined ? [extent(input.city)] : Object.values(settlementFootprints!).flat()), ...(input.urbanGreen ?? []).map(area => ({ outer: area.poly, holes: area.holes ?? [] }))]);
    const generated = await generateRuralNative(
      world,
      root,
      undefined,
      undefined,
      {
        footprint,
        population: input.city.population,
        // Existing TS rural buildings remain opt-in through an explicit agricultural
        // function; the retained urban footprint excludes their lots without cropping roofs.
        farmsteads: (profile?.functions?.agricultural ?? 0) > 0 || !!input.ruralOptions?.denserSmallholdings,
        naturalForest,
        settlementFootprints,
        climate: input.climate,
        cropSurplus: input.cropSurplus,
        farmingIntensity: input.farmingIntensity,
        ...(input.farmlandShare !== undefined && input.farmlandShare < 1 ? { farmlandShare: input.farmlandShare } : {}),
        activityReserve: input.activityReserve,
        outbuildings: input.layouts?.find(layout => layout.key === input.city?.key)?.config?.outbuildings,
        ...input.ruralOptions,
      },
      input.soil,
      input.runtime,
    );
    world.landuse = generated.layer;
    world.stats = generated.stats;
    world.landuse.areas = world.landuse.areas.map(a => {
      if (a.kind !== 'field' || (a as { enclosed?: boolean }).enclosed) return a;
      const shape = softenRuralGround({ outer: a.poly, holes: a.holes ?? [] });
      return { ...a, poly: shape.outer, holes: shape.holes };
    });
  } else {
    world.landuse = await generateNaturalCoverNative(world.terrain, input.biome, root, naturalForest, input.runtime);
  }
  if (input.urbanGreen?.length) world.landuse.areas.push(...input.urbanGreen);
  // Keep urban streets as well as regional roads in the displayed forest's
  // occupation. The rural reserve alone does not clear a continuous road core.
  world.landuse.forestCorridors = forestCorridors(world, false);
  world.stats.ms = Math.round(performance.now() - start);
  world.stats.rasterCellMeters = input.raster.width / input.raster.n;
  world.stats.areas = world.landuse.areas.length;
  const { seed, options, mapSize, landuse, stats } = world;
  return { seed, options, mapSize, landuse, stats, context: input.city && { archetype: siteArchetype(input.city), offers: { ...input.city.offers }, resources: [...(input.city.resources ?? profile?.resources ?? [])], profile } };
}

/** Settlement placement tolerates coarse cells; small agricultural holdings do
 * not. Refine the display adapter only, with a bounded 1024² working grid.
 * Heights remain an interpolation of retained samples, water keeps its native
 * classification and the source arrays are never modified. */
const resolutions = new WeakMap<Float32Array, { water: Uint8Array; width: number; n: number; raster: SettlementRaster }>();
function ruralResolution(input: UrbanLanduseInput): UrbanLanduseInput {
  const r = input.raster,
    n = Math.min(1024, Math.ceil(r.width / 20));
  if (n <= r.n) return input;
  const hit = resolutions.get(r.height);
  if (hit && hit.water === r.water && hit.width === r.width && hit.n === r.n) return { ...input, raster: hit.raster };
  const raster = upsampledRaster(r, n);
  resolutions.set(r.height, { water: r.water, width: r.width, n: r.n, raster });
  return { ...input, raster };
}
function upsampledRaster(r: SettlementRaster, n: number): SettlementRaster {
  const height = new Float32Array(n * n),
    water = new Uint8Array(n * n),
    waterLevel = new Float32Array(n * n);
  const riverWidth = new Float32Array(n * n),
    riverIds = new Int32Array(n * n),
    rock = r.rock ? new Uint8Array(n * n) : undefined;
  // Agricultural geometry always uses the retained placement raster. Reusing a
  // previously displayed forest field must not change the height source.
  const source = { n: r.n, width: r.width, data: r.height };
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = y * n + x,
        sx = Math.max(0, Math.min(source.n - 1, ((x + 0.5) / n) * source.n - 0.5));
      const sy = Math.max(0, Math.min(source.n - 1, ((y + 0.5) / n) * source.n - 0.5));
      const x0 = Math.floor(sx),
        y0 = Math.floor(sy),
        x1 = Math.min(source.n - 1, x0 + 1),
        y1 = Math.min(source.n - 1, y0 + 1);
      const tx = sx - x0,
        ty = sy - y0;
      height[i] = (source.data[y0 * source.n + x0] * (1 - tx) + source.data[y0 * source.n + x1] * tx) * (1 - ty) + (source.data[y1 * source.n + x0] * (1 - tx) + source.data[y1 * source.n + x1] * tx) * ty;
      const j = Math.min(r.n - 1, Math.floor(((y + 0.5) / n) * r.n)) * r.n + Math.min(r.n - 1, Math.floor(((x + 0.5) / n) * r.n));
      water[i] = r.water[j];
      waterLevel[i] = r.waterLevel[j];
      riverWidth[i] = r.riverWidth[j];
      riverIds[i] = r.riverIds[j];
      if (rock) rock[i] = r.rock![j];
    }
  return { ...r, n, height, water, waterLevel, riverWidth, riverIds, ...(rock ? { rock } : {}) };
}

/** Programme and enclosure choices feeding the countryside on both pages. */
export function cityCountrysideOptions(parcel: import('../../../rust/bridge/urban').Partition | undefined): NonNullable<UrbanLanduseInput['ruralOptions']> {
  return { streetAlignedHomes: parcel?.config?.streetAlignedHomes, denserSmallholdings: parcel?.config?.denserSmallholdings, fieldEnclosure: parcel?.enclosure?.field, fieldMaterial: parcel?.enclosure?.fieldMaterial };
}
