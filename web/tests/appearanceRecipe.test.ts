import { describe, expect, it } from 'vitest';
import { resolvedValues, applyAppearancePatch, type AppearanceInput, type RenderTarget } from '../src/render/appearanceRecipe';
import { resolveStyle } from '../src/render/style/resolve';
import { presetComposition } from '../src/render/composition';
import { renderScene } from '../src/v2/renderScene';
import { internGenerationProducts } from '../src/v2/terrainIntern';
import type { V2TerrainLayer } from '../src/v2/terrainProjection';
import type { World } from '../src/gen/types';
import type { Decor } from '../src/ui/decor';

const base = { mapStyle: 'parchment' as const };
const resolve = (a: AppearanceInput | undefined, nativeCities = false, target: RenderTarget = 'view2d') => resolveStyle(a, base, { nativeCities }, target);

describe('appearance recipe', () => {
  it('uses the elevation diagnostic for stage previews', () => {
    expect(resolveStyle({ style: 'parchment' }, base, { nativeCities: false }, 'view2d', { preview: true })).toMatchObject({ diagnostic: 'elevation', cartography: { labels: false } });
  });
  it('shares the city defaults between 2D, 3D and export when unifiedDefaults is on', () => {
    for (const base of [{ style: 'parchment' as const }, { style: 'parchment' as const, terrainStyle: 'render-v2' as const }]) {
      const a = { ...base, unifiedDefaults: true },
        city = resolve(a).city;
      expect(city).toMatchObject({ view: 'buildings', palette: 'parchment', buildingStyle: 'cartographic', opacity: 0.8 });
      // 2D relief styles paint their houses (shadows, bevels); the 3D view draws volumes instead.
      expect({ ...resolve(a, false, 'view3d').city, painted: city.painted }).toEqual(city);
      expect(resolve(a, false, 'export').city).toEqual(city);
    }
    expect(resolvedValues(resolve(undefined, false, 'view3d')).city?.painted).toBe(false);
  });
  it('uses the perspective and classic canvas defaults by target', () => {
    expect(resolve(undefined, false, 'view3d').city).toMatchObject({ view: 'parcels', palette: 'terrain', opacity: 1 });
    expect(resolve(undefined).vegetation.symbols).toBe('classic');
    expect(resolve(undefined, false, 'export').vegetation.symbols).toBe('canopy');
  });
  it('keeps cadastre flat in 3D while topographic retains its perspective architecture', () => {
    for (const preset of ['cadastre', 'topographic'] as const) {
      const composition = presetComposition(preset),
        input: AppearanceInput = { style: 'parchment', composition };
      for (const target of ['view2d', 'export'] as const) {
        expect(resolve(input, true, target).city.buildingStyle).toBe('silhouette');
        expect(resolve(input, true, target).composition.buildings.meshes).toBe('none');
      }
      const perspective = resolve(input, true, 'view3d');
      expect(perspective.city.buildingStyle).toBe(preset === 'cadastre' ? 'silhouette' : 'cartographic');
      expect(perspective.composition.buildings).toMatchObject(preset === 'cadastre' ? { visible: true, look: 'footprints', meshes: 'none' } : { visible: true, look: 'detailed-volumes', meshes: 'detailed' });
      composition.buildings.visible = false;
      expect(resolve(input, true, 'view3d').composition.buildings.visible).toBe(false);
    }
  });
  it('keys each pass on the fields it reads only', () => {
    const a: AppearanceInput = { style: 'parchment', terrainStyle: 'render-v2' },
      before = resolve(a).keys;
    const composition = presetComposition('satellite'),
      seasonal = presetComposition('satellite');
    seasonal.effects.season = 0.9;
    const base = resolve({ ...a, composition }).keys,
      season = resolve({ ...a, composition: seasonal }).keys;
    expect(season.terrainLook).not.toBe(base.terrainLook);
    // The water pass adds its drawn hydrology regime separately; the appearance key contains only paint settings.
    expect(season.water).toBe(base.water);
    for (const pass of ['terrainBase', 'forest', 'cartography', 'city'] as const) expect(season[pass]).toBe(base[pass]);
    const recolored = resolve({ ...a, colors: { river: '#112233', waterShore: '#445566' } }).keys;
    expect(recolored.water).toBe(before.water);
    const map = resolve({ style: 'atlas' }).keys;
    expect(resolve({ style: 'atlas', colors: { river: '#112233' } }).keys.water).not.toBe(map.water);
    expect(resolve({ ...a, city: { opacity: 0.3 } }).keys.city).not.toBe(before.city);
    expect(resolve({ ...a, city: { opacity: 0.3 } }).keys.cartography).toBe(before.cartography);
  });
  it('explains what a target cannot show and merges view patches', () => {
    const fantasy = resolveStyle({ style: 'parchment', terrainStyle: 'fantasy-ink', painted: true }, base, { nativeCities: false }, 'view3d');
    expect(fantasy.incompatibilities.map(item => item.field)).not.toContain('terrainStyle');
    expect(resolve({ style: 'parchment', terrainStyle: 'render-v2', colors: { river: '#112233' } }).incompatibilities.map(item => item.field)).toContain('colors.river');
    const original: AppearanceInput = { style: 'parchment', city: { opacity: 0.4 } };
    const next = applyAppearancePatch(original, 'parchment', { terrainStyle: 'render-v2', city: { plan: false } });
    expect(next).toMatchObject({ terrainStyle: 'render-v2', city: { opacity: 0.4, plan: false } });
    expect(original).toEqual({ style: 'parchment', city: { opacity: 0.4 } });
  });
});

