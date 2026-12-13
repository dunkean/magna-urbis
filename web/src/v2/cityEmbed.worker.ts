/// <reference lib="webworker" />
/** The compact plan transfers drawing vectors. Detailed transfers the retained world for the detailed view. The detailed view and
 * the studio opening compute the surroundings around the retained town. */
import { finishSurroundings, generateTerrain, generateTowns, namesRenamedAfterActions, planRegion } from './engine';
import { cityEmbedBounds, cityEmbedSettings, compactTownBounds } from './cityEmbedGeneration';
import { defaultSettings } from './settings';
import { landHeightRange, planRelief } from './cityEmbedRelief';
import { nativeCityRecords, nativeCitiesOf } from './nativeProducts';
import { retryNativeStage } from './runtimeChoices';
import { townPlanOf } from '../render/composition';
import { minimalFeatures } from './minimalFeatures';
import { cityEmbedShowsStreet } from './cityEmbedStreets';
import { cityEmbedStartsWithBlocks, packMinimalFeatures, type CityPreviewRequest, type CityPreviewResponse } from './cityPreviewMap';
import { packWorldPartitions, unpackWorldPartitions } from './urbanPack';
import { packWorldLanduse, unpackWorldLanduse } from './landusePack';
import { wasmThreadsInfo } from '../../../rust/bridge/wasmThreads';
import { readCityLayout, readCityWorld, saveCityLayout } from './cityEmbedCache';
import { generationValidityKeys } from './stageValidity';
import type { V2Settings, ProgressCallback } from './contracts';
import type { World } from '../gen/types';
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
scope.onmessage = async ({ data: { hints, local, mode, base, layoutKey, studio, options, quick } }: MessageEvent<CityPreviewRequest>) => {
  const send = (message: CityPreviewResponse, transfer: Transferable[] = []) => scope.postMessage(message, transfer);
  try {
    const detailed = mode === 'detailed' || !!studio;
    const blocksOnly = cityEmbedStartsWithBlocks(hints.population);
    let settings = cityEmbedSettings(hints, local, detailed ? 'detailed' : 'compact', options);
    // Timings the frame shows in its dataset: each stage, and the engine's own progress stages between them.
    const timing: Record<string, number> = {};
    let current = { stage: '', at: performance.now() };
    const lap = (next: string) => {
      const now = performance.now();
      if (current.stage) timing['stage-' + current.stage] = Math.round((timing['stage-' + current.stage] ?? 0) + now - current.at);
      current = { stage: next, at: now };
    };
    const timed = async <T>(name: string, run: () => Promise<T> | T): Promise<T> => {
      const start = performance.now();
      try {
        return await run();
      } finally {
        timing[name] = Math.round((timing[name] ?? 0) + performance.now() - start);
      }
    };
    const progress: ProgressCallback = value => {
      if (value.stage !== current.stage) lap(value.stage);
      if (base && (value.stage === 'town' || (value.stage === 'urban-layout' && value.completed === 1))) return;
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
    const sendStudio = async (world: World) => {
      settings = studioSettings(settings, !!studio?.erosion);
      if (studio?.erosion) world = await stage(effective => erodeRetainedTerrain(world, effective, progress));
      const finished = await stage(effective => finishSurroundings(world, effective, progress));
      if (hints.source === 'azgaar-burg') finished.stats['fmg.preview'] = 1;
      const cover = packWorldLanduse(finished);
      const packed = packWorldPartitions(cover.world);
      send({ type: 'studio-city', world: packed.world, settings }, [...cover.transfer, ...packed.transfer]);
    };
    if (studio && layoutKey) {
      const cached = await readCityWorld(layoutKey);
      if (cached) {
        settings = cached.settings;
        return await sendStudio(unpackWorldPartitions(unpackWorldLanduse(cached.world)));
      }
    }
    if (detailed && !base && layoutKey) {
      const world = await readCityLayout(layoutKey);
      if (world) base = { world, compact: true };
    }
    const retained = base && unpackWorldPartitions(unpackWorldLanduse(base.world));
    let region =
      retained ??
      (await stage(async effective => {
        const terrain = await timed('terrain', () => generateTerrain(effective, progress, undefined, undefined, undefined, { prepareDisplay: false, includeLandCover: false }));
        return timed('region', () => planRegion(terrain, effective, progress, true));
      }));
    // Replay the iframe's blocks-then-buildings order so the studio receives the same town.
    if (studio && !retained && blocksOnly) region = await stage(effective => generateTowns(region, { ...effective, urban: { ...effective.urban, through: 'layout' } }, progress, undefined, 'layout', false, false));
    // A detailed view below 20,000 inhabitants resumes a layout that already holds its buildings.
    const world = detailed && retained && !blocksOnly ? retained : await timed('towns', () => stage(effective => generateTowns(region, effective, progress, undefined, effective.urban?.through, false, false)));
    lap('');
    if (studio) return await sendStudio(world);
    const cities = nativeCitiesOf(world),
      cityByKey = nativeCityRecords(world) ?? {};
    if (retained) world.stats['fmg.keptLayout'] = Number(!!cityByKey.main && cityByKey.main.layouts === nativeCityRecords(retained)?.main?.layouts);
    const buildings = cities.reduce((sum, city) => sum + (city.scene?.buildings.length ?? 0), 0);
    const layouts = cities.flatMap(city => city.layouts);
    if (!layouts.length) throw new Error('The city map could not be drawn.');
    const runtime = world.stats['v2.urbanBackend'] === 'rust-native-cpu' ? 'native' : 'wasm';
    const common = { type: 'city-preview', runtime, wasm: runtime === 'wasm' ? wasmThreadsInfo() : undefined, town: { buildings, layouts: layouts.length, streets: layouts.reduce((sum, layout) => sum + layout.streets.length, 0) } } as const;
    if (detailed) {
      const bounds = cityEmbedBounds(world);
      // Add the surroundings (natural cover, forest, fields and orchards) only to the detailed view.
      const finished = await timed('landuse', () => stage(effective => finishSurroundings(world, studioSettings(effective, false), progress)));
      lap('');
      const cover = packWorldLanduse(finished);
      const packed = packWorldPartitions(cover.world);
      send({ ...common, mode: 'detailed', world: packed.world, bounds, settings, timing }, [...cover.transfer, ...packed.transfer]);
      return;
    }
    const recipe = settings.appearance!.composition!;
    const plan = townPlanOf(recipe);
    const features = (roofs?: Map<string, string>) => [...minimalFeatures({ ...world, landuse: undefined }, { cities, cityByKey }, plan.parcels, cityEmbedShowsStreet, roofs && (id => roofs.get(id)), true)];
    const { season, calendar } = recipe.effects;
    const ground = await timed('contours', () => ({ ...mapWeather(world, settings, season, calendar), heightRange: landHeightRange(world), relief: settings.terrain?.relief === 'flat' ? undefined : planRelief(world) }));
    const roofs = quick && buildings ? await timed('roofs', async () => (await import('./cityEmbedRoofs')).planRoofColors(cities, hints.culture, ground.snow)) : undefined;
    const { bounds, geometry } = await timed('features', () => {
      const drawn = features(roofs);
      return { bounds: compactTownBounds(drawn) ?? cityEmbedBounds(world), geometry: packMinimalFeatures(drawn) };
    });
    const fmgRoads = hints.source === 'azgaar-burg' ? await timed('fmg-road-ink', async () => (await import('./fmgRoadInk')).fmgRoadInk(world, layouts)) : undefined;
    const map = { bounds, size: world.mapSize, recipe, plan, ground, fmgRoads };
    send({ ...common, mode: 'compact', map: { ...map, geometry }, timing: { ...timing } }, [geometry.rings.buffer, geometry.coords.buffer]);
    if (quick) return;
    // The culture's roof colours come after the first paint: they read the buildings' materials (a separate module).
    if (buildings) {
      const roofed = await timed('roofs', async () => packMinimalFeatures(features((await import('./cityEmbedRoofs')).planRoofColors(cities, hints.culture, ground.snow))));
      send({ ...common, mode: 'compact', roofed: true, map: { ...map, geometry: roofed }, timing }, [roofed.rings.buffer, roofed.coords.buffer]);
    }
    // The first paint only waits for drawing vectors. Persist the resumable layout from this worker.
    const packed = packWorldPartitions(world);
    if (layoutKey && (await saveCityLayout(layoutKey, packed.world))) send({ type: 'layout-ready' });
    else send({ type: 'layout-ready', world: packed.world }, packed.transfer);
  } catch (error) {
    send({ type: 'error', error: error instanceof Error ? error.message : String(error) });
  }
};
