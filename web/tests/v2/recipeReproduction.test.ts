import { describe, expect, it } from 'vitest';
import type { World } from '../../src/gen/types';
import { codeBaseline, decodeCityCode, encodeCityCode, isSharedRecipe } from '../../src/v2/cityCode';
import { writeExtras } from '../../src/v2/cityCodeExtras';
import { firstPendingGeneration } from '../../src/v2/fullGeneration';
import { setMapDimensions } from '../../src/v2/mapDimensions';
import { effectiveRegion, regionSpec } from '../../src/v2/regionSettings';
import { resetSettings } from '../../src/v2/settingsReset';
import { recordGenerationValidity } from '../../src/v2/stageValidity';
import { startupPlan } from '../../src/v2/startup';
import { effectiveTerrainSettings } from '../../src/v2/terrainSettings';
import { urbanSeed } from '../../src/v2/urbanSeeds';
import { familyOf, isChanged, pendingChanges, resetSetting } from '../../src/v2/beta/changes';

const original = '7b2c0k201gb1-002z3q0z4pv_o01na8o40';
const region = () => decodeCityCode(original).settings;
function reopen(settings: ReturnType<typeof region>) {
  const code = encodeCityCode(settings);
  const decoded = decodeCityCode(code).settings;
  expect(encodeCityCode(decoded)).toBe(code);
  return decoded;
}

