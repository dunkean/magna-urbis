import { describe, expect, it } from 'vitest';
import { TerrainCache, type TerrainStore } from '../src/v2/cache';
import { defaultSettings, adaptedExtent } from '../src/v2/settings';
import { terrainCacheKey, retainedTerrainMatchesSettings, generateTerrain, planRegion, generateTown, generateTowns } from '../src/v2/engine';
import { parseProject, serializeProject } from '../src/v2/project';
import type { V2Settings } from '../src/v2/contracts';
import type { TerrainLayer } from '../src/gen/types';
import { renameMap } from '../src/v2/mapNaming';

class RetainedStore implements TerrainStore {
  readonly data = new Map<string, TerrainLayer>();
  async get(key: string): Promise<TerrainLayer | undefined> {
    const value = this.data.get(key);
    return value ? structuredClone(value) : undefined;
  }
  async put(key: string, value: TerrainLayer): Promise<void> {
    this.data.set(key, structuredClone(value));
  }
  async clear(): Promise<void> {
    this.data.clear();
  }
}
function settings(): V2Settings {
  const settings = defaultSettings();
  settings.runtime = { backend: 'typescript', compute: 'cpu', source: 'procedural' };
  settings.generation = 'procedural';
  settings.extent = 1200;
  settings.settlementCount = 1;
  settings.options.seed = 'magna-urbis-v2';
  settings.options = {
    ...settings.options,
    population: 80,
    size: 'hamlet',
    coast: 'none',
    river: 'none',
    relief: 'flat',
    walls: 'none',
    castle: 'no',
    importedHeight: { w: 8, h: 8, rgba: new Uint8Array(0), elevations: Float32Array.from({ length: 64 }, (_, i) => 20 + (i % 8) * 0.1) },
  };
  return settings;
}
// Captured historical .2 layout and its original 64-bit FP32-pixel fingerprint.

