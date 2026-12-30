import { describe, expect, it } from 'vitest';
import { groundShapeRegionSteps, groundShapeSteps, type GroundShape } from '../src/render/world/groundShape';
import { UrbanGroundCuts } from '../src/ui/urbanGroundCuts';
import type { GroundShapeLot } from '../src/ui/urbanGroundShape';
import { forestOccupation, forestOccupationRegion, withOccupationShapes, withOccupationShapesRegion } from '../src/ui/forestOccupation';
import type { LandUseLayer, World } from '../src/gen/types';
import type { SteepRoad } from '../src/render/steepRoads';
import { noteHeightPatch } from '../src/render/heightPatch';
import { retainProductIdentity } from '../src/render/displayProduct';
import { changedClearings, localEditRegions, localOccupationRegions, movedGround, sameHoldings } from '../src/v2/localEditRegion';

const rect = (x: number, y: number, w: number, d: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + d },
  { x, y: y + d },
];
const slope = (x: number): number => 50 + 0.2 * x;
const lot = (x: number, y: number): GroundShapeLot => ({ ring: rect(x, y, 24, 24), pads: [{ ring: rect(x + 6, y + 6, 12, 10), seat: slope(x + 6) + 0.6, low: slope(x + 6), high: slope(x + 18), shaped: true }] });
const run = <T>(steps: Generator<void, T>): T => {
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
};

describe('local edit regions', () => {
  it('revisits an earlier corner reached only by a merged edit and preserves region order', () => {
    const clearings = [rect(100, 100, 2, 2), rect(440, 440, 2, 2), rect(164, 38, 2, 64), rect(100, 38, 64, 2)];
    expect(changedClearings({ ways: [], clearings: [] }, { ways: [], clearings }, 4000)).toEqual([
      { x0: 76, y0: 14, x1: 190, y1: 126 },
      { x0: 416, y0: 416, x1: 466, y1: 466 },
    ]);
  });
  it('shapes the ground again only inside the region, as a whole shaping would', () => {
    const kept = [lot(100, 100), lot(600, 600)],
      before = run(groundShapeSteps(1024, [{ lots: [...kept, lot(300, 300)] }], new UrbanGroundCuts(), slope))!,
      after = [...kept, lot(330, 310)],
      whole = run(groundShapeSteps(1024, [{ lots: after }], new UrbanGroundCuts(), slope))!,
      region = run(groundShapeRegionSteps(before, [{ x0: 270, y0: 270, x1: 390, y1: 370 }], 1024, [{ lots: after }], new UrbanGroundCuts(), slope)) as GroundShape;
    for (let y = 0; y < 1024; y += 7) for (let x = 0; x < 1024; x += 7) expect(region.drawnAt(x, y)).toBeCloseTo(whole.drawnAt(x, y), 6);
    // The blocks away from the edit are the previous ones.
    expect(region.drawn[before.index[0]]).toBe(before.drawn[before.index[0]]);
    expect(region.base).toBe(before);
  });

  it('follows a stroke of the relief brush inside its rectangle, the squeeze of the regional roads with it', () => {
    const lots = [lot(100, 100), lot(600, 600)],
      road = { path: [500, 560, 620, 680].map(y => ({ x: 520, y })), widths: [6, 6, 6, 6], role: 'regional' } as unknown as SteepRoad,
      steep = (x: number): number => (x > 440 && x < 600 ? 1.2 * (x - 440) : x >= 600 ? 192 : 0),
      brushed = (x: number, y: number): number => slope(x) + (y > 480 && y < 700 ? steep(x) - (x >= 600 ? 192 : 0) : 0),
      before = run(groundShapeSteps(1024, [{ lots }], new UrbanGroundCuts(), slope, [road]))!,
      whole = run(groundShapeSteps(1024, [{ lots }], new UrbanGroundCuts(), brushed, [road]))!,
      region = run(groundShapeRegionSteps(before, [{ x0: 430, y0: 470, x1: 610, y1: 710 }], 1024, [{ lots }], new UrbanGroundCuts(), brushed, [road])) as GroundShape;
    for (let y = 0; y < 1024; y += 7) for (let x = 0; x < 1024; x += 7) expect(region.drawnAt(x, y)).toBeCloseTo(whole.drawnAt(x, y), 6);
    const nodes = (shape: GroundShape): number[] => [...shape.index].flatMap(layer => [...(shape.squeeze[layer] ?? [])]).filter(Boolean);
    expect(nodes(region)).toEqual(nodes(whole));
    expect(nodes(whole)).not.toEqual(nodes(before));
  });
  it('gives a relief stroke as an edit of the volumes that leaves the occupied ground alone', () => {
    const data = new Float32Array(100 * 100),
      moved = data.slice(),
      layer = (height: Float32Array) => ({ rivers: [], v2NativeTerrain: { resolution: 100, width: 1000, height } }),
      a = { mapSize: 1000, stats: {}, terrain: layer(data) } as unknown as World,
      b = { ...a, terrain: layer(moved) } as unknown as World;
    expect(localEditRegions(a, b)).toBeUndefined();
    noteHeightPatch(data, moved, { x0: 20, y0: 30, x1: 24, y1: 33 });
    retainProductIdentity(b.terrain, a.terrain);
    const c = { ...b } as World;
    expect(localEditRegions(a, c)).toEqual([{ x0: 170 - 24, y0: 270 - 24, x1: 280 + 24, y1: 370 + 24 }]);
    expect(localOccupationRegions(a, c)).toEqual([]);
  });
  it('tells where water computed again moved the ground, and nothing when it moved nearly everywhere', () => {
    const map = (height: Float32Array) => ({ mapSize: 640, stats: {}, terrain: { v2NativeTerrain: { resolution: 64, width: 640, height } } }) as unknown as World,
      flat = new Float32Array(64 * 64),
      banks = flat.slice();
    banks[8 * 64 + 9] = -0.5;
    banks[8 * 64 + 17] = -0.5;
    banks[40 * 64 + 40] = 0.002;
    expect(movedGround(map(flat), map(banks))).toEqual([{ x0: 50 - 24, y0: 50 - 24, x1: 270 + 24, y1: 190 + 24 }]);
    expect(movedGround(map(flat), map(flat.map(() => 1)))).toBeUndefined();
  });

  it('rasterises the occupation and merges the buildings again only inside the region, as a whole raster would', () => {
    const landuse: LandUseLayer = { areas: [{ kind: 'field', poly: rect(0, 0, 800, 800) } as LandUseLayer['areas'][number]], reserve: [rect(200, 200, 300, 300)], farmsteads: [] };
    const way = (x: number) => ({
      path: [
        { x, y: 210 },
        { x, y: 490 },
      ],
      half: 3,
    });
    const previous = forestOccupation(landuse, 512, 2, [way(300)])!,
      edit = [{ x0: 280, y0: 200, x1: 420, y1: 500 }],
      whole = forestOccupation(landuse, 512, 2, [way(400)])!,
      region = forestOccupationRegion(previous, landuse, edit, [way(400)], [], 512, 2)!;
    expect(Buffer.compare(region.rgba, whole.rgba)).toBe(0);
    expect(region.key).toBe(whole.key);
    const house = (x: number) => [{ outer: rect(x, 300, 12, 10), holes: [] }],
      merged = withOccupationShapes(previous, house(310)),
      wholeMerge = withOccupationShapes(whole, house(390)),
      regionMerge = withOccupationShapesRegion(merged, whole, house(390), edit)!;
    expect(Buffer.compare(regionMerge.rgba, wholeMerge.rgba)).toBe(0);
    // Same bytes, same key: the renderer and the 3D trees reuse the whole merge's caches.
    expect(regionMerge.key).toBe(wholeMerge.key);
    expect(regionMerge.key).not.toBe(merged.key);
    // The texels outside the dirty rectangles are the previous ones: a renderer holding the previous uploads only those.
    for (const [next, base] of [
      [region, previous],
      [regionMerge, merged],
    ] as const) {
      expect(next.dirty?.base).toBe(base.key);
      const inside = new Uint8Array(next.n * next.n);
      for (const r of next.dirty!.rects) for (let j = r.y; j < r.y + r.height; j++) inside.fill(1, j * next.n + r.x, j * next.n + r.x + r.width);
      let outsideChanged = 0;
      for (let i = 0; i < inside.length; i++) if (!inside[i] && next.rgba.subarray(i * 4, i * 4 + 4).some((v, c) => v !== base.rgba[i * 4 + c])) outsideChanged++;
      expect(outsideChanged).toBe(0);
    }
  });
});

