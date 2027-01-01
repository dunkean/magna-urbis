/// <reference lib="webworker" />
/** Makes one town at a time. The iframe (`quick`) receives drawing vectors in steps: the land, the town's plan (first as the engine
 * drafts it), its buildings. The studio receives the same town as an editable world, with the surroundings around it.
 * A request may bring the port that its answers take. The next request abandons it at the end of its stage. */
import { finishSurroundings, generateTerrain, generateTowns, namesRenamedAfterActions, planRegion } from './engine';
import { cityEmbedBounds, cityEmbedSettings, compactTownBounds } from './cityEmbedGeneration';
import { defaultSettings } from './settings';
import { landHeightRange, planRelief } from './cityEmbedRelief';
import { nativeCityRecords, nativeCitiesOf } from './nativeProducts';
import { retryNativeStage } from './runtimeChoices';
import { townPlanOf } from '../render/composition';
import { minimalFeatures } from './minimalFeatures';
import { cityEmbedShowsStreet } from './cityEmbedStreets';
import { cityEmbedStartsWithBlocks, packMinimalFeatures, type CityPreviewMap, type CityPreviewRequest, type CityPreviewResponse, type CityPreviewStep, type CityPreviewWarmUp } from './cityPreviewMap';
import { cityEmbedHints } from './cityEmbedInput';
import { payloadOptions } from './cityEmbedOptions';
import { packWorldPartitions } from './urbanPack';
import { packWorldLanduse } from './landusePack';
import { wasmThreadsInfo } from '../../../rust/bridge/wasmThreads';
import { loadCoreWasm } from '../../../rust/bridge/wasmRuntime';
import { noTerrainCache } from './cache';
import { generationValidityKeys } from './stageValidity';
import type { V2Settings, ProgressCallback } from './contracts';
import type { RustTownSnapshot } from './rustUrban';
import type { Layout } from '../../../rust/bridge/urban';
import type { World } from '../gen/types';
import type { Rect4 } from '../render/view';
import { mapWeather } from './display/mapWeather';

const scope = self as unknown as DedicatedWorkerGlobalScope;
/** The studio's countryside: the forest the iframe skips for speed. Whatever shapes the town itself is unchanged, except the
 * terrain's erosion when the link asks for it (`erosion`: the studio's default amount). */
function studioSettings(settings: V2Settings, erosion: boolean): V2Settings {
  const { forest: _forest, erosion: iframeErosion, ...terrain } = settings.terrain ?? {};
  const forest = defaultSettings().terrain?.forest;
  return { ...settings, terrain: { ...terrain, ...(forest ? { forest } : {}), ...(erosion ? {} : { erosion: iframeErosion }) } };
}

/** Experiment (`previewErosion=1`): the same seed, relief, extent, resolution, placement and network, eroded, under the
 * iframe's town products, which are kept as built. The recorded stage keys are refreshed for the new terrain, so the studio
 * treats the town as current: it is not regenerated, though it was laid out on the uneroded heights. */
async function erodeRetainedTerrain(world: World, settings: V2Settings, progress: ProgressCallback): Promise<World> {
  const eroded = await generateTerrain(settings, progress, undefined, undefined, undefined, { prepareDisplay: false, includeLandCover: false });
  world.terrain = eroded.terrain;
  world.landuse = undefined;
  world.stats['v2.terrainKey'] = eroded.stats['v2.terrainKey'];
  for (const name of Object.keys(world.stats)) {
    if (!name.startsWith('v2.valid:')) continue;
    const id = name.slice('v2.valid:'.length),
      split = id.indexOf(':'),
      town = split < 0 ? undefined : id.slice(split + 1),
      key = generationValidityKeys(settings, world, town).get(split < 0 ? id : id.slice(0, split));
    if (key !== undefined) world.stats[name] = key;
  }
  return world;
}
// The iframe has no map labels. Skip the name pass that the studio applies after its generation.
namesRenamedAfterActions();
/** The plan's frame stays when the buildings reach only a little past it: the drawing does not move as it is completed. */
function settledBounds(plan: Rect4 | undefined, full: Rect4): Rect4 {
  if (!plan) return full;
  const slack = 0.04 * Math.max(plan.maxX - plan.minX, plan.maxY - plan.minY);
  return full.minX >= plan.minX - slack && full.minY >= plan.minY - slack && full.maxX <= plan.maxX + slack && full.maxY <= plan.maxY + slack ? plan : full;
}
const buildingsOf = (cities: ReturnType<typeof nativeCitiesOf>): number => cities.reduce((sum, city) => sum + (city.scene?.buildings.length ?? 0), 0);
// A burg already supplies the population, culture and layout controls. Use the
// idle pool lanes during terrain and road generation for its reference blocks.
// The real placement may change the inputs. Rust only reuses exact probe hits.
async function prepareCapacity(settings: V2Settings, submitted: () => void) {
  const [wasm, { resolveRustUrbanControls }] = await Promise.all([loadCoreWasm(), import('./rustUrban')]);
  const { mode, threads } = wasmThreadsInfo();
  if (mode !== 'threads' || threads < 6) return;
  const { layout } = resolveRustUrbanControls(settings, 'main', settings.options);
  const pool = wasm as typeof wasm & { prepare_preview_capacity?: (population: number, config: string) => void };
  if (!pool.prepare_preview_capacity) return;
  pool.prepare_preview_capacity(settings.options.population, JSON.stringify(layout));
  submitted();
}