describe('sharing an effective recipe', () => {
  it('distinguishes a complete recipe from a bare seed and keeps the original code stable', () => {
    expect(isSharedRecipe(original)).toBe(true);
    expect(isSharedRecipe('https://magna-urbis.org/#city=' + original)).toBe(true);
    expect(isSharedRecipe('7b2c0k')).toBe(false);
    expect(isSharedRecipe('my own seed!')).toBe(false);
    expect(encodeCityCode(region())).toBe(original);
    expect(effectiveRegion(region()).placement.list).toHaveLength(5);
  });

  it('keeps every custom square, its outermost pins and its population plan', () => {
    const codes = new Set<string>();
    for (let side = 13100; side <= 15000; side += 100) {
      const settings = region();
      setMapDimensions(settings, side, side);
      codes.add(encodeCityCode(settings));
      settings.pins = [{ x: side - 1, y: side - 1 }];
      const decoded = reopen(settings);
      expect(decoded.extent).toBe(side);
      expect(decoded.pins).toEqual(settings.pins);
      expect(effectiveRegion(decoded)).toEqual(effectiveRegion(settings));
    }
    expect(codes.size).toBe(20);
    for (const [x, y] of [
      [2400, 2400],
      [15000, 14000],
      [33000, 33000],
    ]) {
      const settings = codeBaseline();
      setMapDimensions(settings, x, y);
      settings.pins = [{ x: x - 1, y: y - 1 }];
      const decoded = reopen(settings);
      expect([decoded.extent, decoded.options.mapDimensions, decoded.pins]).toEqual([x, settings.options.mapDimensions, settings.pins]);
    }
  });

  it('preserves numeric choices, manual positions, site preferences and fixed lists', () => {
    const settings = region();
    Object.assign(settings.terrain!.hydrology!, { resolution: 256, vectorResolution: 512, braiding: 0 });
    settings.settlementCount = 8;
    Object.assign(settings.options, { population: 12000, roads: 4, siteType: 'bridge', center: { x: 4100, y: 5900 } });
    settings.local.main = { center: { x: 4200, y: 6000 }, siteType: 'pass', sitePrefs: { woodland: 0.6 }, roads: 5 };
    const list = effectiveRegion(settings).placement.list.map((spec, i) => ({ ...spec, position: { x: 2500 + 300 * i, y: 4040 } }));
    settings.region!.placement = { mode: 'list', list, edgeMargin: 0.274, main: { ...regionSpec(), position: { x: 4200, y: 6000 } } };
    settings.region!.customPlaces = [{ ...regionSpec('place-3', 1200), name: 'Sahrij', position: { x: 4500.25, y: 5600 } }];
    const decoded = reopen(settings);
    expect(decoded.terrain!.hydrology).toEqual(settings.terrain!.hydrology);
    expect(decoded.region).toEqual(settings.region);
    expect(decoded.local).toEqual(settings.local);
    expect(decoded.options).toEqual(settings.options);
    expect(decoded.settlementCount).toBe(8);
    expect(effectiveRegion(decoded)).toEqual(effectiveRegion(settings));
  });

  it('includes explicit urban seeds without mutating the open project', () => {
    const settings = region();
    settings.urban = { seed: 'xxxxxx', local: { main: { seeds: { streets: 'Rue des Prés' } } } };
    const before = structuredClone(settings);
    const decoded = reopen(settings);
    expect(urbanSeed(decoded, 'main', 'streets')).toBe('Rue des Prés');
    expect(urbanSeed(decoded, 'site-1', 'houses')).toBe('xxxxxx');
    expect(settings).toEqual(before);
  });

  it('keeps all 16 sprawl choices at both scopes and reads the old digit scale', () => {
    for (let i = 5; i <= 20; i++) {
      const settings = codeBaseline();
      settings.options.sprawl = i / 10;
      settings.local.main = { sprawl: (25 - i) / 10 };
      const decoded = reopen(settings);
      expect(decoded.options.sprawl).toBe(i / 10);
      expect(decoded.local.main.sprawl).toBe((25 - i) / 10);
    }
    expect(decodeCityCode('magnas-86').settings.options.sprawl).toBeCloseTo(0.975806451613);
    expect(decodeCityCode('magnas-82').settings.options.sprawl).toBe(0.5);
  });

  it('invalidates roads in both directions and keeps independent exit requests', () => {
    const settings = region();
    const world = { stats: {}, options: settings.options, settlements: [], mapSize: settings.extent } as unknown as World;
    for (const action of ['terrain', 'region', 'roads'] as const) recordGenerationValidity(world, settings, action);
    expect(firstPendingGeneration(settings, world)).toBeUndefined();
    settings.region!.roads = null;
    expect(reopen(settings).region?.roads).toBeNull();
    expect(firstPendingGeneration(settings, world)?.id).toBe('settle-roads');
    recordGenerationValidity(world, settings, 'roads');
    delete settings.region!.roads;
    expect(firstPendingGeneration(settings, world)?.id).toBe('settle-roads');
    settings.region!.roads = { exits: { ...effectiveRegion(settings).roads!.exits } };
    expect(reopen(settings).region!.roads).toEqual(settings.region!.roads);
  });

  it('reports the affected redraw in the beta interface and restores implicit roads', () => {
    const now = region(),
      before = region();
    now.region!.roads = null;
    expect(isChanged('region.roads', now, before)).toBe(true);
    expect(pendingChanges(now, before).places).toEqual(['region.roads']);
    resetSetting('region.roads', now, before);
    expect(now.region!.roads).toBeUndefined();
    expect(familyOf('options.mapDimensions.width')).toBe('land');
    expect(familyOf('runtime.resolution')).toBe('land');
    expect(familyOf('settlementCount')).toBe('places');
    expect(familyOf('local.main.center.x')).toBe('places');
  });

  it('rejects invalid overrides instead of merging arbitrary keys', () => {
    for (const extras of [{ sites: [['__proto__', { roads: 5 }]] }, { sites: [['', { seed: 'abcdef' }]] }, { exact: [['', 0, 12]] }, { list: [{}] }, { count: 101 }]) {
      expect(() => decodeCityCode('magnas:' + writeExtras(extras as never))).toThrow();
    }
  });

  it('keeps explicit runtime overrides in a code and clears them for reset and fresh sessions', () => {
    const settings = region();
    Object.assign(settings.runtime!, { resolution: 256, erosion: 1.5 });
    settings.region!.roads = { density: 0.22 };
    settings.region!.placement = { mode: 'list', list: [regionSpec()] };
    settings.terrain!.forest = { density: 1.75 };
    settings.terrain!.hydrology!.vectorResolution = 512;
    settings.local.main = { walls: 'none', population: 3000 };
    expect(effectiveTerrainSettings(reopen(settings), 14000)).toMatchObject({ resolution: 256, erosion: 1.5 });
    expect(effectiveTerrainSettings(resetSettings(settings), 6000)).toMatchObject({ resolution: 512, erosion: 1 });
    const saved = { settings, mods: [] };
    const options = { explicit: false, restore: false, random: () => 0.31 };
    const plan = startupPlan(codeBaseline(), saved, options);
    if (plan.mode !== 'fresh') throw new Error('Expected fresh startup');
    expect(plan.settings.region).toBeUndefined();
    expect(plan.settings.local).toEqual({});
    expect(plan.settings.terrain?.forest).toBeUndefined();
    expect(plan.settings.terrain?.hydrology).toEqual({ engine: 'vector' });
    expect(plan.settings.runtime).toEqual(resetSettings(settings).runtime);
    expect(startupPlan(codeBaseline(), saved, { ...options, restore: true })).toEqual({ mode: 'restore', saved });
    expect(settings.local.main.population).toBe(3000);
  });
});
