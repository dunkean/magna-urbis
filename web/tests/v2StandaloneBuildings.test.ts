import { describe, expect, it } from 'vitest';
import type { World } from '../src/gen/types';
import {
  checkStandalonePlacement,
  nextStandaloneId,
  placedRings,
  previewRings,
  putStandaloneBuilding,
  removeStandaloneBuilding,
  standaloneBuildingsOf,
  standaloneIdOf,
  standaloneOutOfSync,
  standaloneShape,
  standaloneFarmstead,
  standaloneVolume,
  validateStandaloneBuilding,
  withStandaloneBuildings,
  STANDALONE_TAG,
  type StandaloneBuilding,
} from '../src/v2/standaloneBuildings';
import { isolatedPlacesOf } from '../src/v2/isolatedPlaces';

const square = (x: number, y: number, half: number) => [
  { x: x - half, y: y - half },
  { x: x + half, y: y - half },
  { x: x + half, y: y + half },
  { x: x - half, y: y + half },
];

function world(): World {
  return {
    seed: 's',
    mapSize: 2000,
    options: {} as World['options'],
    terrain: { height: { w: 20, h: 20, cell: 100, data: new Float32Array(400) }, water: new Uint8Array(400) } as unknown as World['terrain'],
    roads: [
      {
        path: [
          { x: 0, y: 1500 },
          { x: 2000, y: 1500 },
        ],
        kind: 'major',
        width: 8,
      },
    ],
    urban: { footprint: [square(300, 300, 100)], buildings: [{ poly: square(300, 300, 5), kind: 'house' }], parcels: [] } as unknown as World['urban'],
    landuse: {
      areas: [],
      reserve: [],
      farmsteads: [
        {
          pos: { x: 1000, y: 1000 },
          angle: 0,
          buildings: [square(1000, 1000, 6)],
          yard: square(1000, 1000, 10),
          drive: [
            { x: 1000, y: 1010 },
            { x: 1000, y: 1500 },
          ],
          culture: 'french',
        },
      ],
    },
    stats: {},
  } as unknown as World;
}

const castle = (over: Partial<StandaloneBuilding> = {}): StandaloneBuilding => ({
  id: 'standalone-1',
  culture: 'french',
  role: 'military.castle',
  ruin: true,
  seed: 'abc',
  lot: [40, 50],
  center: { x: 700, y: 700 },
  angle: 0,
  rings: [square(0, 0, 10)],
  entrance: { x: 0, y: 10 },
  storeys: 3,
  ...over,
});

