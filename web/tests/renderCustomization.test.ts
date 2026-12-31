import { describe, expect, it } from 'vitest';
import { applyRenderColors, COLOR_KEYS, paletteColors, supportsRenderColor, validateRenderColors } from '../src/render/customColors';
import { PALETTES } from '../src/render/styles';
import { terrainStyle } from '../src/render/terrainStyle';
import { waterMaterialPixels } from '../src/render/terrainWater';
import { hydrologyWaterColour } from '../../rust/bridge/hydrologyRender';
import { defaultSettings } from '../src/v2/settings';
import { parseProject, serializeProject, validateSettings } from '../src/v2/project';
import { terrainCacheKey } from '../src/v2/engine';
import { appearanceDisplayOptions, resolveSettingsAppearance, svgOptionsForDisplay } from '../src/v2/appearance';
import { sameDisplay } from '../src/v2/displayState';
import { v2DisplayForest } from '../src/v2/displayForest';
import type { World } from '../src/gen/types';
import { displayWorld } from '../src/render/displayWorld';
import { presetComposition } from '../src/render/composition';

describe('shared render customization', () => {
  it('hides buildings independently of streets, parcels and gardens without changing the retained city', () => {
    const urban = { buildings: [{ kind: 'house' }], masses: [{}], landmarks: [{}], streets: [{}], parcels: [{}], backLand: [{}] } as unknown as NonNullable<World['urban']>;
    const world = { urban, settlements: [{ key: 'town', urban }], roads: [{}] } as unknown as World;
    const shown = displayWorld(world, undefined, false);
    expect(shown.urban?.buildings).toEqual([]);
    expect(shown.urban?.masses).toEqual([]);
    expect(shown.urban?.streets).toBe(urban.streets);
    expect(shown.urban?.parcels).toBe(urban.parcels);
    expect(shown.urban?.backLand).toBe(urban.backLand);
    expect(shown.settlements?.[0].urban?.buildings).toEqual([]);
    expect(world.urban).toBe(urban);
    expect(urban.buildings).toHaveLength(1);
    expect(displayWorld(world)).toBe(world);
  });
  it('isolates palette edits and restores the exact style when overrides are removed', () => {
    const original = structuredClone(PALETTES.parchment),
      defaults = paletteColors(PALETTES.parchment);
    const edited = applyRenderColors(PALETTES.parchment, { groundLow: '#ff0000', forest: '#123456', road: '#abcdef', building: '#654321' });
    expect(edited.hypso).toEqual([
      [0, '#ff0000'],
      [1, defaults.groundHigh],
    ]);
    expect(edited.land.forest).toBe('#123456');
    expect(edited.treeFill).toBe('#123456');
    expect(edited.urban.street).toBe('#abcdef');
    expect(edited.urban.mass).toBe('#654321');
    expect(PALETTES.parchment).toEqual(original);
    expect(applyRenderColors(PALETTES.parchment, {})).toBe(PALETTES.parchment);
    expect(terrainStyle('render3d')).toBe(terrainStyle('render3d', {}));
  });
  it('applies real water colours to the CPU raster and river adapter without changing source distances', () => {
    const distance = Float32Array.of(0, 1000),
      original = distance.slice();
    const water = terrainStyle('atlas', { waterShore: '#102030', waterDeep: '#a0b0c0' }).water;
    expect([...waterMaterialPixels(distance, water, 1000)]).toEqual([16, 32, 48, 160, 176, 192]);
    expect(hydrologyWaterColour('atlas', { river: '#010203' })).toBe('#010203');
    expect(distance).toEqual(original);
  });
  it('persists all tokens and visibility in V2 projects and exports without changing the terrain identity', () => {
    const settings = defaultSettings(),
      key = terrainCacheKey(settings);
    // Road and building visibility live in the composition (composition.ts applyComposition), which the V2 always renders.
    const composition = presetComposition('atlas');
    composition.networks.roads.visible = false;
    composition.buildings.visible = false;
    settings.appearance = { style: 'atlas', colors: Object.fromEntries(COLOR_KEYS.map(key => [key, '#12aBcD'])), composition, forest: { density: 0.5, clearings: 0.8 } };
    expect(() => validateSettings(settings)).not.toThrow();
    expect(parseProject(serializeProject(settings)).settings.appearance).toEqual(settings.appearance);
    expect(terrainCacheKey(settings)).toBe(key);
    const display = appearanceDisplayOptions(settings),
      exported = svgOptionsForDisplay({ layers: { water: false } }, display);
    expect(exported.colors).toEqual(settings.appearance.colors);
    expect(exported.layers).toMatchObject({ roads: false, water: false });
    expect(exported.buildings).toBe(false);
    expect(sameDisplay(display, { ...display, colors: { ...display.colors, road: '#ffffff' } })).toBe(false);
    expect(sameDisplay(display, { ...display, colors: Object.fromEntries(Object.entries(display.colors!).reverse()) })).toBe(true);
  });
  it('rejects malformed or unknown colour tokens at the project boundary', () => {
    for (const value of [[], null, { road: 'red' }, { road: '#fff' }, { road: 'url(#paint)' }, { imaginary: '#123456' }]) expect(() => validateRenderColors(value)).toThrow();
    expect(() => validateRenderColors({ road: '#A0b1C2' })).not.toThrow();
    expect(supportsRenderColor('groundLow', 'render-v2')).toBe(false);
    expect(supportsRenderColor('river', 'render-v2')).toBe(false);
    expect(supportsRenderColor('contour', 'render-v2')).toBe(true);
  });
  it('thins a tropical canopy on the same relief when switching to desert and restores it on reset', async () => {
    const settings = defaultSettings();
    settings.terrain = { climate: 'tropical' };
    settings.appearance = { style: 'atlas', composition: presetComposition('satellite') };
    const height = new Float32Array(64).fill(100);
    const world = { seed: '42', options: { biome: 'tropical' }, mapSize: 1024, terrain: { height: { w: 8, h: 8, cell: 128, data: height }, water: new Uint8Array(64) } } as World;
    const read = () => v2DisplayForest(world, settings, resolveSettingsAppearance(settings, world, 'view2d'));
    const tropical = (await read())!;
    Object.assign(world.terrain, { v2ForestField: tropical });
    settings.appearance.biome = 'desert';
    const desert = (await read())!;
    const cover = (rgba: Uint8Array) => rgba.reduce((sum, value, i) => sum + (i % 4 === 0 ? value : 0), 0);
    expect(cover(desert.rgba)).toBeLessThan(cover(tropical.rgba));
    expect(read()).toBe(desert);
    delete settings.appearance.biome;
    expect(read()).toBe(tropical);
    expect(world.terrain.height.data).toBe(height);
    expect(settings.terrain.climate).toBe('tropical');
  });
  it('repaints satellite canopy over retained heights and caches it without changing terrain or generation settings', async () => {
    const settings = defaultSettings();
    settings.terrain = { forest: { enabled: true, density: 1, clearings: 0.45 } };
    const n = 8,
      height = new Float32Array(n * n).fill(100),
      water = new Uint8Array(n * n);
    const world = { seed: '42', mapSize: 128, terrain: { height: { w: n, h: n, cell: 16, data: height }, water } } as World;
    const before = height.slice(),
      recipe = structuredClone(settings.terrain),
      key = terrainCacheKey(settings);
    // The V2 renders a composition (d1865677): the satellite one carries the procedural canopy.
    const satellite = presetComposition('satellite');
    settings.appearance = { style: 'atlas', composition: satellite, forest: { density: 0.3 } };
    // The field is built in Rust (native or WASM), hence asynchronously; the synchronous accessor then serves the cached one.
    const field = await v2DisplayForest(world, settings, resolveSettingsAppearance(settings, undefined, 'view2d'));
    expect(field?.clearingProfile).toBe('progressive');
    expect(v2DisplayForest(world, settings, resolveSettingsAppearance(settings, undefined, 'view2d'))).toBe(field);
    // Switching the canopy off is a vegetation look of the composition.
    settings.appearance.composition = { ...satellite, vegetation: { ...satellite.vegetation, look: 'none' } };
    expect(v2DisplayForest(world, settings, resolveSettingsAppearance(settings, undefined, 'view2d'))).toBeUndefined();
    expect(height).toEqual(before);
    expect(settings.terrain).toEqual(recipe);
    expect(terrainCacheKey(settings)).toBe(key);
  });
});
