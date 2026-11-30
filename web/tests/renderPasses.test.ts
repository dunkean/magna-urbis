import { presetComposition, type CompositionRecipe } from '../src/render/composition';
import { describe, expect, it } from 'vitest';
import { type AppearanceInput } from '../src/render/appearanceRecipe';
import { resolveStyle } from '../src/render/style/resolve';
import { BackgroundJob, PASS_ORDER, PASSES, PassState, ResourceCache, passKeys, type PassName } from '../src/v2/passes/pass';

const revisions = { terrain: 1, roads: 2, landuse: 3, settlements: 4, names: 5, cities: { main: 6 } };
const base = { mapStyle: 'parchment' as const };
const keysOf = (a: AppearanceInput, v = revisions, mode: 'gpu' | 'cpu' = 'gpu', layers = {}) => passKeys({ r: resolveStyle(a, base, { nativeCities: true }, 'view2d'), revisions: v, layers, mode, effective: 'e', forestEffective: 'f', worldSig: 'w' });
/** Passes a PassState would run when moving from appearance `a` to `b`. */
async function reruns(a: AppearanceInput, b: AppearanceInput, v2 = revisions, mode: 'gpu' | 'cpu' = 'gpu'): Promise<PassName[]> {
  const state = new PassState(),
    runners = Object.fromEntries(PASS_ORDER.map(name => [name, () => undefined])) as Record<PassName, () => void>;
  await state.run(() => keysOf(a), runners);
  return state.run(() => keysOf(b, v2, mode), runners);
}
const v2: AppearanceInput = { style: 'parchment', terrainStyle: 'render-v2', renderer: 'composite' };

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
    const waterKey = (a: AppearanceInput, climateZone: 'temperate' | 'arctic'): string => passKeys({ r: resolveStyle(a, base, { nativeCities: true }, 'view2d'), revisions, layers: {}, mode: 'gpu', effective: 'e', climateZone, forestEffective: 'f', worldSig: 'w' }).water;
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
    const map: AppearanceInput = { style: 'parchment', terrainStyle: 'engraving', renderer: 'composite' };
    const ran = await reruns(map, { ...map, colors: { river: '#123456' } });
    expect(ran).toEqual(expect.arrayContaining(['terrainLook', 'water']));
    for (const other of ['terrainData', 'forest', 'cartography', 'overlays']) expect(ran).not.toContain(other);
  });
  it('labels and legend only touch the overlays pass', async () => {
    expect(await reruns(v2, { ...v2, labels: false })).toEqual(['overlays']);
    expect(await reruns(v2, { ...v2, legend: true })).toEqual(['overlays']);
  });
  it('text edits touch only overlays on both raster and GPU grounds', () => {
    for (const mode of ['cpu', 'gpu'] as const)
      for (const preset of ['cadastre', 'satellite', 'atlas'] as const) {
        const composition = presetComposition(preset),
          a: AppearanceInput = { style: 'parchment', composition };
        const before = keysOf(a, revisions, mode),
          next = structuredClone(composition);
        next.text.size = 1.6;
        next.text.groups.landmarks = false;
        const after = keysOf({ ...a, composition: next }, revisions, mode);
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
    expect(keysOf(parchment, revisions, 'gpu', { landuse: false }).terrainLook).not.toBe(before.terrainLook);
    expect(keysOf({ ...parchment, colors: { forest: '#123456' } }).terrainLook).not.toBe(before.terrainLook);
    expect(keysOf(parchment, revisions, 'gpu', { labels: false }).terrainLook).toBe(before.terrainLook);
  });
  it('city appearance re-runs the city pass only', async () => {
    expect(await reruns(v2, { ...v2, city: { palette: 'ink' } })).toEqual(['city']);
  });
  it('a new World with the same revisions re-runs nothing; a new terrain re-runs the terrain passes', async () => {
    expect(await reruns(v2, v2, { ...revisions })).toEqual([]);
    const ran = await reruns(v2, v2, { ...revisions, terrain: 9 });
    expect(ran).toEqual(expect.arrayContaining(['terrainData', 'terrainLook', 'forest', 'water', 'cartography']));
  });
  it('the CPU raster is the terrain look pass; the GPU look has no raster inputs', () => {
    expect(keysOf(v2, revisions, 'gpu').terrainLook).not.toBe(keysOf(v2, revisions, 'cpu').terrainLook);
    expect(keysOf(v2, revisions, 'gpu').forest).not.toBe(keysOf(v2, revisions, 'cpu').forest);
  });
  it('a changed road refreshes GPU woods and the raster forest without regenerating terrain or cities', () => {
    for (const mode of ['cpu', 'gpu'] as const) {
      const before = keysOf(v2, revisions, mode),
        after = keysOf(v2, { ...revisions, roads: 90 }, mode);
      expect(before[mode === 'gpu' ? 'forest' : 'terrainLook']).not.toBe(after[mode === 'gpu' ? 'forest' : 'terrainLook']);
      expect(before.terrainData).toBe(after.terrainData);
      expect(before.city).toBe(after.city);
    }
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
  it('a background pass product survives a later set() that keeps its key, and a rerun supersedes it', async () => {
    // Forest race (satellite views without trees): a change that moves the forest key starts the live forest update,
    // the next control (labels off) calls set() again before it lands. That set() skips the forest pass, so the
    // update must still apply; the update it superseded must not.
    const state = new PassState(),
      forest = new BackgroundJob(),
      applied: string[] = [];
    const releases: ((value: string) => void)[] = [];
    const runners = Object.fromEntries(PASS_ORDER.map(name => [name, () => undefined])) as Record<PassName, () => void>;
    runners.forest = () => {
      forest.cancel();
      forest.start(
        new Promise<string>(resolve => releases.push(resolve)),
        value => applied.push(value),
        () => {},
        () => {},
      );
    };
    const town = { ...revisions, cities: { main: 7 } };
    await state.run(() => keysOf(v2), runners);
    expect(await state.run(() => keysOf(v2, town), runners)).toContain('forest');
    expect(await state.run(() => keysOf({ ...v2, labels: false }, town), runners)).toEqual(['overlays']);
    expect(forest.running).toBeDefined();
    releases[0]('old-field');
    releases[1]('town-field');
    await forest.running;
    expect(applied).toEqual(['town-field']);
    expect(forest.running).toBeUndefined();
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
