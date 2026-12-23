import { expect, it } from 'vitest';
import { buildingRoof, massingFootprint, pieceTop, planRoof, readMassing, type MassingPiece } from '../../src/render/cityMassing';
import { differenceS, mpArea } from '../../src/gen/geo/bool';
import { churchVolumes, partVolumes } from '../../src/v2/osm/osmMonument';
import { parseOsmFile } from '../../src/v2/osm/osmFile';
import { importOsm } from '../../src/v2/osm/osmImport';
import { buildingPartQuery, osmProjection, overpassImportQuery, type OsmElement } from '../../src/v2/osm/osmSources';
import type { RustTownSnapshot } from '../../src/v2/rustUrban';

type P = { x: number; y: number };
const ring = (points: [number, number][]): P[] => points.map(([x, y]) => ({ x, y }));
const box = (x0: number, y0: number, x1: number, y1: number): P[] =>
  ring([
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ]);
const turn = (points: P[], degrees: number): P[] => {
  const c = Math.cos((degrees * Math.PI) / 180),
    s = Math.sin((degrees * Math.PI) / 180);
  return points.map(({ x, y }) => ({ x: 500 + x * c - y * s, y: 500 + x * s + y * c }));
};
const cover = (roof: string) => (roof === 'flat' ? 'stone' : 'tile');
/** Latin cross, 60 × 14 m with 34 m across the transept, a polygonal apse in the east. */
const CROSS = ring([
  [0, -7],
  [36, -7],
  [36, -17],
  [46, -17],
  [46, -7],
  [55, -7],
  [60, -3],
  [60, 3],
  [55, 7],
  [46, 7],
  [46, 17],
  [36, 17],
  [36, 7],
  [0, 7],
]);

const SIZE = 1000,
  GRID = 32,
  square = { lat: 43.3, lon: 5.37, size: SIZE };
const { toLatLon } = osmProjection(square);
const way = (id: number, tags: Record<string, string>, points: P[]): OsmElement => ({ type: 'way', id, tags, geometry: [...points, points[0]].map(p => toLatLon(p.x, p.y)) });
const convert = (elements: OsmElement[]) => {
  const { world } = importOsm({ osm: { elements, osm3s: { timestamp_osm_base: '2026-12-23T00:00:00Z' } }, elevations: new Float32Array(GRID * GRID).fill(20), options: { ...square, grid: GRID, zoom: 14, name: 'Test', culture: 'european-organic' } });
  const scene = (world.debug!.v2RustCities as Record<string, RustTownSnapshot>).main.scene!;
  const pieces = scene.buildings.map(b => readMassing((b as typeof b & { programme?: unknown }).programme, b.footprint)!);
  return { world, scene, pieces };
};

it('asks Overpass for the parts of the square, only when buildings are imported', () => {
  const bbox = '43.1,2.3,43.2,2.4';
  for (const query of [buildingPartQuery(bbox), overpassImportQuery(bbox)]) for (const type of ['way', 'relation']) expect(query).toContain(`${type}["building:part"]["building:part"!="no"](${bbox});`);
  expect(overpassImportQuery(bbox, undefined, false)).not.toContain('building:part');
});

it('raises the mapped parts of a building instead of its outline, as one building', () => {
  const elements = [
    way(1, { building: 'cathedral', name: 'Test cathedral', height: '60' }, box(480, 480, 540, 500)),
    way(2, { 'building:part': 'yes', height: '25', 'roof:shape': 'gabled', 'roof:height': '8' }, box(492, 480, 540, 500)),
    way(3, { 'building:part': 'yes', height: '60', 'roof:shape': 'pyramidal', 'roof:height': '20' }, box(480, 480, 492, 500)),
    // A lantern standing on the nave.
    way(4, { 'building:part': 'yes', min_height: '20', height: '32' }, box(510, 486, 516, 494)),
    // A part of no imported building.
    way(5, { 'building:part': 'yes', height: '40' }, box(700, 700, 710, 710)),
  ];
  // The same elements through the file import.
  const { osm } = parseOsmFile(JSON.stringify({ elements }));
  const { world, scene, pieces } = convert(osm.elements);
  expect(world.urban!.buildings).toHaveLength(1);
  expect(world.urban!.landmarks).toHaveLength(1);
  expect(scene.buildings).toHaveLength(1);
  expect(scene.buildings[0].id).toBe('osm/way-1/0');
  expect(mpArea(scene.buildings[0].footprint)).toBeCloseTo(1200, 0);
  const [piece] = pieces[0];
  expect(pieces[0]).toHaveLength(1);
  expect(piece.volumes!.map(v => [v.roof, v.base_m ?? 0, v.eave_m, v.rise_m])).toEqual([
    ['gable', 0, 17, 8],
    ['flat', 20, 32, 0],
    ['pyramid', 0, 40, 20],
  ]);
  expect(world.urban!.buildings[0].height).toBe(60);
  // The ground outline stays the outline of the building: nothing doubled, nothing lost.
  expect(mpArea(massingFootprint(scene.buildings[0].footprint, pieces[0]))).toBeCloseTo(1200, 0);
});