/** Starts the engine before any burg is known. The modules of the later stages load while it compiles. */
function warmUp({ compile: port }: CityPreviewWarmUp) {
  const compiled =
    port &&
    new Promise<WebAssembly.Module | undefined>(resolve => {
      port.onmessage = ({ data }) => resolve(data);
      port.onmessageerror = () => resolve(undefined);
    });
  void Promise.all([loadCoreWasm(compiled), import('./platform'), import('./region'), import('./rustUrban'), import('./urbanEditScope'), import('./urbanEditMerge'), import('./cityEmbedRoofs')]).catch(() => undefined);
}

let latest = 0,
  work = Promise.resolve();
scope.onmessage = ({ data, ports }: MessageEvent<CityPreviewRequest | CityPreviewWarmUp>) => {
  if ('warm' in data) return warmUp(data);
  const turn = ++latest,
    answers: Pick<MessagePort, 'postMessage'> = ports?.[0] ?? scope;
  /** Between two stages: the requests that came during the last one are read, and may make this town useless. */
  const wanted = async () => {
    await new Promise(resolve => setTimeout(resolve));
    if (turn !== latest) throw new Error('Another town was asked for.');
  };
  // One town at a time: the stages share the engine's retained terrain and its early plan.
  return (work = work.then(async () => {
    if (turn !== latest) return;
    try {
      // The first answer means that the engine works, and no longer loads.
      if (!data.local) await loadCoreWasm();
      await wanted();
      await make(data, (message, transfer = []) => answers.postMessage(message, transfer), wanted);
    } catch (error) {
      if (turn === latest) answers.postMessage({ type: 'error', error: error instanceof Error ? error.message : String(error) } satisfies CityPreviewResponse);
    }
  }));
};

