import { describe, expect, it, vi } from 'vitest';
import { fakeWorld } from '../../scripts/fakeworld';
import { townTreeLook } from '../../src/render/city/townTreeLook';
import { presetComposition, withGroundVariant, type PresetId } from '../../src/render/composition';
import { resolveStyle } from '../../src/render/style/resolve';
import { TerrainHeights } from '../../src/render/world/heights';
import { SATELLITE_TREES } from '../../src/render/world/treesShader';
import { resolveSettingsAppearance } from '../../src/v2/appearance';
import { MapState } from '../../src/v2/display/mapState';
import { WorldVolumes } from '../../src/v2/display/worldVolumes';
import { exportTreeInputs } from '../../src/v2/exportTrees';
import { defaultSettings } from '../../src/v2/settings';
import { treeMaterial } from '../../src/v2/treeLook';

// Keep the published land products fixed across style switches. Exercise the
// actual compositor's tree options and export inputs without creating a GPU.
vi.mock('../../src/v2/displayForest', async original => {
  const field = { key: 'held', n: 1, width: 1024, x: 0, y: 0, rgba: Uint8Array.of(255, 128, 128, 255) };
  const dry = () => 0;
  return { ...(await original<typeof import('../../src/v2/displayForest')>()), v2DisplayForest: () => field, v2BuildingOccupation: () => ({ read: () => undefined }), v2VegetationWater: () => dry };
});

describe('Satellite trees over a paper wash', () => {
  const style = (id: PresetId, target: 'view2d' | 'view3d' | 'export', quality: 'light' | 'full' = 'full', composition = presetComposition(id)) =>
    resolveStyle({ style: 'parchment', composition, unifiedDefaults: true }, { mapStyle: 'parchment' }, { nativeCities: true }, target, { effectiveQuality: quality });

  it.each(['view2d', 'view3d', 'export'] as const)('uses the same forest and town stamps in %s without changing house colours', target => {
    const satellite = style('satellite', target);
    const wash = style('satellite-2', target);
    expect(treeMaterial(wash)).toMatchObject({ kind: 'physical', forest: { crowns: true }, paper: { color: '#eee2c3' } });
    expect(townTreeLook(satellite)).toMatchObject({ treePalette: 'terrain', treeArt: 'satellite' });
    expect(townTreeLook(wash)).toEqual(townTreeLook(satellite));
    expect(wash.city.palette).toBe('parchment');
    const variant = withGroundVariant(presetComposition('satellite'), 'parchment-render');
    expect(townTreeLook(style('satellite', target, 'full', variant))).toEqual(townTreeLook(satellite));
    variant.buildings.palette = 'ink';
    expect(townTreeLook(style('satellite', target, 'full', variant)).treePalette).toBe('ink');
    expect(townTreeLook(style('painted-map', target)).treeArt).toBe('inked');
    expect(townTreeLook(style('parchment', target)).treePalette).toBe('parchment');
    expect(townTreeLook(style('engraving', target)).treeArt).not.toBe('satellite');
  });

  it('uses the same light-quality forest policy', () => {
    for (const id of ['satellite', 'satellite-2'] as const) expect(style(id, 'view2d', 'light').stack.material).toMatchObject({ kind: 'physical', forest: { crowns: false } });
  });

  it('keeps the physical tree source and model selector inputs on a live switch and in mesh exports', async () => {
    const world = fakeWorld({ mapSize: 1024, clusters: 1, buildings: 0, streets: 0, landAreas: 0 });
    world.roads = [];
    world.settlements = [];
    world.landuse = undefined;
    const settings = defaultSettings();
    const map = new MapState(
      () => {},
      {} as ConstructorParameters<typeof MapState>[1],
      false,
      () => false,
    );
    map.world = world;
    map.settings = settings;
    const parts = { town: {}, water: {}, cartography: {} } as unknown as ConstructorParameters<typeof WorldVolumes>[1];
    const heights = new TerrainHeights(new Float32Array(64).fill(40), 8, 1024, -Infinity, 1);
    const volumes = new WorldVolumes(map, parts, () => heights);
    const select = (id: PresetId) => {
      settings.appearance = { style: 'parchment', composition: presetComposition(id), city: { trees3d: true, treesLock: true, treeDistance: 1400 } };
      map.resolved = resolveSettingsAppearance(settings, world, 'view2d');
      return volumes.trees.inputs();
    };
    const first = select('satellite');
    expect(first?.renderV2).toBe(1);
    expect(select('satellite-2')).toBe(first);
    expect(volumes.trees.shown()).toBe(true);
    expect(volumes.trees.locked?.()).toBe(true);
    expect(volumes.trees.distance()).toBe(1400);
    expect(volumes.trees.palette?.()).toBe(SATELLITE_TREES);
    expect(volumes.bankPalette.paper).toBeDefined();
    const exported = await exportTreeInputs(world, settings);
    expect(exported).toMatchObject({ renderV2: 1, paperMap: false });
    expect(exported?.painted).toBeUndefined();
    expect(select('painted-map')?.painted?.atlas).toBe('inked');
    expect(select('satellite-2')?.painted).toBeUndefined();
  });
});
