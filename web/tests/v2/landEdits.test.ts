import { describe, expect, it } from 'vitest';
import type { Farmstead, LandArea, World } from '../../src/gen/types';
import { areaOf, fieldParcels, landEditsMissing, landEditsOf, stripsOver, validateLandEdits, withLandEdits, type LandEdit } from '../../src/v2/landEdits';
import { bentRing, closedOver, crossesItself, landAt } from '../../src/v2/landShapes';
import { basinsOf, townGround } from '../../src/v2/constructionLayers';
import { recordTownRoads, replayRegionalRoads, roadOverridesOn, townRoadSource, withoutTownRoads } from '../../src/v2/roadOverrides';
import { connectPlace, nextTargets, roadTargets, type RoadTarget } from '../../src/v2/townRoads';
import { ringArea } from '../../src/v2/zoneLayers';

const box = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];
const farm = (x: number, y: number): Farmstead => ({ pos: { x, y }, angle: 0, buildings: [box(x - 5, y - 5, x + 5, y + 5)], yard: box(x - 10, y - 10, x + 10, y + 10), drive: [] });
function world(size = 1000, water = new Uint8Array(100)): World {
  const grid = { w: 10, h: 10, cell: size / 10, data: new Float32Array(100) };
  return {
    seed: 's',
    mapSize: size,
    options: {},
    stats: {},
    settlements: [],
    roads: [],
    terrain: { height: grid, slope: grid, flow: grid, water, seaLevel: 0, lakes: [box(600, 600, 700, 700)], coastline: [], rivers: [] },
    landuse: {
      areas: [
        { kind: 'field', poly: box(100, 100, 200, 200) },
        { kind: 'forest', poly: box(200, 100, 400, 300) },
        { kind: 'meadow', poly: box(100, 200, 200, 300) },
      ],
      farmsteads: [farm(500, 500)],
    },
  } as unknown as World;
}
const edit = (n: number, over: Partial<LandEdit>): LandEdit => ({ id: `land-${n}`, on: 's:1000', ground: [], ...over });
const size = (areas: LandArea[]): number => areas.reduce((sum, a) => sum + ringArea(a.poly), 0);

