import { describe, expect, it } from 'vitest';
import type { World, LandArea } from '../src/gen/types';
import { collectZoneShapes, hitZoneShape, planLandPaint, applyLandPaint, applyLocalRelief, pointInShape } from '../src/v2/zoneLayers';
import { paintHeightMasked } from '../src/v2/reliefPaint';

const square = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** 1 km map, 10 m cells; a lake in the west column x < 200, a farm lot at 700..800, a quarter/block/parcel at 400..600. */
function world(): World {
  const n = 100,
    water = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < 20; x++) water[y * n + x] = 2;
  const field: LandArea = { kind: 'field', poly: square(100, 100, 900, 900) };
  const urban = {
    quarters: [{ poly: { outer: square(400, 400, 600, 600), holes: [] }, phase: 0, zone: 'core', streetSpace: [] }],
    blocks: [square(420, 420, 580, 580)],
    parcels: [{ poly: square(430, 430, 470, 470), use: 'plot', block: 0 }],
    footprint: [square(400, 400, 600, 600)],
    footprintH: [{ outer: square(400, 400, 600, 600), holes: [] }],
  };
  return {
    seed: 't',
    options: { biome: 'temperate' },
    mapSize: 1000,
    terrain: {
      height: { w: n, h: n, cell: 10, data: new Float32Array(n * n).fill(50) },
      slope: { w: n, h: n, cell: 10, data: new Float32Array(n * n) },
      water,
      seaLevel: 0,
      coastline: [],
      lakes: [square(0, 0, 200, 1000)],
      rivers: [],
    },
    landuse: { areas: [field], farmsteads: [{ pos: { x: 750, y: 750 }, angle: 0, buildings: [], yard: square(700, 700, 800, 800), drive: [], lot: square(700, 700, 800, 800) }], reserve: [] },
    settlements: [{ key: 'main', main: true, urban }],
    urban,
    stats: {},
  } as unknown as World;
}

describe('zone diagnostic layers', () => {
  it('hit-tests the finest object first and leads to the right settlement', () => {
    const w = world(),
      shapes = collectZoneShapes(w, new Set(['quarters', 'blocks', 'parcels', 'landuse', 'terrain', 'biome']));
    expect(hitZoneShape(shapes, { x: 450, y: 450 })?.ref).toEqual({ kind: 'parcel', settlement: 'main', index: 0 });
    expect(hitZoneShape(shapes, { x: 500, y: 500 })?.ref.kind).toBe('block');
    expect(hitZoneShape(shapes, { x: 410, y: 410 })?.ref.kind).toBe('quarter');
    expect(hitZoneShape(shapes, { x: 750, y: 750 })?.ref.kind).toBe('farm');
    expect(hitZoneShape(shapes, { x: 300, y: 300 })?.ref.kind).toBe('landuse');
    expect(hitZoneShape(shapes, { x: 50, y: 50 })?.ref.kind).toBe('water');
    expect(hitZoneShape(shapes, { x: 950, y: 50 })?.ref).toEqual({ kind: 'biome', biome: 'temperate' });
  });
});

describe('local land-use paint', () => {
  it('stops before water and farms, cuts the old area and adds the new one without mutating the input', () => {
    const w = world(),
      before = JSON.stringify(w.landuse);
    const plan = planLandPaint(w, { x: 260, y: 300 }, 120, 'forest');
    expect(plan.refused).toBeUndefined();
    expect(plan.cut.water).toBeGreaterThan(0);
    for (const p of plan.ring) expect(p.x).toBeGreaterThanOrEqual(195);
    const next = applyLandPaint(w, plan);
    expect(JSON.stringify(w.landuse)).toBe(before);
    expect(next.landuse!.areas).toHaveLength(2);
    expect(next.landuse!.areas[0].holes).toHaveLength(1);
    expect(next.landuse!.areas[1].kind).toBe('forest');
    expect(pointInShape({ x: 260, y: 300 }, next.landuse!.areas[0].poly, next.landuse!.areas[0].holes)).toBe(false);
    expect(next.landuse!.farmsteads).toBe(w.landuse!.farmsteads);
  });
  it('refuses a stroke centred on water, a farm or a town', () => {
    const w = world();
    expect(planLandPaint(w, { x: 50, y: 500 }, 80, 'field').refused).toBe('water');
    expect(planLandPaint(w, { x: 750, y: 750 }, 80, 'field').refused).toBe('farm');
    expect(planLandPaint(w, { x: 500, y: 500 }, 80, 'field').refused).toBe('town');
  });
  it('reports nearby farms as kept conflicts', () => {
    const plan = planLandPaint(world(), { x: 660, y: 750 }, 100, 'meadow');
    expect(plan.farms).toEqual([0]);
    expect(plan.cut.farm).toBeGreaterThan(0);
  });
});

describe('local relief brush', () => {
  it('raises dry free land only and keeps the source world intact', () => {
    const w = world(),
      { world: next, changed } = applyLocalRelief(w, { center: { x: 250, y: 300 }, radius: 100, tool: 'raise', amount: 10 });
    expect(changed).toBeGreaterThan(0);
    expect(w.terrain.height.data[30 * 100 + 25]).toBe(50);
    expect(next.terrain.height.data[30 * 100 + 25]).toBeGreaterThan(50);
    for (let y = 20; y < 40; y++) for (let x = 15; x < 20; x++) expect(next.terrain.height.data[y * 100 + x]).toBe(50);
    expect(next.terrain.water).toBe(w.terrain.water);
  });
  it('never drops dry land under the sea level', () => {
    const values = new Float32Array(16).fill(2);
    paintHeightMasked(values, values.slice(), 4, 0.5, 0.5, { radius: 0.5, softness: 0.1, strength: 50, target: 0 }, 'lower', () => false, 0.5);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0.5);
  });
});