describe('standalone buildings', () => {
  it('records a generated shape relative to the lot origin', () => {
    const shape = standaloneShape({ footprint: [{ outer: square(4096, 4100, 5) }], entrance: { x: 4096, y: 4105 } }, { x: 4096, y: 4096 });
    expect(shape?.rings[0][0]).toEqual({ x: -5, y: -1 });
    expect(shape?.entrance).toEqual({ x: 0, y: 9 });
  });

  it('saves city pieces locally and turns their roofs, courts and machinery with the farmstead', () => {
    const settings = {};
    const volume = standaloneVolume({
      pack: 'AS-CHI',
      function: 'workshop',
      floors: 2,
      height: 8,
      parts: [
        {
          label: 'mill-house',
          shape: { outer: square(0, 0, 5), holes: [square(1, 0, 1)] },
          massing: {
            floors: 2,
            roof: 'hip',
            eave_m: 6,
            rise_m: 2,
            wall: 'brick',
            cover: 'tile',
            ridges: [[0, 0, 3, 0]],
            volumes: [
              {
                ring: [
                  [-5, -5],
                  [5, -5],
                  [5, 5],
                  [-5, 5],
                ],
                roof: 'hip',
                eave_m: 6,
                rise_m: 2,
                ridges: [[0, 0, 3, 0]],
                pans: [[0, 0, 8, 3, 0, 8, 5, 5, 6]],
                features: [{ kind: 'wheel', x: 2, y: 1, angle: 0, w: 2, d: 1, h: 2 }],
              },
            ],
          },
        },
      ],
    });
    putStandaloneBuilding(settings, castle({ ...volume, role: 'craft.mill', culture: 'chinese', ruin: false }));
    const [saved] = standaloneBuildingsOf(JSON.parse(JSON.stringify(settings)));
    expect(saved.pieces).toEqual(volume.pieces);
    const moved = { ...saved, center: { x: 100, y: 200 }, angle: 90 };
    const part = standaloneFarmstead(moved).parts![0];
    expect(part.holes?.[0][0]).toEqual({ x: 101, y: 200 });
    expect(part.massing).toMatchObject([
      {
        ridges: [[100, 200, 100, 203]],
        volumes: [
          {
            ring: [
              [105, 195],
              [105, 205],
              [95, 205],
              [95, 195],
            ],
            pans: [[100, 200, 8, 100, 203, 8, 95, 205, 6]],
            features: [{ x: 99, y: 202, angle: Math.PI / 2 }],
          },
        ],
      },
    ]);
    expect(standaloneFarmstead({ ...moved, ruin: true }).parts![0].massing).toBeUndefined();
    expect(saved.pieces).toEqual(volume.pieces);
    saved.pieces![0].massing.volumes![0].ring[0][0] = 9999;
    expect(() => validateStandaloneBuilding(saved)).toThrow();
  });

  it('places, rotates and shows the entrance arrow', () => {
    const b = castle({ angle: 90 });
    const ring = placedRings(b)[0];
    // (10, -10) turned by 90° lands on (10, 10) around the centre.
    expect(ring[1].x).toBeCloseTo(710);
    expect(ring[1].y).toBeCloseTo(710);
    const rings = previewRings(b);
    expect(rings).toHaveLength(2);
    // The arrow tip stands outside the footprint, beyond the entrance (turned to -x).
    expect(Math.min(...rings[1].map(p => p.x))).toBeLessThan(690);
  });

  it('allows crossing only the moved building’s own rerouted access', () => {
    const w = world();
    const candidate = castle({ center: { x: 700, y: 1505 } });
    w.roads![0].editorSource = 'draw:' + candidate.id;
    expect(checkStandalonePlacement(w, [], candidate, candidate.id).ok).toBe(true);
    expect(checkStandalonePlacement(w, [], candidate, 'neighbour').conflicts).toContain('road');
    expect(checkStandalonePlacement(w, [], candidate).conflicts).toContain('road');
  });

  it('refuses collisions with town buildings, farms, roads, other placements and the map edge', () => {
    const w = world();
    expect(checkStandalonePlacement(w, [], castle()).ok).toBe(true);
    expect(checkStandalonePlacement(w, [], castle({ center: { x: 300, y: 300 } })).conflicts).toEqual(expect.arrayContaining(['town', 'building']));
    expect(checkStandalonePlacement(w, [], castle({ center: { x: 1005, y: 1000 } })).conflicts).toContain('farm');
    expect(checkStandalonePlacement(w, [], castle({ center: { x: 700, y: 1505 } })).conflicts).toContain('road');
    expect(checkStandalonePlacement(w, [], castle({ center: { x: 5, y: 700 } })).conflicts).toContain('outside');
    const other = castle({ id: 'standalone-2', center: { x: 705, y: 700 } });
    expect(checkStandalonePlacement(w, [other], castle()).conflicts).toEqual(['standalone']);
    // Moving a building over its own old footprint is allowed.
    expect(checkStandalonePlacement(w, [castle()], castle({ center: { x: 702, y: 700 } }), 'standalone-1').ok).toBe(true);
    const noLand = { ...w, landuse: undefined };
    expect(checkStandalonePlacement(noLand, [], castle()).conflicts).toContain('no-land-use');
  });

  it('projects the recipe onto the farm layer idempotently and keeps generated farms', () => {
    const settings = {} as Record<string, unknown>;
    putStandaloneBuilding(settings, castle());
    const w = world(),
      list = standaloneBuildingsOf(settings),
      shown = withStandaloneBuildings(w, list);
    expect(shown).not.toBe(w);
    expect(shown.landuse!.farmsteads[0]).toBe(w.landuse!.farmsteads[0]);
    const farm = shown.landuse!.farmsteads[1];
    expect(farm.tags).toContain(STANDALONE_TAG);
    expect(farm.tags).toContain('ruin');
    expect(standaloneIdOf(farm)).toBe('standalone-1');
    expect(withStandaloneBuildings(shown, list)).toBe(shown);
    expect(standaloneOutOfSync(shown, list)).toBe(false);
    // The isolated-place list ignores the placed building.
    expect(isolatedPlacesOf(shown).map(p => p.farms)).toEqual([1]);
    // A move replaces the projection; deleting removes it.
    putStandaloneBuilding(settings, castle({ center: { x: 800, y: 700 }, ruin: false }));
    const moved = withStandaloneBuildings(shown, standaloneBuildingsOf(settings));
    expect(moved.landuse!.farmsteads).toHaveLength(2);
    expect(moved.landuse!.farmsteads[1].pos).toEqual({ x: 800, y: 700 });
    expect(moved.landuse!.farmsteads[1].tags).not.toContain('ruin');
    expect(removeStandaloneBuilding(settings, 'standalone-1')?.id).toBe('standalone-1');
    expect(settings.standaloneBuildings).toBeUndefined();
    expect(withStandaloneBuildings(moved, []).landuse!.farmsteads).toEqual([w.landuse!.farmsteads[0]]);
  });

  it('survives a save and reopen of the recipe, and keeps malformed entries', () => {
    const settings = {} as Record<string, unknown>;
    putStandaloneBuilding(settings, castle());
    expect(nextStandaloneId(settings)).toBe('standalone-2');
    (settings.standaloneBuildings as unknown[]).push({ id: 'broken' });
    const reopened = JSON.parse(JSON.stringify(settings)) as Record<string, unknown>;
    expect(standaloneBuildingsOf(reopened)).toEqual([castle()]);
    expect((reopened.standaloneBuildings as unknown[]).length).toBe(2);
    const fresh = world();
    expect(standaloneOutOfSync(fresh, standaloneBuildingsOf(reopened))).toBe(true);
    expect(withStandaloneBuildings(fresh, standaloneBuildingsOf(reopened)).landuse!.farmsteads).toHaveLength(2);
  });

  it('rejects malformed buildings', () => {
    expect(() => validateStandaloneBuilding({ ...castle(), id: 'x' })).toThrow();
    expect(() => validateStandaloneBuilding({ ...castle(), rings: [[{ x: 0, y: 0 }]] })).toThrow();
    expect(() => validateStandaloneBuilding({ ...castle(), angle: Number.NaN })).toThrow();
    expect(() => putStandaloneBuilding({}, { ...castle(), roof: 'spire' as never })).toThrow();
  });
});
