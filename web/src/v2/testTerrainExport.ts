import { createSettlementEngine } from '../../../rust/bridge/settlementEngine';
import { defaultRoadConfig, defaultSettlementConfig, settlementRaster, type RoadConfig, type SettlementConfig } from '../../../rust/bridge/settlements';
import { DEFAULT_HYDROLOGY, type HydrologySettings } from '../../../rust/bridge/hydrology';
import { CLIMATE_VALUES, COAST_DIRECTIONS, DEFAULT_NEURAL_TUNING, NEURAL_RELIEFS, climateOf, isNeuralSource, sampleRustTerrain, type TerrainSettings } from '../../../rust/bridge/terrain';
import { defaultSourceSpacing } from '../../../rust/bridge/terrainDefinition';
import { parseTerrainSketch } from '../../../rust/bridge/terrainSketch';
import { climateZoneOf } from '../../../rust/bridge/terrainClimate';
import models from '../../../rust/models/neural-earth/catalog.json';
import { cityPlacementRequest } from '../ui/cityPlacementRule';
import { captureDecorData, downloadBytes } from '../ui/decorCapture';
import { decorEntry, encodeDecor, type Decor } from '../ui/decor';
import { resolveModelAssets } from './engine';
import { loopbackServer } from './platform';

export interface CatalogDecorOptions {
  id?: string;
  label?: string;
  tags?: Record<string, string>;
  planning?: number;
}

