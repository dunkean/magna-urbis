import { describe, expect, it, vi } from 'vitest';
import type { TerrainData } from '../../rust/bridge/terrain';
import type { VectorWater } from '../src/ui/vectorWater';
import { projectEngineTerrain, type V2TerrainLayer } from '../src/v2/terrainProjection';
import { addRiver, deleteRiver, planRiverDeletion } from '../src/v2/networkEdits';
import { DRAWN_RIVER_ID_BASE, drawnRiverOf, manualEditsOf } from '../src/v2/riverManualEdits';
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
      rivers: { rivers: [channel(272)], braids: [], distributaries: [], oxbows: [], lengthKm: 0.992 },
      riverCells: n,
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
    // Both kinds of edits survive reopening and a native replay of the retained source.
    const deletedCourse = { ...channel(912), id: 2, reachCells: [28, 31 * n + 28], points: [912, 16, 912, 512, 912, 1008] };
    const twoCourses = { ...output, rivers: { ...output.rivers, lengthKm: 2, rivers: [...output.rivers.rivers, deletedCourse] } };
    const editable = { ...next, terrain: projectEngineTerrain({ ...edited, water: twoCourses }) };
    const controls = [
      { x: 700, y: 80 },
      { x: 700, y: 900 },
    ];
    const handDrawn = addRiver(editable, controls, 4);
    const drawnIndex = (map: World) => map.terrain.rivers.findIndex(river => river.id === DRAWN_RIVER_ID_BASE);
    const drawnPath = handDrawn.terrain.rivers[drawnIndex(handDrawn)].path;
    expect(drawnRiverOf(handDrawn, drawnIndex(handDrawn))).toMatchObject({ controls, width: 4 });
    expect(riverReachAnchors(handDrawn, 0)).toEqual(riverReachAnchors(next, 0));
    const deleted = deleteRiver(
      handDrawn,
      handDrawn.terrain.rivers.findIndex(river => river.id === deletedCourse.id),
    ).world;
    const reopenedManual = parseProject(serializeProject(settings, deleted)).world!;
    const reopenedWater = (reopenedManual.terrain as V2TerrainLayer).v2NativeTerrain!.water!;
    expect(reopenedWater.editSource?.edits).toEqual(output.editSource.edits);
    expect(manualEditsOf(reopenedWater).deletedSources).toEqual([deletedCourse.reachCells[0]]);
    expect(reopenedManual.terrain.rivers.map(river => river.id)).toEqual([0, DRAWN_RIVER_ID_BASE]);
    expect(drawnRiverOf(reopenedManual, drawnIndex(reopenedManual))).toMatchObject({ controls, width: 4 });
    expect(riverReachAnchors(reopenedManual, 0)).toEqual(riverReachAnchors(next, 0));
    expect(savedRiverWaypoints(reopenedManual, 0, 0)).toEqual(waypoints);

    const laterWaypoints = [{ x: 620, y: 512 }];
    // The engine replays the deleted course from its physical source and may give it a different stream id.
    reroute.mockResolvedValueOnce({ ...twoCourses, editSource: { ...output.editSource, edits: [{ reachCells, reachIndex: 0, waypoints: laterWaypoints }] }, rivers: { ...twoCourses.rivers, rivers: [channel(620), { ...deletedCourse, id: 7 }] } });
    const replayed = await moveRiverReach(reopenedManual, 0, 0, laterWaypoints, settings);
    expect(replayed.terrain.rivers.map(river => river.id)).toEqual([0, DRAWN_RIVER_ID_BASE]);
    expect(replayed.terrain.rivers[drawnIndex(replayed)].path).toEqual(drawnPath);
    expect(drawnRiverOf(replayed, drawnIndex(replayed))).toMatchObject({ controls, width: 4 });
    expect(riverReachAnchors(replayed, 0)).toEqual(riverReachAnchors(next, 0));
    expect(savedRiverWaypoints(replayed, 0, 0)).toEqual(laterWaypoints);
    expect(manualEditsOf((replayed.terrain as V2TerrainLayer).v2NativeTerrain!.water!).deletedSources).toEqual([deletedCourse.reachCells[0]]);
    expect(editable.terrain.rivers.map(river => river.id)).toEqual([0, deletedCourse.id]);
    expect(manualEditsOf(twoCourses)).toEqual({ deletedSources: [], drawn: [] });
    const legacy = { ...world, terrain: { ...world.terrain, v2NativeTerrain: { ...base, water: { ...water, editSource: undefined } } } as V2TerrainLayer };
    const calls = create.mock.calls.length;
    await expect(createRiverCourse(legacy, createdIntent, settings)).rejects.toThrow('no editable river source');
    expect(create).toHaveBeenCalledTimes(calls);
    expect(riverReachAnchors({ ...world, terrain: { ...world.terrain, v2NativeTerrain: { ...base, water: { ...water, editSource: undefined } } } as V2TerrainLayer }, 0)).toEqual([]);
  });
});
