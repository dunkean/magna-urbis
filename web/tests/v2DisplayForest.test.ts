import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildForestField } from '../../rust/bridge/terrainForest';
import { v2BuildingOccupation, v2DisplayForest } from '../src/v2/displayForest';
import { defaultSettings } from '../src/v2/settings';
import { resolveSettingsAppearance } from '../src/v2/appearance';
import { presetComposition } from '../src/render/composition';
import type { World } from '../src/gen/types';

vi.mock('../../rust/bridge/terrainForest', async importOriginal => ({ ...(await importOriginal<typeof import('../../rust/bridge/terrainForest')>()), buildForestField: vi.fn(async () => ({ x: 0, y: 0, width: 100, n: 2, rgba: new Uint8Array(16), key: 'display-forest' })) }));
// World.options is required: appearance now reads the retained world's biome (underdark looks).
const world = () => ({ seed: 'forest-import', mapSize: 100, roads: [], settlements: [], options: {}, terrain: { height: { w: 2, h: 2, cell: 50, data: new Float32Array([3, 6, 9, 12]) }, water: new Uint8Array(4), rivers: [], lakes: [] } }) as unknown as World;
const settings = () => ({ ...defaultSettings(), appearance: { style: 'parchment' as const, composition: presetComposition('satellite') } });
beforeEach(() => vi.mocked(buildForestField).mockClear());

describe('forests of imported retained terrain', () => {
  it('shares building occupation across consumers and town renames', async () => {
    const w = world();
    const place = { key: 'main', name: 'Before', center: { x: 50, y: 50 }, radius: 25, culture: 'european-organic' } as NonNullable<World['settlements']>[number];
    w.settlements = [place];
    const occupation = v2BuildingOccupation(w);
    const renamed = v2BuildingOccupation({ ...w, settlements: [{ ...place, name: 'After' }] });
    expect(renamed).toBe(occupation);
    const pending = occupation.read();
    expect(renamed.read()).toBe(pending);
    const prepared = await pending;
    expect(renamed.read()).toBe(prepared);
  });
  it('rebuilds a missing display forest once and shares the cached result without modifying heights', async () => {
    const w = world(),
      s = settings(),
      heights = w.terrain.height.data.slice(),
      r = resolveSettingsAppearance(s, w, 'view3d');
    const pending = v2DisplayForest(w, s, r);
    const lateSubscriber = v2DisplayForest(w, s, r);
    expect(lateSubscriber).toBe(pending);
    const [a, b] = await Promise.all([pending, lateSubscriber]);
    expect(a).toBe(b);
    expect(a).toBeDefined();
    expect(await v2DisplayForest(w, s, r)).toBe(a);
    expect(buildForestField).toHaveBeenCalledOnce();
    expect(w.terrain.height.data).toEqual(heights);
  });
  it('keeps the previous biome cached when a later request completes', async () => {
    const w = world();
    const a = settings();
    const b = { ...a, appearance: { ...a.appearance, biome: 'desert' as const } };
    const read = (s: typeof a) => v2DisplayForest(w, s, resolveSettingsAppearance(s, w, 'view3d'));
    const fieldA = await read(a);
    let finishB!: (field: NonNullable<typeof fieldA>) => void;
    vi.mocked(buildForestField).mockImplementationOnce(() => new Promise(resolve => (finishB = resolve)));
    const pendingB = read(b);
    expect(pendingB).toBeInstanceOf(Promise);
    expect(read(a)).toBe(fieldA);
    const fieldB = { ...fieldA!, key: 'other-biome' };
    finishB(fieldB);
    expect(await pendingB).toBe(fieldB);
    expect(read(a)).toBe(fieldA);
  });
  it('reuses an existing retained forest without starting a new display job', async () => {
    const w = world(),
      s = settings(),
      retained = { x: 0, y: 0, width: 100, n: 2, rgba: new Uint8Array(16), key: 'retained' };
    Object.assign(w.terrain, { v2ForestField: retained });
    expect(await v2DisplayForest(w, s, resolveSettingsAppearance(s, w, 'view3d'))).toBe(retained);
    expect(buildForestField).not.toHaveBeenCalled();
  });
  it('starts no forest work when the style has no procedural vegetation', async () => {
    const w = world(),
      s = settings();
    s.appearance.composition = presetComposition('cadastre');
    expect(await v2DisplayForest(w, s, resolveSettingsAppearance(s, w, 'view3d'))).toBeUndefined();
    expect(buildForestField).not.toHaveBeenCalled();
  });
});
