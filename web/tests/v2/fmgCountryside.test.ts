import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { TerrainData } from '../../../rust/bridge/terrain';
import type { World } from '../../src/gen/types';
import { cityEmbedHints } from '../../src/v2/cityEmbedInput';
import { cityEmbedSettings } from '../../src/v2/cityEmbedGeneration';
import { decodeCityCode } from '../../src/v2/cityCode';
import { serializeProject, parseProject } from '../../src/v2/project';
import { effectiveRegion } from '../../src/v2/regionSettings';
import { regionalPopulation } from '../../src/v2/regionalPopulation';
import { activitySitesOf } from '../../src/v2/activitySites';
import { nativeCityRecords } from '../../src/v2/nativeProducts';
import { projectEngineTerrain } from '../../src/v2/terrainProjection';
import { finishSurroundings, generateTowns, planRegion, terrainCacheKey } from '../../src/v2/engine';

const source = JSON.stringify({ format: 'fmg-burg-v1', i: 17, name: 'Ruralford', mfcgSeed: 'fmg-countryside-17', population: 2500, elevation: 80, temperature: 12, precipitation: 900, biome: { id: 6 }, coast: null, river: false, culture: { base: 'English', type: 'Generic' } });

function digest(value: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(value, (key, v) => (['ms', 'timing', 'timings', 'generationMs', 'generation_ms'].includes(key) ? undefined : v)))
    .digest('hex');
}

/** A retained physical plain: exercise actual WASM placement, roads, town and land use without a GPU. */
function terrain(settings: ReturnType<typeof cityEmbedSettings>): World {
  const n = 128,
    width = settings.extent as number,
    height = new Float32Array(n * n).fill(20);
  const data = {
    x: 0,
    y: 0,
    width,
    resolution: n,
    minHeight: 20,
    maxHeight: 20,
    globalMinHeight: 20,
    globalMaxHeight: 20,
    motifSize: 10000,
    height,
    normalX: new Float32Array(n * n),
    normalY: new Float32Array(n * n),
    normalZ: new Float32Array(n * n).fill(1),
    caveMask: new Uint8Array(0),
    generationMs: 0,
    field: { n, data: height.slice(), exact: true, floor: 0 },
  } as TerrainData;
  return { seed: settings.options.seed, options: settings.options, mapSize: width, terrain: projectEngineTerrain(data), stats: { 'v2.terrainKey': terrainCacheKey(settings) } };
}

describe('FMG countryside', () => {
  it('shares normal rural destinations between preview, studio imports and reopened projects', () => {
    const hints = cityEmbedHints(source),
      preview = cityEmbedSettings(hints, false),
      studio = decodeCityCode(source).settings;
    const region = effectiveRegion(studio),
      population = regionalPopulation(studio);
    expect(region.placement.list).toHaveLength(1);
    expect(region.placement.list[0]).toMatchObject({ key: 'main', name: 'Ruralford', population: 2500 });
    expect(region.placement.farmDensity).toBe(1);
    expect(region.placement.remotePlaces).toBe(1);
    expect(population.isolatedCount).toBeGreaterThan(0);
    expect(effectiveRegion(preview).placement).toEqual(region.placement);
    expect(regionalPopulation(preview)).toEqual(population);
    expect(effectiveRegion(parseProject(serializeProject(studio)).settings).placement).toEqual(region.placement);
    expect(regionalPopulation(parseProject(serializeProject(studio)).settings)).toEqual(population);
    expect(decodeCityCode(source).settings).toEqual(studio);
  });

  it('keeps the preview town intact while completing repeatable rural buildings, routes and land use', async () => {
    const hints = cityEmbedHints(source);
    const run = async () => {
      const settings = cityEmbedSettings(hints, false);
      settings.region = { ...settings.region, resolution: 128 };
      const region = await planRegion(terrain(settings), settings);
      const preview = await generateTowns(region, settings, undefined, undefined, 'buildings', false, false);
      const town = nativeCityRecords(preview)!.main;
      expect(town).toBeDefined();
      const before = digest({ layouts: town.layouts, partitions: town.partitions, scene: town.scene });
      const finished = await finishSurroundings(preview, settings);
      expect(nativeCityRecords(finished)!.main).toBe(town);
      expect(digest({ layouts: town.layouts, partitions: town.partitions, scene: town.scene })).toBe(before);
      expect(finished.settlements![0].population).toBe(2500);
      expect(activitySitesOf(finished).length).toBeGreaterThan(0);
      expect(activitySitesOf(finished).some(site => site.buildings.length > 0)).toBe(true);
      expect(finished.landuse!.areas.some(area => ['field', 'garden', 'orchard', 'pasture'].includes(area.kind))).toBe(true);
      expect(finished.roads!.length).toBeGreaterThan(0);
      return { town: before, activities: digest(activitySitesOf(finished)), roads: digest(finished.roads), landuse: digest(finished.landuse) };
    };
    // Independent fresh worlds: equality must not depend on a cached preview or persisted map.
    expect(await run()).toEqual(await run());
  }, 180000);
});