describe('land edits', () => {
  it('leave an unedited map alone and give the generated land back when they go', () => {
    const w = world();
    expect(withLandEdits(w, [])).toBe(w);
    const edited = withLandEdits(w, [edit(1, { ground: [{ outer: box(100, 100, 200, 200), holes: [] }], area: areaOf('orchard', box(100, 100, 250, 200)) })]);
    expect(landAt(edited, { x: 230, y: 150 })?.kind).toBe('orchard');
    expect(size(edited.landuse!.areas.filter(a => a.kind === 'forest'))).toBeCloseTo(35000);
    expect(withLandEdits(edited, []).landuse!.areas.map(({ rank: _rank, ...a }) => a)).toEqual(w.landuse!.areas);
  });
  it('start again from the generated land at every change, and are missing after a new generation', () => {
    const w = world(),
      first = [edit(1, { ground: [{ outer: box(100, 100, 200, 200), holes: [] }], area: areaOf('field', box(100, 100, 300, 200)) })],
      back = [edit(1, { ground: first[0].ground, area: areaOf('field', box(100, 100, 180, 200)) })];
    const next = withLandEdits(withLandEdits(w, first), back);
    expect(size(next.landuse!.areas.filter(a => a.kind === 'forest'))).toBeCloseTo(40000);
    expect(landEditsMissing(next, back)).toBe(false);
    expect(landEditsMissing(w, back)).toBe(true);
    expect(withLandEdits(w, back).landuse!.areas).toEqual(next.landuse!.areas);
    expect(landEditsOf({ landEdits: back }, { seed: 'other', mapSize: 1000 })).toEqual([]);
  });
  it('keep a moved farm when the generation draws the farms elsewhere', () => {
    const w = world(),
      own = w.landuse!.farmsteads[0],
      edits = [edit(1, { farm: { at: { ...own.pos }, to: { x: 800, y: 300 }, own } })];
    validateLandEdits(edits);
    const again = withLandEdits({ ...w, landuse: { ...w.landuse!, farmsteads: [farm(100, 100), farm(805, 305)] } }, edits);
    expect(again.landuse!.farmsteads.map(f => f.pos)).toEqual([
      { x: 100, y: 100 },
      { x: 800, y: 300 },
    ]);
    expect(withLandEdits(again, []).landuse!.farmsteads.map(f => f.pos)).toEqual([
      { x: 100, y: 100 },
      { x: 805, y: 305 },
    ]);
  });
  it('remove a shape, keep drawn land out of water and farms', () => {
    const w = world(),
      gone = withLandEdits(w, [edit(1, { ground: [{ outer: box(200, 100, 400, 300), holes: [] }] })]);
    expect(gone.landuse!.areas.some(a => a.kind === 'forest')).toBe(false);
    const drawn = withLandEdits(w, [edit(1, { area: areaOf('meadow', box(450, 450, 750, 750)) })]);
    expect(landAt(drawn, { x: 650, y: 650 })).toBeUndefined();
    expect(landAt(drawn, { x: 500, y: 500 })).toBeUndefined();
    expect(landAt(drawn, { x: 550, y: 700 })?.kind).toBe('meadow');
  });
  it('work a wide drawn field as parcels of their own crop, and keep a small one whole', () => {
    const wide = areaOf('field', box(0, 0, 600, 400)),
      parcels = fieldParcels(wide);
    expect(parcels.length).toBeGreaterThan(12);
    expect(size(parcels)).toBeCloseTo(240000, 0);
    expect(new Set(parcels.map(p => p.rank)).size).toBeGreaterThan(8);
    expect(fieldParcels(areaOf('field', box(0, 0, 600, 400)))).toEqual(parcels);
    expect(fieldParcels(areaOf('field', box(0, 0, 100, 80)))).toHaveLength(1);
    const on = withLandEdits(world(), [edit(1, { area: areaOf('field', box(100, 400, 500, 900)) })]);
    expect(on.landuse!.areas.filter(a => a.hand === 'land-1').length).toBeGreaterThan(6);
  });
  it('move and remove a farm, and put it back', () => {
    const w = world(),
      at = { x: 500, y: 500 },
      moved = withLandEdits(w, [edit(1, { farm: { at, to: { x: 800, y: 300 } } })]);
    expect(moved.landuse!.farmsteads.map(f => f.pos)).toEqual([{ x: 800, y: 300 }]);
    expect(moved.landuse!.farmsteads[0].buildings[0][0]).toEqual({ x: 795, y: 295 });
    expect(withLandEdits(moved, [edit(1, { farm: { at } })]).landuse!.farmsteads).toEqual([]);
    expect(withLandEdits(moved, []).landuse!.farmsteads).toEqual(w.landuse!.farmsteads);
  });
  it('carry the strips of a field over its new outline', () => {
    const strips = stripsOver(box(0, 0, 100, 60), 0, [box(0, 0, 80, 10), box(0, 10, 80, 20)]);
    expect(strips).toHaveLength(6);
    expect(strips.reduce((sum, ring) => sum + ringArea(ring), 0)).toBeCloseTo(6000);
  });
  it('refuse a damaged recipe', () => {
    expect(() => validateLandEdits([edit(1, { area: areaOf('marsh', box(0, 0, 9, 9)) })])).not.toThrow();
    expect(() => validateLandEdits([{ id: 'x', on: '', ground: [] }])).toThrow();
  });
});
describe('outlines', () => {
  it('bend a curve with the pulled point and leave a straight-sided field its corners', () => {
    const before = Array.from({ length: 40 }, (_, i) => ({ x: i * 5, y: 0 })).concat([{ x: 100, y: 300 }]),
      after = before.map((p, i) => (i === 20 ? { x: p.x, y: 30 } : p)),
      bent = bentRing(before, after, 1);
    expect(bent[21].y).toBeGreaterThan(20);
    expect(bent[39].y).toBe(0);
    const field = box(0, 0, 100, 100),
      pulled = field.map((p, i) => (i ? p : { x: -20, y: -20 }));
    expect(bentRing(field, pulled, 1)).toEqual(pulled);
  });
  it('see a crossing', () => {
    const [a, b, c, d] = box(0, 0, 10, 10);
    expect(crossesItself([a, b, c, d])).toBe(false);
    expect(crossesItself([a, c, b, d])).toBe(true);
  });
  it('closes over a gap it is pulled across, and is refused when it would be cut in two', () => {
    const p = (x: number, y: number) => ({ x, y });
    // A wood around a glade open to the west: its northern bank pulled over the southern one shuts the glade in.
    const wood = [p(0, 0), p(300, 0), p(300, 300), p(0, 300), p(0, 160), p(200, 200), p(200, 100), p(0, 140)],
      shut = closedOver(wood.map(q => (q === wood[7] ? p(0, 175) : q)))!;
    expect(shut.outer.length).toBeGreaterThan(4);
    expect(shut.holes).toHaveLength(1);
    expect(shut.holes[0].every(q => q.x > 0 && q.x <= 200)).toBe(true);
    expect(crossesItself(shut.outer)).toBe(false);
    expect(closedOver(wood)).toEqual({ outer: wood, holes: [] });
    // One side pulled through the other: two woods.
    expect(closedOver([p(0, 0), p(150, 120), p(300, 0), p(300, 100), p(150, 60), p(0, 100)])).toBeUndefined();
  });
});
describe('construction layers', () => {
  it('group the cells by outlet', () => {
    expect([...basinsOf(Int32Array.from([1, 2, -1, 4, -1]))]).toEqual([2, 2, 2, 4, 4]);
  });
  it('prefer gentle ground near water, above the floods', () => {
    expect(townGround(0.02, 200, 8)).toBeGreaterThan(townGround(0.02, 200, 0));
    expect(townGround(0.02, 200, 8)).toBeGreaterThan(townGround(0.15, 200, 8));
    expect(townGround(0.02, 200, 8)).toBeGreaterThan(townGround(0.02, 2000, 8));
  });
});
describe('roads of a new town', () => {
  const place = { key: 'new', center: { x: 500, y: 500 }, radius: 50 };
  it('lead to the other towns before the edge of the map, in different directions', () => {
    const w = { ...world(), settlements: [place, { key: 'a', center: { x: 700, y: 500 }, radius: 40 }, { key: 'b', center: { x: 250, y: 500 }, radius: 40 }] } as unknown as World,
      targets = roadTargets(w, place);
    const [first] = nextTargets(targets, place.center, [], [], Infinity) as RoadTarget[];
    expect(first).toMatchObject({ leads: 'town', point: { x: 700, y: 500 } });
    expect(nextTargets(targets, place.center, [0], [], first.distance)[0]).toMatchObject({ leads: 'town', point: { x: 250, y: 500 } });
  });
  it('take the road that is shortest once built, not the nearest target', async () => {
    const w = { ...world(), settlements: [place, { key: 'a', center: { x: 700, y: 500 }, radius: 40 }, { key: 'b', center: { x: 250, y: 500 }, radius: 40 }] } as unknown as World,
      ends: string[] = [];
    // Town a lies behind a cliff: every way to it goes far round.
    const route = (_: World, [from, to]: { x: number; y: number }[]) => Promise.resolve({ path: to.x > 600 && to.x < 800 && to.y === 500 ? [from, { x: 500, y: 100 }, { x: 700, y: 100 }, to] : [from, to], controls: [from, to] });
    const { reached, world: next } = await connectPlace(w, 'new', 1, 'local', route as never);
    for (const road of next.roads!) ends.push(`${road.path.at(-1)!.x}`);
    expect(reached).toEqual(['town']);
    expect(ends).toEqual(['250']);
  });
  it('prefer a short winding road to a straighter one several times longer', async () => {
    const w = { ...world(), settlements: [place, { key: 'a', center: { x: 600, y: 500 }, radius: 10 }, { key: 'b', center: { x: 500, y: 20 }, radius: 10 }] } as unknown as World;
    // Every road winds: twice the straight distance to a, half as much again to b, far away.
    const route = (_: World, [from, to]: { x: number; y: number }[]) => Promise.resolve({ path: to.x === 600 ? [from, { x: 550, y: 590 }, to] : [from, { x: 780, y: 260 }, to], controls: [from, to] });
    const { world: next } = await connectPlace(w, 'new', 1, 'local', route as never);
    expect(next.roads!.map(road => road.path.at(-1)!.x)).toEqual([600]);
  });
  it('are kept in the recipe and laid again on the same map only', async () => {
    const b = { key: 'b', center: { x: 250, y: 500 }, radius: 40 },
      w = { ...world(), settlements: [place, b] } as unknown as World,
      { world: next } = await connectPlace(w, 'new', 1, 'local', ((_: World, [from, to]: { x: number; y: number }[]) => Promise.resolve({ path: [from, to], controls: [from, to] })) as never);
    const kept = recordTownRoads({ towns: {} }, next, 'new')!;
    expect(Object.keys(kept.routes!)).toEqual([townRoadSource('new')]);
    expect(replayRegionalRoads(w, roadOverridesOn(w, kept)).roads!.map(road => road.path)).toEqual(next.roads!.map(road => road.path));
    expect(roadOverridesOn({ ...w, seed: 'another' }, kept)).toEqual({ towns: {} });
    expect(withoutTownRoads(kept, ['new'])).toEqual({ towns: {} });
  });
  it('leave the map when there is no other town, and say so when no way exists', async () => {
    const w = { ...world(), settlements: [place] } as unknown as World;
    expect(nextTargets(roadTargets(w, place), place.center, [], [], Infinity)[0]?.leads).toBe('edge');
    const island = await connectPlace(w, 'new', 2, 'local', () => Promise.reject(new Error('no land route')));
    expect(island).toEqual({ world: w, reached: [] });
  });
});
