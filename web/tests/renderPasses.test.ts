import { presetComposition, type CompositionRecipe } from '../src/render/composition';
import { describe, expect, it } from 'vitest';
import { type AppearanceInput } from '../src/render/appearanceRecipe';
import { resolveStyle } from '../src/render/style/resolve';
import { PASS_ORDER, PASSES, PassState, ResourceCache, passKeys, type PassName } from '../src/v2/passes/pass';

const revisions = { terrain: 1, hydrology: 1, roads: 2, landuse: 3, settlements: 4, names: 5, cities: { main: 6 } };
const base = { mapStyle: 'parchment' as const };
const keysOf = (a: AppearanceInput, v = revisions, layers = {}) => passKeys({ r: resolveStyle(a, base, { nativeCities: true }, 'view2d'), revisions: v, layers, effective: 'e', forestEffective: 'f', worldSig: 'w' });
/** Passes a PassState would run when moving from appearance `a` to `b`. */
async function reruns(a: AppearanceInput, b: AppearanceInput, v2 = revisions): Promise<PassName[]> {
  const state = new PassState(),
    runners = Object.fromEntries(PASS_ORDER.map(name => [name, () => undefined])) as Record<PassName, () => void>;
  await state.run(() => keysOf(a), runners);
  return state.run(() => keysOf(b, v2), runners);
}
const v2: AppearanceInput = { style: 'parchment', terrainStyle: 'render-v2' };