describe('V2 retained generation pipeline', () => {
  it('keeps metre heightmap imports usable by the classic TypeScript engine', async () => {
    const s = settings(),
      image = s.options.importedHeight!;
    s.terrain = { sketch: { version: 1, resolution: 8, processing: 'surface', heights: Array.from(image.elevations!) } };
    delete s.options.importedHeight;
    const world = await generateTerrain(s, undefined, new TerrainCache(new RetainedStore()));
    expect(world.options.importedHeight?.elevations).toEqual(image.elevations);
    expect(world.stats['v2.terrainKey']).toBe(terrainCacheKey(s));
    expect(s.options.importedHeight).toBeUndefined();
  });

  it('replays an independent urban seed without changing the retained terrain, sites or regional roads', async () => {
    const s = settings(),
      terrain = await generateTerrain(s, undefined, new TerrainCache(new RetainedStore()));
    const region = await planRegion(terrain, s),
      original = structuredClone(region);
    const first = await generateTown(region, s, 'main');
    s.urban = { backend: 'typescript', local: { main: { seed: 'another-city-draw' } } };
    const next = await generateTown(first, s, 'main');
    const repeat = await generateTown(region, s, 'main');
    expect(next.urban).not.toEqual(first.urban);
    expect(next.urban).toEqual(repeat.urban);
    expect(next.seed).toBe(region.seed);
    expect(next.terrain.height.data).toBe(region.terrain.height.data);
    expect(next.roads).toEqual(region.roads);
    expect(next.settlements!.map(({ key, center, radius }) => ({ key, center, radius }))).toEqual(region.settlements!.map(({ key, center, radius }) => ({ key, center, radius })));
    delete s.urban.local!.main.seed;
    const restored = await generateTown(next, s, 'main');
    expect(restored.urban).toEqual(first.urban);
    expect(region).toEqual(original);
  });
  it('edits and persists map names without changing retained terrain, roads or buildings', async () => {
    const s = settings(),
      terrain = await generateTerrain(s, undefined, new TerrainCache(new RetainedStore()));
    const region = await planRegion(terrain, s),
      town = await generateTown(region, s, 'main');
    const originalNames = structuredClone(town.names),
      key = terrainCacheKey(s);
    s.options.language = 'english';
    s.naming = { title: 'The Copper Coast', places: { main: 'Valmont' } };
    const named = renameMap(town, s);
    expect(named.names?.town).toBe('The Copper Coast');
    expect(named.names?.family).toBe('english');
    expect(named.settlements?.find(place => place.main)?.name).toBe('Valmont');
    expect(named.names?.entries.some(entry => entry.kind === 'town' && entry.text === 'Valmont')).toBe(true);
    // River/site display names are detached; physical geometry remains shared and unchanged.
    expect(named.terrain.height).toBe(town.terrain.height);
    expect(named.terrain.rivers.map(river => river.path)).toEqual(town.terrain.rivers.map(river => river.path));
    expect(named.roads).toBe(town.roads);
    expect(named.urban?.buildings).toBe(town.urban?.buildings);
    expect(named.urban?.streets).toEqual(town.urban?.streets);
    expect(town.names).toEqual(originalNames);
    expect(terrainCacheKey(s)).toBe(key);
    const loaded = parseProject(serializeProject(s, named));
    expect(loaded.settings.naming).toEqual(s.naming);
    expect(loaded.world?.names).toEqual(named.names);
    const rebuilt = renameMap(await generateTown(named, s, 'main'), s);
    expect(rebuilt.names?.town).toBe('The Copper Coast');
    expect(rebuilt.settlements?.find(place => place.main)?.name).toBe('Valmont');
  });
  it('starts with a 6 km region independent of later settlement settings and their terrain cache key', () => {
    const settings = defaultSettings(),
      originalKey = terrainCacheKey(settings);
    expect(settings.extent).toBe(6000);
    settings.options.population = 100000;
    settings.settlementCount = 12;
    settings.options.culture = 'medina';
    settings.options.sprawl = 2;
    expect(adaptedExtent(settings)).toBe(6000);
    expect(terrainCacheKey(settings)).toBe(originalKey);
  });
  it('retains the optional automatic extent recommendation and accepts a fixed extent', () => {
    const small = defaultSettings();
    small.extent = 'auto';
    small.generation = 'procedural';
    small.runtime!.source = 'procedural';
    const large = structuredClone(small);
    large.options.population = 100000;
    large.settlementCount = 12;
    expect(adaptedExtent(large)).toBe(40000);
    expect(adaptedExtent(small)).toBe(40000);
    large.extent = 4000;
    expect(adaptedExtent(large)).toBe(4000);
    small.generation = 'neural';
    expect(adaptedExtent(small)).toBe(40000);
  });
  it('keys only the terrain dependencies, including FP32 content and generation runtime', () => {
    const a = settings(),
      b = structuredClone(a);
    b.options.style = 'atlas';
    b.options.culture = 'medina';
    b.options.biome = 'desert';
    b.appearance = { style: 'night', contours: false, landuse: false, labels: true };
    b.local.main = { sprawl: 1.5 };
    expect(terrainCacheKey(b)).toBe(terrainCacheKey(a));
    b.options.importedHeight!.elevations![0] += 0.001;
    expect(terrainCacheKey(b)).not.toBe(terrainCacheKey(a));
    b.options.importedHeight!.elevations!.set(a.options.importedHeight!.elevations!);
    b.runtime = { backend: 'rust', source: 'procedural', compute: 'cpu' };
    expect(terrainCacheKey(b)).not.toBe(terrainCacheKey(a));
    const transport = structuredClone(b);
    transport.runtime!.localServer = 'http://127.0.0.1:18791';
    transport.runtime!.pythonServer = 'http://127.0.0.1:18793';
    expect(terrainCacheKey(transport)).toBe(terrainCacheKey(b));
    b.generation = transport.generation = 'neural';
    b.runtime!.source = transport.runtime!.source = 'neural-wasm';
    b.runtime!.neuralAssets = './neural/';
    transport.runtime!.neuralAssets = 'https://models.example.test/custom-neural/';
    expect(terrainCacheKey(transport)).not.toBe(terrainCacheKey(b));
  });
  it('a village after a relief run with a fallback neural source still matches the retained terrain', () => {
    const relief = defaultSettings();
    relief.generation = 'neural';
    relief.extent = 4000;
    delete relief.options.importedHeight;
    relief.runtime = { backend: 'native', compute: 'auto', source: 'neural-python', localServer: 'http://127.0.0.1:8791', pythonServer: 'http://127.0.0.1:8793' };
    const world = { seed: relief.options.seed, mapSize: 4000, stats: { 'v2.terrainKey': terrainCacheKey({ ...relief, extent: 4000 }) } } as never;
    for (const runtime of [
      { backend: 'rust', compute: 'gpu', source: 'neural-wasm', autoBackend: true },
      { backend: 'native', compute: 'auto', source: 'neural' },
      { backend: 'native', compute: 'cpu', source: 'neural-wasm', localServer: 'http://127.0.0.1:18791' },
    ] as V2Settings['runtime'][]) {
      const village = structuredClone(relief);
      village.runtime = runtime;
      expect(retainedTerrainMatchesSettings(world, village)).toBe(true);
    }
    const changed = structuredClone(relief);
    changed.options.relief = 'mountains';
    expect(retainedTerrainMatchesSettings(world, changed)).toBe(false);
  });
  it('restores persistent terrain across cache instances and protects cached arrays from callers', async () => {
    const store = new RetainedStore(),
      first = new TerrainCache(store),
      s = settings();
    const generated = await generateTerrain(s, undefined, first);
    expect(generated.stats['v2.cache']).toBe('miss');
    const original = generated.terrain.height.data[0];
    const originalCover = structuredClone(generated.landuse);
    generated.terrain.height.data[0] = 12345;
    if (generated.landuse?.areas[0]?.poly[0]) generated.landuse.areas[0].poly[0].x += 12345;
    const memory = await generateTerrain(s, undefined, first);
    expect(memory.stats['v2.cache']).toBe('memory');
    expect(memory.terrain.height.data[0]).toBe(original);
    expect(memory.landuse).toEqual(originalCover);
    const freshInstance = await generateTerrain(s, undefined, new TerrainCache(store));
    expect(freshInstance.stats['v2.cache']).toBe('disk');
    expect(freshInstance.terrain.height.data).toEqual(memory.terrain.height.data);
    s.options.biome = 'desert';
    const biome = await generateTerrain(s, undefined, first);
    expect(biome.stats['v2.cache']).toBe('memory');
    expect(biome.terrain.height.data).toEqual(memory.terrain.height.data);
  });
  it('creates sites and routes without urban plans, then generates a town deterministically without changing terrain', async () => {
    const s = settings(),
      t = await generateTerrain(s, undefined, new TerrainCache(new RetainedStore()));
    const region = await planRegion(t, s);
    expect(region.site).toBeDefined();
    expect(region.settlements).toHaveLength(1);
    expect(region.urban).toBeUndefined();
    expect(region.settlements?.every(place => !place.urban)).toBe(true);
    const individual = await generateTown(region, s, 'main');
    const all = await generateTowns(region, s);
    expect(individual.urban?.buildings.length).toBeGreaterThan(0);
    expect(individual.urban).toEqual(all.urban);
    expect(individual.terrain.height.data).toEqual(t.terrain.height.data);
    expect(individual.roads).toEqual(region.roads);
    expect(region.urban).toBeUndefined();
    const changed = structuredClone(s);
    changed.options.relief = 'mountains';
    // A relief setting changed without a new relief never stops a town: it is built on the ground that is there.
    const kept = await generateTown(region, changed, 'main');
    expect(kept.terrain.height.data).toEqual(t.terrain.height.data);
    expect(kept.urban?.buildings.length).toEqual(individual.urban?.buildings.length);
    changed.options.relief = s.options.relief;
    changed.options.population = 500;
    // assertRegion (engine.ts, e692cfc5b) no longer refuses changed placement settings: the town keeps the placed sites and roads.
    const pending = await generateTown(region, changed, 'main');
    expect(pending.settlements?.map(place => place.population)).toEqual(region.settlements?.map(place => place.population));
    expect(pending.roads).toEqual(region.roads);
  });
  it('round trips complete worlds, FP32 imports, costs with Infinity and a seed-only recipe', async () => {
    const s = settings(),
      t = await generateTerrain(s, undefined, new TerrainCache(new RetainedStore()));
    s.appearance = { style: 'cadastre', contours: false, landuse: true, labels: false };
    const region = await planRegion(t, s);
    region.site!.cost.data[0] = Infinity;
    const mods = [{ settlementKey: 'main', buildingIndex: 0, patch: { storeys: 3 } }];
    const loaded = parseProject(serializeProject(s, region, mods));
    expect(loaded.settings.options.importedHeight!.elevations).toBeInstanceOf(Float32Array);
    expect(loaded.world!.terrain.height.data).toEqual(region.terrain.height.data);
    expect(loaded.world!.terrain.receiver).toBeInstanceOf(Int32Array);
    expect(loaded.world!.site!.cost.data[0]).toBe(Infinity);
    expect(loaded.mods).toEqual(mods);
    expect(loaded.settings.appearance).toEqual(s.appearance);
    expect(parseProject(serializeProject(s)).world).toBeUndefined();
  });
  it('keeps an already created auto-sized terrain when the requested composition changes', async () => {
    const s = settings();
    s.extent = 'auto';
    s.options.mapSize = 1200;
    const t = await generateTerrain(s, undefined, new TerrainCache(new RetainedStore()));
    delete s.options.mapSize;
    s.options.population = 500;
    s.settlementCount = 2;
    expect(adaptedExtent(s)).toBeGreaterThan(t.mapSize);
    const region = await planRegion(t, s);
    expect(region.mapSize).toBe(t.mapSize);
    expect(region.terrain.height.data).toEqual(t.terrain.height.data);
  });
  it('applies local morphology without replanning and retains local metadata on the generated town', async () => {
    const s = settings(),
      terrain = await generateTerrain(s, undefined, new TerrainCache(new RetainedStore()));
    const region = await planRegion(terrain, s);
    s.local.main = { sprawl: 1.5, walls: 'none', language: 'japanese' };
    const town = await generateTown(region, s, 'main');
    expect(town.settlements![0].options!.sprawl).toBe(1.5);
    expect(town.settlements![0].options!.language).toBe('japanese');
    expect(town.site!.center).toEqual(region.site!.center);
    expect(town.roads).toEqual(region.roads);
    expect(town.terrain.height.data).toEqual(terrain.terrain.height.data);
  });
  it('rejects malformed dimensions, unknown formats, nonfinite parameters and unavailable neural paths', async () => {
    const s = settings();
    expect(() => parseProject('{"format":"other"}')).toThrow('Format');
    s.options.importedHeight!.w = 7;
    expect(() => serializeProject(s)).toThrow('dimensions');
    s.options.importedHeight!.w = 8;
    s.options.center = { x: NaN, y: 1 };
    expect(() => serializeProject(s)).toThrow('non fini');
    delete s.options.center;
    s.generation = 'neural';
    delete s.options.importedHeight;
    await expect(generateTerrain(s)).rejects.toThrow('modèle neuronal');
  });
  it('builds on the ground of an archived project with a retired terrain key', async () => {
    const s = settings(),
      terrain = await generateTerrain(s, undefined, new TerrainCache(new RetainedStore()));
    const region = await planRegion(terrain, s);
    const key = JSON.parse(String(region.stats['v2.terrainKey']));
    key[0] = 'mu-v2-ts-2026-10-28.1';
    region.stats['v2.terrainKey'] = JSON.stringify(key);
    expect(retainedTerrainMatchesSettings(region, s)).toBe(false);
    expect((await generateTown(region, s, 'main')).urban?.buildings.length).toBeGreaterThan(0);
  });
});
