import { describe, expect, it, vi } from 'vitest';
import type { World } from '../../src/gen/types';
import type { V2Settings } from '../../src/v2/contracts';
const route = vi.hoisted(() => vi.fn());
vi.mock('../../src/v2/townRoads', () => ({ withRoadRouter: (_: unknown, run: (route: unknown) => unknown) => run(route), endAtFirstRoad: (_: unknown, _at: unknown, p: unknown) => p }));
import { wayToRoad } from '../../src/v2/page/buildingRoad';

describe('standalone access', () => {
  const from = { x: 0, y: 20 },
    settings = {} as V2Settings;
  const path = (x: number) => [
    { x, y: 0 },
    { x, y: 30 },
  ];
  const world = { roads: [{ path: path(12) }, { path: path(30) }] } as World;
  it('tries another approach when the nearest road cannot be reached', async () => {
    route.mockRejectedValueOnce(Error('No road route could be found between these points.')).mockResolvedValueOnce({ path: [from, { x: 30, y: 20 }] });
    expect(await wayToRoad(settings, world, from, 'track')).toEqual([from, { x: 30, y: 20 }]);
    expect(route).toHaveBeenCalledTimes(2);
  });
  it('accepts a street when no regional road exists and reports infrastructure errors', async () => {
    expect(await wayToRoad(settings, {} as World, from, 'local', [path(2)])).toEqual([from, { x: 2, y: 20 }]);
    route.mockRejectedValueOnce(Error('Worker failed'));
    await expect(wayToRoad(settings, world, from, 'local')).rejects.toThrow('Worker failed');
  });
});