export async function exportCatalogDecor(query: string, file: string, extra?: CatalogDecorOptions) {
  const params = new URLSearchParams(query);
  const value = <T extends string>(key: string, fallback: T) => (params.get(key) as T | null) ?? fallback;
  const number = (key: string, fallback: number) => (params.has(key) ? Number(params.get(key)) : fallback);
  const source = value<NonNullable<TerrainSettings['source']>>('source', 'procedural');
  const sketch = params.get('sketch');
  const climate: NonNullable<TerrainSettings['climate']> = params.get('climate') === 'custom' ? value('climateBase', 'temperate') : value('climate', 'temperate');
  const climateValues = { ...CLIMATE_VALUES[climate] };
  for (const key of Object.keys(climateValues) as (keyof typeof climateValues)[]) climateValues[key] = number(key, climateValues[key]);
  let relief = value<TerrainSettings['relief']>('relief', 'flat');
  if (isNeuralSource(source) && !NEURAL_RELIEFS.includes(relief as (typeof NEURAL_RELIEFS)[number])) relief = 'mixed';
  const settings: TerrainSettings = {
    seed: value('seed', '42'),
    width: number('width', 2400),
    motifSize: number('motif', 10000),
    resolution: 512,
    source,
    relief,
    environment: 'mixed',
    climate,
    climateZone: climateZoneOf(params.get('climateZone')),
    climateValues,
    erosion: number('erosion', 1),
    mountainMix: number('mix', 0.5),
    coastMask: COAST_DIRECTIONS.reduce((mask, direction, i) => (params.get('coasts')?.split(',').includes(direction) ? mask | (1 << i) : mask), 0),
    islandMode: value<NonNullable<TerrainSettings['islandMode']>>('islands', 'island'),
    compute: value<NonNullable<TerrainSettings['compute']>>('compute', 'wasm'),
    generationCompute: value<NonNullable<TerrainSettings['generationCompute']>>('generation', 'cpu'),
    ...(isNeuralSource(source)
      ? {
          ...(sketch ? { sketch: parseTerrainSketch(JSON.parse(sketch)) } : {}),
          neuralAssets: resolveModelAssets(undefined),
          neuralServer: loopbackServer(value('neural', 'http://127.0.0.1:8793')),
          neuralFit: 'scale',
          neuralSlopes: true,
          ...models.defaults,
          neuralTuning: {
            ...DEFAULT_NEURAL_TUNING,
            steps: source === 'neural-python' ? (models.coarse.find(model => model.id === models.defaults.coarseModel)?.steps ?? DEFAULT_NEURAL_TUNING.steps) : DEFAULT_NEURAL_TUNING.steps,
            reliefMode: value('n_reliefMode', 'auto'),
            reliefScale: number('n_reliefScale', 1),
          },
        }
      : { procedural: ['plateau', 'volcano', 'caldera', 'cavern'].includes(relief) ? undefined : { biome: true } }),
    refine: true,
    hydrology: {
      ...DEFAULT_HYDROLOGY,
      enabled: true,
      engine: 'rust',
      main: value<HydrologySettings['main']>('hydro_main', 'auto'),
      meanders: value<HydrologySettings['meanders']>('hydro_meanders', 'natural'),
      lakes: value<HydrologySettings['lakes']>('hydro_lakes', 'auto'),
      compute: value<NonNullable<HydrologySettings['compute']>>('hydro_compute', 'auto'),
    },
  };
  settings.sampleSpacing = number('sampleSpacing', defaultSourceSpacing(settings));
  const runtime = { profile: params.get('profile') === 'local' ? ('local' as const) : ('web' as const), server: loopbackServer(value('localServer', 'http://127.0.0.1:8791')) };
  const terrain = await sampleRustTerrain({ id: 1, generation: 1, kind: 'overview', settings, runtime, region: { x: 0, y: 0, extent: settings.width, resolution: 512 }, display: 'gl' });
  const raster = settlementRaster(terrain);
  const climateInput = climateOf(settings);
  raster.region = { seed: settings.seed, temperature: climateInput.temperature, precipitation: climateInput.precipitation, biome: climate, x: terrain.x, y: terrain.y };
  const defaults = defaultSettlementConfig();
  const config: Partial<SettlementConfig> = JSON.parse(params.get('settlements')!).config;
  const place = cityPlacementRequest({ ...defaults, ...config, main: { ...defaults.main, ...config.main }, counts: { ...defaults.counts, ...config.counts }, relief });
  const roads: RoadConfig = { ...defaultRoadConfig(), ...JSON.parse(params.get('roads')!).config };
  const engine = await createSettlementEngine(runtime);
  try {
    const result = await engine.run({ id: 1, seed: settings.seed, runtime, raster, place, roads });
    if ('error' in result) throw new Error(result.error);
    if (!result.settlements || !result.roads) throw new Error('Rust returned no settlements or roads');
    const decor = captureDecorData(terrain, settings, result.settlements, result.roads, roads, { ...extra, query, pipeline: { stage: 'settlements' } });
    downloadBytes(encodeDecor(decor), file);
    return decorEntry(decor.meta, file);
  } finally {
    await engine.dispose?.();
  }
}
/** Export and refine the terrain displayed by this test page. The live session lasts until the page closes. */
export async function exportSurfaceSource(world: import('../gen/types').World, settings: import('./contracts').V2Settings, query: string, file: string) {
  const [{ nativeTerrainOf }, { effectiveTerrainSettings }, { seedRoot }, { NEURAL_EXTENT }, { neuralWindow, seedHash }, { createInfiniteRefinementProvider }, { createSurfaceLiveBinarySession }, { installSurfaceLive }, { magnaSurfacePresentation }] = await Promise.all([
    import('./nativeProducts'),
    import('./terrainSettings'),
    import('../../../rust/bridge/generationSeed'),
    import('../../../rust/bridge/terrain'),
    import('../../../rust/bridge/terrainAdjust'),
    import('../surface/adapters/infiniteRefinement'),
    import('../ui/surfaceLiveSession'),
    import('../ui/surfaceLive'),
    import('../surface/presentation'),
  ]);
  const terrain = nativeTerrainOf(world);
  if (!terrain?.neural?.neuralToken || settings.runtime?.source !== 'neural-python') throw new Error('No fresh Python neural terrain to export');
  const effective = effectiveTerrainSettings(settings, world.mapSize);
  effective.seed = seedRoot(settings.options.seed);
  const decor = captureDecorData(terrain, effective, { settlements: [], warnings: [], requested: 0, usableKm2: 0, ms: 0 }, undefined, null, { query, pipeline: { stage: 'terrain' } });
  decor.meta.regeneration = { query, crops: [] };
  const provider = await createInfiniteRefinementProvider(
    loopbackServer(settings.runtime.pythonServer ?? 'http://127.0.0.1:8793'),
    { width: terrain.width, n: terrain.field?.n ?? terrain.resolution, data: terrain.field?.data ?? terrain.height },
    {
      seed: terrain.neural.neuralSeed ?? String(seedHash(effective.seed) >>> 0),
      source: 'neural-python',
      neuralToken: terrain.neural.neuralToken,
      neuralWindow: neuralWindow(NEURAL_EXTENT, terrain.width, effective.neuralFit ?? 'crop', effective.neuralSlopes ?? true, effective.coastMask ?? 0),
    },
  );
  const registrationBinding = provider.bindCanonicalField({ width: decor.raster.width, n: decor.raster.n, data: decor.raster.height });
  const live = createSurfaceLiveBinarySession(decor, undefined, provider, () => true, { sourceEpoch: decor.meta.id, sceneEpoch: 'terrain', registrationBinding, presentation: () => magnaSurfacePresentation(query) });
  const disconnect = installSurfaceLive(live);
  window.addEventListener(
    'pagehide',
    () => {
      disconnect();
      void live.dispose();
    },
    { once: true },
  );
  await downloadSurface(decor, file);
}

export async function downloadSurface(decor: Decor, file: string) {
  const { exportSurfaceInWorker } = await import('../ui/surfaceExport');
  const bytes = await exportSurfaceInWorker(decor, undefined, AbortSignal.timeout(240000));
  downloadBytes(new Uint8Array(bytes), file);
}