it('boxes only the part of a road that moved, however long it is', () => {
  const road = Array.from({ length: 41 }, (_, i) => ({ x: i * 100, y: 500 })),
    moved = road.map((p, i) => (i === 20 ? { x: p.x, y: 560 } : { ...p })),
    street = {
      path: [
        { x: 10, y: 10 },
        { x: 60, y: 10 },
      ],
      half: 3,
    };
  const before = { ways: [{ path: road, half: 4 }, street], clearings: [] },
    after = { ways: [{ path: moved, half: 4 }, { ...street }], clearings: [] };
  const rects = changedClearings(before, after, 4000)!;
  expect(rects.length).toBeGreaterThan(0);
  expect(Math.min(...rects.map(r => r.x0))).toBeGreaterThan(1700);
  expect(Math.max(...rects.map(r => r.x1))).toBeLessThan(2300);
  expect(Math.max(...rects.map(r => r.y1))).toBeGreaterThanOrEqual(564);
  // The same ways in new objects: nothing to do; a removed one frees its whole length.
  expect(changedClearings(before, { ways: before.ways.map(way => ({ ...way })), clearings: [] }, 4000)).toEqual([]);
  expect(changedClearings(before, { ways: [before.ways[0]], clearings: [] }, 4000)!.some(r => r.x0 <= 10 && r.x1 >= 60)).toBe(true);
});

it('takes a copy of the land use made for its road clearances as the same holdings', () => {
  const land = { areas: [], farmsteads: [], reserve: [], forestCorridors: [] };
  expect(sameHoldings(land, { ...land, forestCorridors: [{ path: [], half: 2 }] })).toBe(true);
  expect(sameHoldings(land, { ...land, areas: [] })).toBe(false);
});
