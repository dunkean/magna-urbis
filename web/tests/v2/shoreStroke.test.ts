import { describe, expect, it } from 'vitest';
import type { World } from '../../src/gen/types';
import type { V2Settings } from '../../src/v2/contracts';
import { applyTerrainModification, validateTerrainModification } from '../../../rust/bridge/terrainModification';
import { keepNames } from '../../src/v2/sculpt/keepNames';
import { courseToShore } from '../../src/v2/riverManualEdits';
import { paintShore } from '../../src/v2/sculpt/shoreStroke';

const N = 128,
  CELL = 10;
const grid = (data: Float32Array) => ({ w: N, h: N, cell: CELL, data });
/** Rolling land at 20 m, with a sea west of 200 m. */
function world(rivers: { path: { x: number; y: number }[] }[] = []): World {
  const height = Float32Array.from({ length: N * N }, (_, i) => (i % N < 20 ? -8 : 20 + Math.sin(i % 17)));
  return {
    seed: 'shore',
    mapSize: N * CELL,
    options: { culture: 'european-organic' },
    settlements: [],
    terrain: { height: grid(height), slope: grid(new Float32Array(N * N)), water: Uint8Array.from(height, h => Number(h < 0)), seaLevel: 0, rivers, lakes: [], v2NativeTerrain: { physical: { n: N, height }, height } },
  } as unknown as World;
}
const settings = (modification?: unknown) => ({ terrain: { modification }, options: {} }) as unknown as V2Settings;
const at = (x: number, y: number) => Math.floor(y / CELL) * N + Math.floor(x / CELL);
const line = [
  { x: 600, y: 600 },
  { x: 700, y: 600 },
];
const reliefAfter = (w: World, kind: 'sea' | 'land' | 'lake', path = line, before?: ReturnType<typeof paintShore>) => {
  const modification = paintShore(w, settings(before), path, 100, kind)!;
  validateTerrainModification(modification);
  return { modification, height: applyTerrainModification(w.terrain.height.data, N, modification) };
};

describe('sea, land and lake brush', () => {
  it('stops a drawn river at the new shore, and leaves one that only crosses a lake whole', () => {
    const river = [0, 100, 200].map(x => ({ x, y: 0 }));
    const drowned = courseToShore(river, p => p.x >= 150);
    expect(drowned[0]).toEqual(river[0]);
    expect(drowned.at(-1)).toEqual({ x: 150, y: 0 });
    expect(courseToShore(river, p => p.x > 40 && p.x < 80)).toEqual(river);
    expect(courseToShore(river, () => true)).toEqual([]);
  });
  it('sinks the sea below its level and leaves the ground away from the stroke alone', () => {
    const w = world(),
      { height } = reliefAfter(w, 'sea');
    expect(height[at(650, 600)]).toBeLessThan(0);
    expect(height[at(650, 1000)]).toBe(w.terrain.height.data[at(650, 1000)]);
  });
  it('raises land out of the sea', () => {
    expect(
      reliefAfter(world(), 'land', [
        { x: 60, y: 600 },
        { x: 100, y: 600 },
      ]).height[at(80, 600)],
    ).toBeGreaterThan(1);
  });
  it('digs a lake below its lowest bank, and forgets it once dry land covers it', () => {
    const w = world(),
      { height, modification } = reliefAfter(w, 'lake');
    let rim = Infinity;
    for (let x = 400; x < 900; x += CELL) for (const y of [440, 760]) rim = Math.min(rim, height[at(x, y)]);
    expect(height[at(650, 600)]).toBeLessThan(rim - 1);
    expect(modification.lakes!.length).toBeGreaterThan(0);
    // Dry land over it changes nothing above its own level, but one drawn on the sea does.
    const covered = paintShore(w, settings({ ...modification, delta: modification.delta.map(v => v * 20) }), line, 160, 'land')!;
    expect(covered.lakes).toBeUndefined();
  });
  it('gives a river found again near its old course its old name', () => {
    const course = (shift: number) => ({ path: Array.from({ length: 30 }, (_, k) => ({ x: 400 + 20 * k, y: 300 + shift })) });
    const before = world([course(0)]),
      after = world([course(9), course(400)]);
    before.names = { entries: [], bank: {} } as unknown as World['names'];
    keepNames(before, after, settings());
    const key = (w: World, i: number) => (w.terrain.rivers[i] as { nameKey?: string }).nameKey;
    expect(key(after, 0)).toBe(key(before, 0));
    expect(key(after, 1)).toBeUndefined();
  });
});