async function make({ source, hints: given, options: chosen, local, quick, studio }: CityPreviewRequest, send: (message: CityPreviewResponse, transfer?: Transferable[]) => void, wanted: () => Promise<void>) {
  const hints = source === undefined ? given! : cityEmbedHints(source),
    options = source === undefined ? chosen : payloadOptions(source);
  const blocksOnly = cityEmbedStartsWithBlocks(hints.population);
  let settings = cityEmbedSettings(hints, local, quick ? 'compact' : 'detailed', options);
  // Timings the frame shows in its dataset: each stage, and the engine's own progress stages between them.
  const timing: Record<string, number> = {},
    began = performance.now();
  let current = { stage: '', at: performance.now() };
  const lap = (next: string) => {
    const now = performance.now();
    if (current.stage) timing['stage-' + current.stage] = Math.round((timing['stage-' + current.stage] ?? 0) + now - current.at);
    current = { stage: next, at: now };
  };
  const spent = (name: string, start: number) => {
    timing[name] = Math.round((timing[name] ?? 0) + performance.now() - start);
  };
  const timed = async <T>(name: string, run: () => Promise<T> | T): Promise<T> => {
    const start = performance.now();
    try {
      return await run();
    } finally {
      spent(name, start);
    }
  };
  const progress: ProgressCallback = value => {
    if (value.stage !== current.stage) lap(value.stage);
    send({ type: 'progress', progress: value });
  };
  const stage = <T>(run: (effective: V2Settings) => Promise<T>) =>
    retryNativeStage(
      settings,
      run,
      effective => {
        settings = effective;
      },
      'all',
    );
  const towns = (on: World, through: 'layout' | 'buildings') => stage(effective => generateTowns(on, { ...effective, urban: { ...effective.urban, through } }, progress, undefined, through, false, false));
  if (!quick) {
    const region = await stage(async effective => planRegion(await generateTerrain(effective, progress, undefined, undefined, undefined, { prepareDisplay: false, includeLandCover: false }), effective, progress, true));
    // The iframe's order, blocks then buildings: the studio receives the same town.
    let world = await towns(blocksOnly ? await towns(region, 'layout') : region, 'buildings');
    settings = studioSettings(settings, !!studio?.erosion);
    if (studio?.erosion) world = await stage(effective => erodeRetainedTerrain(world, effective, progress));
    const finished = await stage(effective => finishSurroundings(world, effective, progress));
    if (hints.source === 'azgaar-burg') finished.stats['fmg.preview'] = 1;
    const cover = packWorldLanduse(finished),
      packed = packWorldPartitions(cover.world);
    return send({ type: 'studio-city', world: packed.world, settings }, [...cover.transfer, ...packed.transfer]);
  }
  const recipe = settings.appearance!.composition!,
    plan = townPlanOf(recipe);
  let ground: CityPreviewMap['ground'] | undefined, relief: Pick<CityPreviewMap['ground'], 'heightRange' | 'relief'> | undefined, planBounds: Rect4 | undefined;
  /** Draws and sends without waiting: the engine's early plan comes in the middle of its blocking call. */
  const post = (world: World, cities: ReturnType<typeof nativeCitiesOf>, step: CityPreviewStep, roofs?: ReadonlyMap<string, string>) => {
    const layouts = cities.flatMap(city => city.layouts),
      start = performance.now();
    const drawn = [...minimalFeatures({ ...world, landuse: undefined }, { cities, cityByKey: nativeCityRecords(world) ?? {} }, plan.parcels, cityEmbedShowsStreet, roofs && (id => roofs.get(id)), true)];
    const bounds = settledBounds(planBounds, compactTownBounds(drawn) ?? cityEmbedBounds(world)),
      geometry = packMinimalFeatures(drawn);
    if (step === 'draft' || step === 'plan') planBounds = bounds;
    spent('features', start);
    const runtime = settings.urban?.backend === 'native' ? 'native' : 'wasm';
    timing['step-' + step] = Math.round(performance.now() - began);
    send(
      {
        type: 'city-preview',
        step,
        runtime,
        wasm: runtime === 'wasm' ? wasmThreadsInfo() : undefined,
        town: { buildings: buildingsOf(cities), layouts: layouts.length, streets: layouts.reduce((sum, layout) => sum + layout.streets.length, 0) },
        map: { bounds, size: world.mapSize, seed: hints.seed, recipe, plan, ground: ground!, geometry },
        timing: { ...timing },
      },
      [geometry.rings.buffer, geometry.coords.buffer],
    );
  };
  /** The drawing of what `world` holds so far. */
  const sendPlan = async (world: World, step: CityPreviewStep) => {
    const cities = nativeCitiesOf(world);
    if (!cities.some(city => city.layouts.length) && step !== 'land') throw new Error('The city map could not be drawn.');
    const { season, calendar } = recipe.effects;
    relief ??= await timed('contours', () => ({ heightRange: landHeightRange(world), relief: settings.terrain?.relief === 'flat' ? undefined : planRelief(world) }));
    // The snow is read at the town: until it is placed, in the middle of the map.
    const middle = { center: { x: world.mapSize / 2, y: world.mapSize / 2 } };
    ground = { ...relief, ...mapWeather(world.settlements?.length ? world : { ...world, settlements: [middle] as World['settlements'] }, settings, season, calendar) };
    const { snow } = ground;
    const roofs = buildingsOf(cities) ? await timed('roofs', async () => (await import('./cityEmbedRoofs')).planRoofColors(cities, hints.culture, snow)) : undefined;
    post(world, cities, step, roofs);
  };
  if (!local && !hints.growth && self.crossOriginIsolated && settings.options.population >= 1000) void prepareCapacity(settings, () => spent('capacity-submitted', began)).catch(() => undefined);
  const region = await stage(async effective => {
    const terrain = await timed('terrain', () => generateTerrain(effective, progress, noTerrainCache, undefined, undefined, { prepareDisplay: false, includeLandCover: false }));
    await wanted();
    // The sea, the river and the relief do not wait for the site and the roads.
    await sendPlan(terrain, 'land');
    return timed('region', () => planRegion(terrain, effective, progress, 'none'));
  });
  await wanted();
  await sendPlan(region, 'land');
  // The same town as one run to the buildings: the engine resumes them on this exact layout.
  const { receiveEarlyPlan } = await import('../../../rust/bridge/urban');
  // A town grown from an older one plans that one first: it is not the town to show.
  if (!hints.growth)
    receiveEarlyPlan(json => {
      const layouts = (JSON.parse(json) as Layout[]).filter(({ key }) => key === 'main');
      if (layouts.length) post(region, [{ layouts } as RustTownSnapshot], 'draft');
    });
  const layout = await timed('layout', () => towns(region, 'layout')).finally(() => receiveEarlyPlan());
  await wanted();
  if (blocksOnly) return sendPlan(layout, 'complete');
  await sendPlan(layout, 'plan');
  const built = await timed('buildings', () => towns(layout, 'buildings'));
  lap('');
  await sendPlan(built, 'complete');
}