describe('render scene', () => {
  const native = { width: 1000, resolution: 4 } as never,
    city = { layouts: [{}], stage: 'layout' } as never;
  const make = (): World => ({ seed: 's', options: {}, mapSize: 1000, stats: {}, terrain: { height: { cell: 25 }, v2NativeTerrain: native }, roads: [], debug: { v2RustCities: { a: city } } }) as unknown as World;
  it('keeps products by reference with stable revisions across a shallow copy', () => {
    const world = make(),
      copy = { ...world };
    const a = renderScene(world),
      b = renderScene(copy);
    expect(renderScene(world)).toBe(a);
    expect(b).not.toBe(a);
    expect(b.nativeTerrain).toBe(native);
    expect(b.cities[0]).toBe(city);
    expect(b.revisions).toEqual(a.revisions);
    expect(a.revisions.terrain).toBeGreaterThan(0);
    expect(a.revisions.cities.a).toBeGreaterThan(0);
    expect(a.capabilities).toMatchObject({ nativeTerrain: true, nativeCities: true, vectorWater: false });
    const bare = renderScene({ ...world, terrain: { height: { cell: 25 } }, debug: undefined } as unknown as World);
    expect(bare.nativeTerrain).toBeUndefined();
    expect(bare.cities).toHaveLength(0);
    expect(bare.capabilities.nativeCities).toBe(false);
    expect(bare.revisions.terrain).not.toBe(a.revisions.terrain);
  });
  it('keeps the projected terrain of a retained decor across town edits', () => {
    const decor = { raster: { n: 1, width: 1000, height: new Float32Array([12]) }, meta: { tags: {}, stats: { minHeight: 12, maxHeight: 12 } } } as Decor;
    const world = make();
    const terrain = { ...world.terrain, v2NativeTerrain: undefined, v2Decor: decor };
    const initial = renderScene({ ...world, terrain });
    const edited = renderScene({ ...initial.world, debug: { v2RustCities: { a: { layouts: [{}], stage: 'buildings' } } } });
    expect(edited.terrain).toBe(initial.terrain);
    expect(edited.revisions.terrain).toBe(initial.revisions.terrain);

    const replacement = { ...decor, raster: { ...decor.raster, height: new Float32Array([22]) } };
    const replacedTerrain = { ...terrain, v2Decor: replacement };
    const replaced = renderScene({ ...world, terrain: replacedTerrain });
    expect(replaced.terrain.height[0]).toBe(22);
    expect(replaced.revisions.terrain).not.toBe(initial.revisions.terrain);
  });
  it('keeps native relief and regional roads when generation adds town metadata to a cloned world', () => {
    const world = make();
    world.stats['v2.terrainKey'] = 'same relief';
    const next = structuredClone(world);
    Object.assign(next.terrain, { v2CityGround: { water: new Uint8Array([0]) } });
    const retained = internGenerationProducts(world, next);
    const before = renderScene(world),
      after = renderScene(retained);
    expect(retained.terrain).not.toBe(world.terrain);
    expect(after.terrain).toBe(before.terrain);
    expect(after.revisions).toEqual(before.revisions);
    const changed = structuredClone(retained);
    Object.assign((changed.terrain as V2TerrainLayer).v2NativeTerrain!, { width: 900 });
    expect(renderScene(internGenerationProducts(retained, changed)).terrain).not.toBe(before.terrain);
  });
  it('revises hydrology when the same number of projected reaches move', () => {
    const world = make();
    const river = {
      path: [
        { x: 1, y: 20 },
        { x: 5, y: 20 },
      ],
      width: [1, 1],
    } as World['terrain']['rivers'][number];
    const first = renderScene({ ...world, terrain: { ...world.terrain, rivers: [river] } });
    const moved = renderScene({ ...world, terrain: { ...world.terrain, rivers: [{ ...river, path: river.path.map(point => ({ ...point, y: 30 })) }] } });
    expect(moved.revisions.terrain).toBe(first.revisions.terrain);
    expect(moved.revisions.hydrology).not.toBe(first.revisions.hydrology);
  });
});
