import { expect, it, vi } from 'vitest';
import { city3dBuildings } from '../src/render/city3d/display';
import { BlockGrouping, worldPaint, worldSeat } from '../src/render/world/buildingsBlocks';
import { BuildingBlockCache } from '../src/render/world/buildingsCache';
import { BuildingColorSlots } from '../src/render/world/buildingsSlots';
import type { HouseMeshers } from '../src/render/world/houseMeshers';
import { lookOf, meshHouses, type HouseLook, type HouseReply, type HouseTask } from '../src/render/world/houseTasks';
import { batch, mockGl, relief, sources } from './helpers/worldBuildings';

/** Workers that answer when told to, the last asked first. */
function workers(room = 3) {
  const asked: { task: HouseTask; answer: (reply: HouseReply) => void }[] = [];
  let look: HouseLook;
  return {
    asked,
    failed: false,
    get room() {
      return asked.length < room;
    },
    wear: (paint: never, seat: never) => void (look = structuredClone(lookOf(paint, seat, []))),
    send: (task: HouseTask, answer: (reply: HouseReply) => void) => !!asked.push({ task: structuredClone(task), answer }),
    answer(error?: string) {
      for (const { task, answer } of asked.splice(0).reverse()) answer(error ? { id: 0, error } : { id: 0, mesh: structuredClone(meshHouses(task, look)) });
    },
  };
}
function town(pool?: ReturnType<typeof workers>) {
  const heights = relief(900),
    scene = city3dBuildings(batch(sources(40, 9)), { heightAt: () => 0 })!,
    group = new BlockGrouping(scene, heights, heights.exaggeration);
  group.step(Infinity);
  const gl = mockGl(),
    slots = new BuildingColorSlots(),
    cache = new BuildingBlockCache(gl, () => undefined, undefined, undefined, undefined, pool as unknown as HouseMeshers),
    paint = worldPaint(scene, { style: 'cartographic', diagnostic: 'none', roof: 'crafted' }, group.altitudes, undefined, slots),
    seat = worldSeat(heights, heights.exaggeration),
    bytes: number[][] = [];
  vi.mocked(gl.bufferSubData).mockImplementation(((_: number, at: number, data: Float32Array, from = 0, length = data.length) => void bytes.push([at, ...data.subarray(from, from + length)])) as never);
  cache.setBlocks(group.blocks);
  const slot = cache.slots[0],
    work = (tick = 1) => cache.work(Infinity, tick, paint, seat, () => {});
  Object.assign(slot, { seen: 1, need: 2, depth: 10 });
  return { cache, slot, slots, work, bytes };
}

it('puts the houses of the workers in the order and the cells of the page', () => {
  const pool = workers(),
    here = town(),
    away = town(pool);
  expect(here.work()).toBe(false);
  let turns = 0;
  while (away.work()) {
    expect(away.cache.awaited()).toBe(true);
    // The slots given were not enough, once: the same houses leave again.
    pool.answer(turns === 2 ? 'slots' : undefined);
    if (++turns > 200) throw new Error('never ends');
  }
  expect(turns).toBeGreaterThan(2);
  const [a, b] = [here.slot.levels[1]!, away.slot.levels[1]!];
  expect(b.panels!.cellFirst).toEqual(a.panels!.cellFirst);
  for (const key of ['vertices', 'cellFirst', 'bytes', 'low', 'high', 'drawings', 'indexBytes'] as const) expect(b[key]).toEqual(a[key]);
  expect(b.shadow!.cellFirst).toEqual(a.shadow!.cellFirst);
  const last = ({ bytes }: typeof here) => bytes[bytes.length - 1];
  expect(last(away).length).toBe(last(here).length);
  const used = ({ slots }: typeof here) => slots.list.filter(Boolean).length;
  expect(used(away)).toBe(used(here));
});

it('makes on the page the block a worker could not, and gives up the one nobody looks at', () => {
  const pool = workers(),
    { slot, work, slots, cache } = town(pool),
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(work()).toBe(true);
  slot.need = 0;
  work(2);
  pool.answer();
  expect(cache.awaited()).toBe(false);
  expect(slot.levels[1]).toBeUndefined();
  Object.assign(slot, { seen: 3, need: 2 });
  expect(work(3)).toBe(true);
  pool.answer('broken');
  expect(work(3)).toBe(false);
  expect(slot.levels[1]).toBeDefined();
  expect(warn).toHaveBeenCalled();
  cache.clear();
  expect(slots.list.filter(Boolean)).toHaveLength(0);
});
