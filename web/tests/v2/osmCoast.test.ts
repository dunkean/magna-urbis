import { expect, it } from 'vitest';
import { osmSeaAreas } from '../../src/v2/osm/osmCrop';
import { importOsm } from '../../src/v2/osm/osmImport';
import { osmStreetLayout } from '../../src/v2/osm/osmStreetLayout';
import { osmProjection, type OsmElement } from '../../src/v2/osm/osmSources';
import { intersectionS, mpArea } from '../../src/gen/geo/bool';
import type { Layout } from '../../../rust/bridge/urban';
import type { RustTownSnapshot } from '../../src/v2/rustUrban';

type P = { x: number; y: number };
const area = (ring: readonly P[]) => Math.abs(ring.reduce((s, p, i) => s + ring[(i || ring.length) - 1].x * p.y - p.x * ring[(i || ring.length) - 1].y, 0) / 2);

it('joins coastline ways crossing the square and closes them along the edge on the sea side', () => {
  // Land on the left of the ways: north of a coast running east at y = 50, split into two ways.
  const sea = osmSeaAreas(
    [
      [
        { x: -50, y: 50 },
        { x: 40, y: 50 },
      ],
      [
        { x: 40, y: 50 },
        { x: 150, y: 50 },
      ],
    ],
    100,
  );
  expect(sea).toHaveLength(1);
  expect(area(sea[0].outer)).toBeCloseTo(5000, 6);
  expect(Math.min(...sea[0].outer.map(p => p.y))).toBeCloseTo(50, 6);
  // The same coast drawn westwards puts the sea in the north.
  const north = osmSeaAreas(
    [
      [
        { x: 150, y: 50 },
        { x: -50, y: 50 },
      ],
    ],
    100,
  );
  expect(Math.max(...north[0].outer.map(p => p.y))).toBeCloseTo(50, 6);
  // A closed island ring inside the square: sea all around, the island as a hole.
  const island = osmSeaAreas(
    [
      [
        { x: 40, y: 40 },
        { x: 40, y: 60 },
        { x: 60, y: 60 },
        { x: 60, y: 40 },
        { x: 40, y: 40 },
      ],
    ],
    100,
  );
  expect(island).toHaveLength(1);
  expect(area(island[0].outer)).toBeCloseTo(10000, 6);
  expect(island[0].holes).toHaveLength(1);
  expect(area(island[0].holes[0])).toBeCloseTo(400, 6);
  expect(osmSeaAreas([], 100)).toEqual([]);
});

const SIZE = 1000,
  GRID = 32,
  square = { lat: 43.3, lon: 5.37, size: SIZE };
const { toLatLon } = osmProjection(square);
const way = (id: number, tags: Record<string, string>, points: P[]): OsmElement => ({ type: 'way', id, tags, geometry: points.map(p => toLatLon(p.x, p.y)) });
const convert = (elements: OsmElement[], importBuildings: boolean) =>
  importOsm({
    osm: { elements, osm3s: { timestamp_osm_base: '2026-12-11T00:00:00Z' } },
    // A DEM hovering around sea level: its zero line alone would draw a fragmented shore.
    elevations: Float32Array.from({ length: GRID * GRID }, (_, i) => ((i * 7919) % 5) - 2),
    options: { ...square, grid: GRID, zoom: 14, name: 'Test', culture: 'european-organic', importBuildings },
  });

it('builds the sea mask of an import from its coastline and keeps the imported waterways only', () => {
  const { world, settings } = convert(
    [
      way(1, { natural: 'coastline' }, [
        { x: -100, y: 500 },
        { x: 1100, y: 500 },
      ]),
      way(2, { waterway: 'stream', name: 'Brook' }, [
        { x: 300, y: 100 },
        { x: 300, y: 490 },
      ]),
    ],
    true,
  );
  const terrain = world.terrain;
  expect(terrain.seaFraction).toBeCloseTo(0.5, 2);
  expect(terrain.seaSide).toBe('S');
  expect(terrain.coastline).toHaveLength(1);
  for (let y = 0; y < GRID; y++)
    for (let x = 0; x < GRID; x++) {
      const i = y * GRID + x,
        south = y >= GRID / 2;
      expect(terrain.water[i] === 1).toBe(south);
      expect(terrain.height.data[i] < 0).toBe(south);
    }
  const native = (terrain as typeof terrain & { v2NativeTerrain: { water: { hydro: { sea: Uint8Array } } } }).v2NativeTerrain;
  expect(Array.from(native.water.hydro.sea)).toEqual(Array.from(terrain.water, v => (v === 1 ? 1 : 0)));
  expect(terrain.rivers).toHaveLength(1);
  expect(settings.terrain?.heightmap?.prepareRivers).toBe(false);
});

it('keeps an imported building that breaks a placement rule and generates lots only around it', () => {
  // The building straddles a street: Magna Urbis never places one there.
  const building: P[] = [
    { x: 480, y: 480 },
    { x: 520, y: 480 },
    { x: 520, y: 520 },
    { x: 480, y: 520 },
    { x: 480, y: 480 },
  ];
  const { world } = convert(
    [
      way(3, { highway: 'residential' }, [
        { x: 100, y: 500 },
        { x: 900, y: 500 },
      ]),
      way(4, { building: 'house' }, building),
    ],
    false,
  );
  expect(world.urban!.buildings).toHaveLength(1);
  expect(area(world.urban!.buildings[0].poly)).toBeCloseTo(1600, 0);
  const town = (world.debug!.v2RustCities as Record<string, RustTownSnapshot>).main;
  expect(town.scene!.buildings).toHaveLength(1);
  expect(Object.keys(world.stats).some(name => /^v2\.valid:city-.*:main$/.test(name))).toBe(true);
  const layout = osmStreetLayout(world, town.layouts[0] as Layout);
  expect(layout.blocks.length).toBeGreaterThan(0);
  const footprint = world.urban!.buildings[0].poly;
  expect(mpArea(layout.blocks.flatMap(block => intersectionS(block.shape, { outer: footprint, holes: [] })))).toBeLessThan(1);
});
