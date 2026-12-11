import { beforeAll, describe, expect, it } from 'vitest';
import { partitionRegion, type FieldNet } from '../../rust/bridge/landuseTools';
import { Rng } from '../src/gen/core/rng';
import { Noise2D } from '../src/gen/core/noise';
import { polygonArea, bbox } from '../src/gen/core/geom';
import polygonClipping from '../src/vendor/polygonClipping';
import { fromGeom, toGeom, intersectionS, mpArea, type MultiPoly } from '../src/gen/geo/bool';
import type { Polygon } from '../src/gen/types';
const box = (x: number, y: number, w: number, h = w): Polygon => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
const net = (): FieldNet => ({ furlongs: [], ways: [], headlands: [] });
const ctx = (seed: string) => {
  const rng = new Rng(seed);
  return { dirAt: (x: number, y: number) => 0.9 * Math.sin((x - 450) / 150) + 0.6 * Math.sin((y - 450) / 200), slopeAt: () => 0, closeAt: () => false, noise: new Noise2D(rng.fork('noise')), rng, regular: true };
};
const corners = (p: Polygon, minimumTurn: number) =>
  p.filter((b, i) => {
    const a = p[(i + p.length - 1) % p.length],
      c = p[(i + 1) % p.length];
    const dx = b.x - a.x,
      dy = b.y - a.y,
      ex = c.x - b.x,
      ey = c.y - b.y;
    return Math.abs(Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey)) > minimumTurn;
  }).length;
describe('compact agricultural holdings', () => {
  const flat = net(),
    holed = net(),
    hole = box(300, 280, 65, 85);
  beforeAll(() => {
    partitionRegion(box(0, 0, 900), [], ctx('flat-holdings'), flat);
    partitionRegion(box(0, 0, 900), [hole], { ...ctx('hole'), dirAt: () => 0 }, holed);
  });
  it('keeps four-sided agricultural holdings on flat ground while their shared boundaries bend', () => {
    const result = flat;
    expect(result.furlongs.length).toBeGreaterThan(20);
    let total = 0,
      quadrilaterals = 0;
    for (const f of result.furlongs) {
      const a = Math.abs(polygonArea(f.outer)),
        b = bbox(f.outer),
        w = b.maxX - b.minX,
        h = b.maxY - b.minY;
      total += a;
      // Count turns over 45 degrees as corners. The gently bending shared sides add samples.
      if (corners(f.outer, Math.PI / 4) === 4) quadrilaterals += a;
      expect(Math.min(w, h)).toBeGreaterThanOrEqual(18 - 1e-6);
      expect(Math.max(w, h) / Math.min(w, h)).toBeLessThan(3.3);
      expect(f.strips).toBeUndefined();
    }
    expect(quadrilaterals / total).toBeGreaterThan(0.95);
    expect(result.furlongs.some(f => corners(f.outer, 1e-6) > 4)).toBe(true);
    expect(result.headlands).toHaveLength(0);
    expect(result.ways.length).toBeLessThanOrEqual(2);
  });
  it('conserves the complete flat agricultural area', () => {
    const total = flat.furlongs.reduce((sum, f) => sum + Math.abs(polygonArea(f.outer)), 0);
    // The native clipper snaps vertices to a 1 mm grid: a few thousandths of a square metre over 81 ha.
    expect(total).toBeCloseTo(810000, 1);
  });
  it('uses straight quadrilaterals for compact plots below the agricultural size range', () => {
    const result = net();
    partitionRegion(box(0, 0, 900), [], { ...ctx('flat-holdings'), minArea: 200 }, result);
    expect(result.furlongs.length).toBeGreaterThan(20);
    expect(result.furlongs.every(f => corners(f.outer, 1e-6) === 4)).toBe(true);
  });
  it('keeps thin leftovers as grassy margins rather than ribbon-shaped fields', () => {
    const result = net();
    partitionRegion(box(0, 0, 320, 10), [], { ...ctx('thin'), dirAt: () => 0 }, result);
    expect(result.furlongs).toHaveLength(0);
    expect(result.margins).toHaveLength(1);
    expect(mpArea(result.margins!)).toBeCloseTo(3200, 4);
  });
  const holedPieces = () => [...holed.furlongs.map(f => ({ outer: f.outer, holes: f.holes })), ...(holed.margins ?? [])];
  it('keeps holdings and margins out of the hole', () => {
    expect(mpArea(intersectionS(holedPieces(), hole))).toBeLessThan(0.001);
  });
  // Invoke polygon-clipping directly. The unary unionS wrapper only snaps and
  // cleans each input ring, so even an overlap stays counted twice.
  const geo = polygonClipping as {
    union(a: ReturnType<typeof toGeom>): ReturnType<typeof toGeom>;
    difference(a: ReturnType<typeof toGeom>, b: ReturnType<typeof toGeom>): ReturnType<typeof toGeom>;
    intersection(a: ReturnType<typeof toGeom>, b: ReturnType<typeof toGeom>): ReturnType<typeof toGeom>;
  };
  const exactArea = (geom: ReturnType<typeof toGeom>) => mpArea(fromGeom(geom, 0, false, true));
  it.each([
    ['flat-holdings', undefined],
    ['flat-holdings', 200],
    ['hole', undefined],
    ['hole', 200],
  ] as const)('tiles the usable ground without gaps or overlap (%s, minimum %s)', (seed, minArea) => {
    const holes = seed === 'hole' ? [hole] : [];
    const outer = box(0, 0, 900);
    const result = minArea === undefined ? (holes.length ? holed : flat) : net();
    if (minArea !== undefined) partitionRegion(outer, holes, { ...ctx(seed), ...(holes.length ? { dirAt: () => 0 } : {}), minArea }, result);
    const pieces: MultiPoly = [...result.furlongs.map(f => ({ outer: f.outer, holes: f.holes ?? [] })), ...(result.margins ?? [])];
    const expected = toGeom({ outer, holes });
    const joined = geo.union(toGeom(pieces));
    expect.soft(Math.abs(mpArea(pieces) - exactArea(joined))).toBeLessThan(0.0005);
    expect.soft(Math.abs(mpArea(pieces) - (810000 - (holes.length ? 65 * 85 : 0)))).toBeLessThan(0.0005);
    expect.soft(exactArea(geo.difference(expected, joined))).toBeLessThan(0.0005);
    expect.soft(exactArea(geo.difference(joined, expected))).toBeLessThan(0.0005);
    if (holes.length) expect.soft(exactArea(geo.intersection(joined, toGeom(hole)))).toBeLessThan(0.0005);
  });
});