it('ignores parts covering too little of the outline and keeps the rest low when they cover most of it', () => {
  const outline = { outer: box(0, 0, 40, 20), holes: [] };
  const part = (x1: number, tags: Record<string, string> = { height: '30' }) => ({ area: { outer: box(0, 0, x1, 20), holes: [] }, tags });
  expect(partVolumes(outline, [part(10)], cover)).toBeUndefined();
  expect(partVolumes(outline, [part(40, { 'roof:shape': 'gabled' })], cover)).toBeUndefined();
  const volumes = partVolumes(outline, [part(30), { area: { outer: box(30, 0, 40, 10), holes: [] }, tags: { 'building:levels': '2' } }], cover)!;
  expect(volumes.map(v => v.eave_m).sort((a, b) => a - b)).toEqual([6.2, 6.2, 30]);
});

it('splits a cruciform church into nave, transept, choir and tower inside its footprint, at any angle', () => {
  for (const degrees of [0, 33, 160]) {
    const footprint = [{ outer: turn(CROSS, degrees), holes: [] }];
    const volumes = churchVolumes(footprint[0], { type: 'church', height: 40 }, cover)!;
    expect(volumes).toBeDefined();
    // Footprint, nave, choir, two arms, one tower.
    expect(volumes.map(v => v.roof).sort()).toEqual(['flat', 'gable', 'gable', 'gable', 'hip', 'pyramid']);
    for (const v of volumes) expect(mpArea(differenceS(ring(v.ring), footprint))).toBeLessThan(0.5);
    expect(volumes.filter(v => !v.base_m)).toHaveLength(1);
    const piece: MassingPiece = { floors: 2, eave_m: 10, rise_m: 5, roof: 'gable', ridges: [], cover: 'tile', wall: 'stone', volumes };
    expect(pieceTop(piece)).toBeCloseTo(40, 1);
    const tower = volumes.find(v => v.roof === 'pyramid')!;
    for (const v of volumes) if (v !== tower) expect(v.eave_m + v.rise_m).toBeLessThan(0.7 * 40);
    // The tower stands at the end away from the apse.
    const apse = turn(ring([[60, 0]]), degrees)[0];
    expect(Math.hypot(tower.ring[0][0] - apse.x, tower.ring[0][1] - apse.y)).toBeGreaterThan(45);
    expect(mpArea(massingFootprint(footprint, [piece]))).toBeCloseTo(mpArea(footprint), 0);
    expect(buildingRoof(footprint, [piece]).every(face => face.points.every(p => Number.isFinite(p.z)))).toBe(true);
    expect(planRoof(footprint, [piece]).length).toBeGreaterThan(8);
  }
});

it('gives a long rectangular church a nave and a tower, no transept', () => {
  const volumes = churchVolumes({ outer: box(0, 0, 40, 12), holes: [] }, { type: 'church' }, cover)!;
  expect(volumes.map(v => v.roof)).toEqual(['flat', 'gable', 'pyramid']);
});

it('leaves a footprint without the shape of a church as one block', () => {
  const plain = (outer: P[], holes: P[][] = [], type = 'church') => expect(churchVolumes({ outer, holes }, { type }, cover)).toBeUndefined();
  plain(box(0, 0, 30, 28));
  plain(box(0, 0, 15, 8));
  plain(box(0, 0, 40, 12), [], 'yes');
  plain(box(0, 0, 60, 30), [box(20, 10, 40, 20)]);
  // An L: a wing as long as the body is wide, on one side only.
  plain(
    ring([
      [0, 0],
      [50, 0],
      [50, 40],
      [36, 40],
      [36, 14],
      [0, 14],
    ]),
  );
  // Through the import: a mosque keeps its single mass, and so does a house.
  const { pieces } = convert([way(1, { building: 'yes', amenity: 'place_of_worship', religion: 'muslim' }, turn(CROSS, 0)), way(2, { building: 'house' }, box(300, 300, 312, 308))]);
  expect(pieces).toHaveLength(2);
  for (const [piece] of pieces) expect(piece.volumes).toBeUndefined();
});