describe('render passes', () => {
  it('declares a contract for every pass', () => {
    expect(Object.keys(PASSES).sort()).toEqual([...PASS_ORDER].sort());
    for (const spec of Object.values(PASSES)) expect(spec.inputs.length).toBeGreaterThan(0);
  });
  // The date reaches the water only through its drawn regime (waterRegime.ts drawnWaterKey): a date that keeps it
  // leaves the water product key, so no water pass and no river upload. The vector map reads its seasonal palette when
  // it paints (CanvasRendererDeps.palette): nothing of it is built again.
  it('a season change repaints the ground, the water only when its drawn regime moves; a lighting change only the terrain look', async () => {
    const withEffects = (change: (c: CompositionRecipe) => void): AppearanceInput => {
      const composition = presetComposition('parchment');
      change(composition);
      return { ...v2, composition };
    };
    const plain = withEffects(() => undefined),
      autumn = withEffects(c => {
        c.effects.season = 0.9;
      });
    expect(await reruns(plain, autumn)).toEqual(['terrainLook']);
    const waterKey = (a: AppearanceInput, climateZone: 'temperate' | 'arctic'): string => passKeys({ r: resolveStyle(a, base, { nativeCities: true }, 'view2d'), revisions, layers: {}, effective: 'e', climateZone, forestEffective: 'f', worldSig: 'w' }).water;
    expect(waterKey(autumn, 'temperate')).toBe(waterKey(plain, 'temperate'));
    // A freeze is a new regime: the frozen rivers and lakes are drawn once, at the freeze.
    const winter = withEffects(c => {
      c.effects.season = 0;
    });
    expect(waterKey(winter, 'arctic')).not.toBe(waterKey(plain, 'arctic'));
    expect(
      await reruns(
        plain,
        withEffects(c => {
          c.effects.lighting.azimuth = 200;
        }),
      ),
    ).toEqual(['terrainLook']);
  });
  it('water colours re-run the look (shared uniform) and the water pass, never the upload, forest or cartography', async () => {
    const map: AppearanceInput = { style: 'parchment', terrainStyle: 'engraving' };
    const ran = await reruns(map, { ...map, colors: { river: '#123456' } });
    expect(ran).toEqual(expect.arrayContaining(['terrainLook', 'water']));
    for (const other of ['terrainData', 'forest', 'cartography', 'overlays']) expect(ran).not.toContain(other);
  });
  it('labels and legend only touch the overlays pass', async () => {
    expect(await reruns(v2, { ...v2, labels: false })).toEqual(['overlays']);
    expect(await reruns(v2, { ...v2, legend: true })).toEqual(['overlays']);
  });
  it('text edits touch only overlays in the material display', () => {
    for (const preset of ['cadastre', 'satellite', 'atlas'] as const) {
      const composition = presetComposition(preset),
        a: AppearanceInput = { style: 'parchment', composition };
      const before = keysOf(a, revisions),
        next = structuredClone(composition);
      next.text.size = 1.6;
      next.text.groups.landmarks = false;
      const after = keysOf({ ...a, composition: next }, revisions);
      expect(PASS_ORDER.filter(pass => before[pass] !== after[pass])).toEqual(['overlays']);
    }
  });
  it('land use, roads and painted rebuild the cartography only', async () => {
    expect(await reruns(v2, { ...v2, landuse: false })).toEqual(['cartography']);
    expect(await reruns(v2, { ...v2, roads: false })).toEqual(['cartography']);
  });
  it('refreshes the paper ground look when the export hides woods or their ink changes', () => {
    const parchment: AppearanceInput = { style: 'parchment', composition: presetComposition('parchment') };
    const before = keysOf(parchment);
    expect(keysOf(parchment, revisions, { landuse: false }).terrainLook).not.toBe(before.terrainLook);
    const materialKey = (appearance: AppearanceInput) => {
      const r = resolveStyle(appearance, base, { nativeCities: true }, 'view2d');
      return passKeys({ r, material: JSON.stringify(r.stack.material), revisions, layers: {}, effective: 'e', forestEffective: 'f', worldSig: 'w' }).terrainLook;
    };
    expect(materialKey({ ...parchment, colors: { forest: '#123456' } })).not.toBe(materialKey(parchment));
    expect(keysOf(parchment, revisions, { labels: false }).terrainLook).toBe(before.terrainLook);
  });
  it('retains the city map across changes to its paint and the tree control', async () => {
    expect(await reruns(v2, { ...v2, city: { palette: 'ink', trees3d: true } })).toEqual([]);
    expect(keysOf({ ...v2, composition: presetComposition('painted-map') }).city).toBe(keysOf(v2).city);
    expect(keysOf(v2, { ...revisions, cities: { main: 7 } }).city).not.toBe(keysOf(v2).city);
  });
  it('a new World with the same revisions re-runs nothing; a new terrain re-runs the terrain passes', async () => {
    expect(await reruns(v2, v2, { ...revisions })).toEqual([]);
    const ran = await reruns(v2, v2, { ...revisions, terrain: 9 });
    expect(ran).toEqual(expect.arrayContaining(['terrainLook', 'water', 'cartography']));
  });
  it('refreshes retained ground occupation after a road edit', () => {
    const before = keysOf(v2),
      after = keysOf(v2, { ...revisions, roads: 90 });
    expect(before.terrainLook).not.toBe(after.terrainLook);
    expect(before.city).toBe(after.city);
  });
  it('updates painted woods and the ground together when a retained map becomes a desert', () => {
    const r = resolveStyle({ ...v2, painted: true, vegetation: 'canopy' }, base, { nativeCities: true }, 'view2d');
    expect(r.cartography.painted || r.vegetation.symbols === 'canopy').toBe(true);
    const keys = (climateZone: 'temperate' | 'desert', density: number) =>
      passKeys({ r, revisions, layers: {}, effective: climateZone, climateZone, forestEffective: JSON.stringify([{ density }, climateZone]), worldSig: 'same world' });
    const before = keys('temperate', 1),
      desert = keys('desert', 1);
    expect(desert.cartography).not.toBe(before.cartography);
    expect(desert.terrainLook).not.toBe(before.terrainLook);
    expect(desert.cartography).not.toBe(keys('desert', 0.5).cartography);
    expect(desert.city).toBe(before.city);
  });
  it('refreshes the ground and water after geometry changes within the same terrain', async () => {
    expect(await reruns(v2, v2, { ...revisions, hydrology: 90 })).toEqual(['terrainLook', 'water']);
  });
  it('keeps water and the native town through placement metadata and keeps all passes through a contour toggle', () => {
    const appearance: AppearanceInput = { style: 'parchment', composition: presetComposition('painted-map') };
    const before = keysOf(appearance);
    const placed = keysOf(appearance, { ...revisions, settlements: 97 });
    expect(placed.water).toBe(before.water);
    expect(placed.city).toBe(before.city);
    expect(placed.semantic).toBe(before.semantic);
    const composition = structuredClone(appearance.composition!);
    composition.ground.contours = !composition.ground.contours;
    expect(keysOf({ ...appearance, composition })).toEqual(before);
  });
  it('a failed pass keeps its key so it runs again', async () => {
    const state = new PassState(),
      runners = Object.fromEntries(PASS_ORDER.map(name => [name, () => undefined])) as Record<PassName, () => void>;
    let fail = true;
    runners.water = () => {
      if (fail) throw new Error('boom');
    };
    await expect(state.run(() => keysOf(v2), runners)).rejects.toThrow('boom');
    fail = false;
    expect(await state.run(() => keysOf(v2), runners)).toEqual(['water', 'frame', 'cartography', 'overlays', 'semantic', 'city']);
  });
  it('the resource cache reuses by key and evicts the oldest', () => {
    const cache = new ResourceCache(2);
    let made = 0;
    expect(cache.get('a', () => ++made)).toBe(1);
    expect(cache.get('a', () => ++made)).toBe(1);
    cache.get('b', () => ++made);
    cache.get('c', () => ++made);
    expect(cache.get('a', () => ++made)).toBe(4);
  });
});
