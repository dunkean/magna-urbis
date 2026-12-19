import { describe, expect, it, vi } from 'vitest';
import type { World } from '../../src/gen/types';
import type { VectorWater } from '../../src/ui/vectorWater';
import { pickTolerance, roadAt } from '../../src/v2/networkEdits';
import { insertRiverWaypoint, previewRiverReach } from '../../src/v2/riverWaypoints';
import { defaultSettings } from '../../src/v2/settings';

const reroute = vi.hoisted(() => vi.fn());
vi.mock('../../../rust/bridge/waterNative', async original => ({ ...(await original<typeof import('../../../rust/bridge/waterNative')>()), rerouteVectorRiver: reroute }));

const p = (x: number, y: number) => ({ x, y });

describe('path editing helpers', () => {
  it('picks a line within a constant screen radius, so the world tolerance widens when zoomed out', () => {
    const world = { roads: [{ kind: 'minor', width: 4, path: [p(0, 0), p(1000, 0)] }] } as unknown as World;
    const at = p(500, 60);
    expect(roadAt(world, at, pickTolerance('mouse', 1))).toBeUndefined();
    expect(roadAt(world, at, pickTolerance('mouse', 0.2))?.index).toBe(0);
    expect(pickTolerance('touch', 1)).toBe(2 * pickTolerance('mouse', 1));
  });

  it('inserts a river waypoint where it falls along the reach, not at the mouth end', () => {
    const from = p(0, 0),
      to = p(1000, 0),
      points = [p(200, 10), p(800, 10)];
    expect(insertRiverWaypoint(from, to, points, p(500, 40))).toEqual({ points: [p(200, 10), p(500, 40), p(800, 10)], index: 1 });
    expect(insertRiverWaypoint(from, to, points, p(50, -5)).index).toBe(0);
    expect(insertRiverWaypoint(from, to, [], p(400, 30))).toEqual({ points: [p(400, 30)], index: 0 });
    expect(points).toHaveLength(2);
  });

  it('previews the native downhill course of the edited reach without committing it', async () => {
    const reachCells = [3, 40];
    const water = { hydro: { n: 8, width: 800 }, editSource: { edits: [] }, rivers: { rivers: [{ reachCells, points: [0, 0, 400, 400, 800, 800] }] } } as unknown as VectorWater;
    const world = { terrain: { rivers: [{ reachCells, path: [p(0, 0), p(800, 800)] }], v2NativeTerrain: { water } } } as unknown as World;
    reroute.mockResolvedValueOnce({
      ...water,
      rivers: {
        rivers: [
          { reachCells: [9, 9], points: [0, 0, 1, 1] },
          { reachCells, points: [0, 0, 300, 500, 800, 800] },
        ],
      },
    });
    const path = await previewRiverReach(world, 0, 0, [p(300, 500)], defaultSettings());
    expect(path).toEqual([p(0, 0), p(300, 500), p(800, 800)]);
    expect(reroute.mock.calls[0].slice(0, 2)).toEqual([water, { reachCells, reachIndex: 0, waypoints: [p(300, 500)] }]);
    expect(world.terrain.rivers[0].path).toEqual([p(0, 0), p(800, 800)]);
  });
});
