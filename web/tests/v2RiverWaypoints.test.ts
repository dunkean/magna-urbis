import { describe, expect, it, vi } from 'vitest';
import type { TerrainData } from '../../rust/bridge/terrain';
import type { VectorWater } from '../src/ui/vectorWater';
import { projectEngineTerrain, type V2TerrainLayer } from '../src/v2/terrainProjection';
import { addRiver, planRiverDeletion } from '../src/v2/networkEdits';
import { defaultSettings } from '../src/v2/settings';
import { parseProject, serializeProject } from '../src/v2/project';
import { createRiverCourse, moveRiverReach, riverReachAnchors, savedRiverWaypoints } from '../src/v2/riverWaypoints';
import type { World } from '../src/gen/types';

const reroute = vi.hoisted(() => vi.fn());
const create = vi.hoisted(() => vi.fn());
vi.mock('../../rust/bridge/waterNative', async original => ({ ...(await original<typeof import('../../rust/bridge/waterNative')>()), rerouteVectorRiver: reroute, createVectorRiver: create }));

describe('V2 river waypoints', () => {
  it('updates the bed, drainage, bridge and saved editable course together without mutating the undo snapshot', async () => {
    const n = 32,
      width = 1024,
      size = n * n;
    const heights = new Float32Array(size).fill(10);
    const reachCells = [8, 31 * n + 8];
    const channel = (mid: number) => ({ id: 0, joins: -1, reachCells, points: [272, 16, mid, 512, 272, 1008], area: [1e8, 1e8, 1e8], level: [4, 3, 2], kind: [0, 0, 0] });
    const water = {
      hydro: { n, width, height: heights, filled: heights, receiver: new Int32Array(size).fill(-1), accumulation: new Float32Array(size), sea: new Uint8Array(size) },
      lake: new Uint8Array(size),
      lakeField: { n, values: new Float32Array(size).fill(-4), distance: new Float32Array(size).fill(1e6) },
      rivers: { rivers: [channel(272)], braids: [], distributaries: [], oxbows: [] },
      editSource: { height: heights, edits: [] },
      widthScale: 1,
      runoff: { r0: 300, e0: 600, aridity: 0.5 },
    } as unknown as VectorWater;
    const base = {
      x: 0,
      y: 0,
      width,
      resolution: n,
      height: heights,
      physical: { n, height: heights },
      field: { n, data: heights, exact: true, floor: -100 },
      normalX: new Float32Array(size),
      normalY: new Float32Array(size),
      normalZ: new Float32Array(size).fill(1),
      caveMask: new Uint8Array(),
      water,
    } as unknown as TerrainData;
    const settings = defaultSettings();
    const world: World = {
      seed: 'reach',
      options: settings.options,
      mapSize: width,
      terrain: projectEngineTerrain(base),
      stats: {},
      roads: [
        {
          path: [
            { x: 64, y: 512 },
            { x: 960, y: 512 },
          ],
          kind: 'major',
          width: 6,
        },
      ],
    };
    const adjustedHeight = heights.slice();
    const changed = 16 * n + 20;
    adjustedHeight[changed] = 6;
    const waypoints = [{ x: 656, y: 512 }];
    const output = { ...water, editSource: { ...water.editSource!, edits: [{ reachCells, reachIndex: 0, waypoints }] }, hydro: { ...water.hydro, height: adjustedHeight, filled: adjustedHeight }, rivers: { ...water.rivers!, rivers: [channel(656)] } };
    reroute.mockResolvedValue(output);
    const next = await moveRiverReach(world, 0, 0, waypoints, settings);
    expect(reroute.mock.calls[0][1]).toEqual({ reachCells, reachIndex: 0, waypoints });
    expect(riverReachAnchors(next, 0)).toEqual([
      { x: 272, y: 16 },
      { x: 272, y: 1008 },
    ]);
    const edited = (next.terrain as V2TerrainLayer).v2NativeTerrain!;
    expect([edited.height[changed], edited.field!.data[changed], edited.physical!.height[changed], next.terrain.filled[changed]]).toEqual([6, 6, 6, 6]);
    expect(edited.normalX[changed - 1]).not.toBe(0);
    expect(heights[changed]).toBe(10);
    expect(base.normalX[changed - 1]).toBe(0);
    expect(next.bridges?.some(b => b.a.x < 656 && b.b.x > 656)).toBe(true);
    expect(next.bridges?.some(b => b.a.x < 272 && b.b.x > 272)).toBe(false);
    const reopened = parseProject(serializeProject(settings, next)).world!;
    expect(riverReachAnchors(reopened, 0)).toEqual(riverReachAnchors(next, 0));
    expect((reopened.terrain as V2TerrainLayer).v2NativeTerrain!.water!.hydro.height[changed]).toBe(6);
    expect(reopened.bridges).toEqual(next.bridges);
    const saved = savedRiverWaypoints(reopened, 0, 0);
    expect(saved).toEqual(waypoints);
    saved[0].x = 900;
    expect(savedRiverWaypoints(reopened, 0, 0)).toEqual(waypoints);
    const createdIntent = { sourceCell: 3 * n + 24, terminalCell: 31 * n + 24 };
    const createdLine = { ...channel(784), id: 1, reachCells: [createdIntent.sourceCell, createdIntent.terminalCell], points: [784, 112, 784, 512, 784, 1008] };
    create.mockResolvedValue({ ...water, editedNetwork: true, hydro: { ...water.hydro, height: adjustedHeight }, editSource: { ...water.editSource, creations: [createdIntent] }, rivers: { ...water.rivers, rivers: [channel(272), createdLine] } });
    const created = await createRiverCourse(world, createdIntent, settings);
    const savedCreated = parseProject(serializeProject(settings, created)).world!;
    const savedWater = (savedCreated.terrain as V2TerrainLayer).v2NativeTerrain!.water!;
    expect(savedWater.editSource?.creations).toEqual([createdIntent]);
    expect(savedWater.hydro.height[changed]).toBe(6);
    expect(savedWater.rivers?.rivers.map(r => r.reachCells)).toEqual([reachCells, createdLine.reachCells]);
    expect(water.editSource?.creations).toBeUndefined();
    expect(water.hydro.height[changed]).toBe(10);
    const join = { sourceCell: 3 * n + 24, terminalCell: 16 * n + 8, receiverSourceCell: reachCells[0] };
    const tributary = { ...createdLine, joins: 0, reachCells: [join.sourceCell, join.terminalCell], points: [784, 112, 512, 272, 272, 512] };
    create.mockResolvedValueOnce({ ...water, editedNetwork: true, editSource: { ...water.editSource, creations: [join] }, rivers: { ...water.rivers, rivers: [channel(272), tributary] } });
    const joined = await createRiverCourse(world, join, settings);
    const retained = parseProject(serializeProject(settings, joined)).world!;
    expect((retained.terrain as V2TerrainLayer).v2NativeTerrain!.water!.editSource?.creations).toEqual([join]);
    expect(retained.terrain.rivers[1]).toMatchObject({ host: 0, mouth: 'river' });
    expect(planRiverDeletion(retained, 0).rivers).toEqual([0, 1]);
    expect(planRiverDeletion(retained, 1).rivers).toEqual([1]);
    expect(world.terrain.rivers).toHaveLength(1);
    create.mockRejectedValueOnce(new Error('The new course would enter an existing channel'));
    await expect(createRiverCourse(world, createdIntent, settings)).rejects.toThrow('existing channel');
    // Manual water is authoritative: a physical replay must never silently discard it.
    const handDrawn = addRiver(
      world,
      [
        { x: 700, y: 80 },
        { x: 700, y: 900 },
      ],
      4,
    );
    expect((handDrawn.terrain as V2TerrainLayer).v2NativeTerrain!.water!.editSource).toBeUndefined();
    expect(riverReachAnchors(handDrawn, 0)).toEqual([]);
    expect(water.editSource).toBeDefined();
    const legacy = { ...world, terrain: { ...world.terrain, v2NativeTerrain: { ...base, water: { ...water, editSource: undefined } } } as V2TerrainLayer };
    const calls = create.mock.calls.length;
    await expect(createRiverCourse(legacy, createdIntent, settings)).rejects.toThrow('no editable river source');
    expect(create).toHaveBeenCalledTimes(calls);
    expect(riverReachAnchors({ ...world, terrain: { ...world.terrain, v2NativeTerrain: { ...base, water: { ...water, editSource: undefined } } } as V2TerrainLayer }, 0)).toEqual([]);
  });
});
