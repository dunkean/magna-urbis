import { describe, expect, it } from 'vitest';
import type { World, LandArea } from '../src/gen/types';
import { collectZoneShapes, hitZoneShape, pointInShape } from '../src/v2/zoneLayers';
import { paintLand } from '../src/v2/sculpt/landStroke';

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
    terrain: { height: { w: n, h: n, cell: 10, data: new Float32Array(n * n).fill(50) }, slope: { w: n, h: n, cell: 10, data: new Float32Array(n * n) }, water, seaLevel: 0, coastline: [], lakes: [square(0, 0, 200, 1000)], rivers: [] },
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
  const kindAt = (w: World, p: { x: number; y: number }) => w.landuse!.areas.filter(area => pointInShape(p, area.poly, area.holes)).map(area => area.kind);
  it('cuts the ground passed over out of the old area and stops at water, without touching the input', () => {
    const w = world(),
      before = JSON.stringify(w.landuse);
    const next = paintLand(
      w,
      [
        { x: 260, y: 300 },
        { x: 330, y: 300 },
      ],
      100,
      'forest',
    )!;
    expect(JSON.stringify(w.landuse)).toBe(before);
    expect(kindAt(next, { x: 260, y: 300 })).toEqual(['forest']);
    expect(kindAt(next, { x: 330, y: 300 })).toEqual(['forest']);
    for (const area of next.landuse!.areas.filter(a => a.kind === 'forest')) for (const p of area.poly) expect(p.x).toBeGreaterThan(190);
    expect(next.landuse!.farmsteads).toBe(w.landuse!.farmsteads);
  });
  it('leaves farms and towns out, and changes nothing on water', () => {
    const w = world();
    expect(kindAt(paintLand(w, [{ x: 660, y: 750 }], 120, 'meadow')!, { x: 750, y: 750 })).not.toContain('meadow');
    expect(paintLand(w, [{ x: 500, y: 500 }], 40, 'field')).toBeUndefined();
    expect(paintLand(w, [{ x: 50, y: 500 }], 60, 'field')).toBeUndefined();
  });
  it('clears without adding an area', () => {
    const next = paintLand(world(), [{ x: 300, y: 300 }], 60, 'clear')!;
    expect(kindAt(next, { x: 300, y: 300 })).toEqual([]);
  });
});
