import { describe, expect, it } from 'vitest';
import { polygonArea } from '../src/gen/core/geom';
import { atelierModel } from '../src/v2/atelier/scene';
import { roofPatches, type RoofTradition } from '../src/v2/atelier/sceneRoof';
import type { Design, InteriorPlan, Part, PlanStorey, Point } from '../src/v2/atelier/types';
import { STRIDE, type HouseModel } from '../src/v2/interiors/model';
import { insideRing } from '../src/v2/interiors/walls';

const box = (x: number, y: number, width: number, height: number): Point[] => [
  { x, y },
  { x: x + width, y },
  { x: x + width, y: y + height },
  { x, y: y + height },
];
const part = (outer: Point[], fields: Partial<Part> = {}): Part => ({ id: 'shell', outer, holes: [], roof: 'gable', pitch: 45, turn: 0, ...fields });
const tradition: RoofTradition = { roof: 'gable', pitch: 45, wall: 'timber', cover: 'tile' };
const storey = (outline: Point[], fields: Partial<PlanStorey> = {}): PlanStorey => ({ rooms: [{ kind: 'hall', body: 0, outline, area: Math.abs(polygonArea(outline)) }], doors: [], windows: [], stairs: [], hearths: [], ...fields });
const design = (parts: Part[][]): Design => ({ version: 1, name: 'House', role: 'dwelling.house', culture: 'european-organic', seed: 1, levels: parts.map((parts, i) => ({ id: String(i), height: i ? 3.6 : 2.8, parts, seed: 1, windows: 'auto' })) });
const plan = (...storeys: PlanStorey[]): InteriorPlan => ({ recipe: 'house', storeys, attic: false, fallback: 0, faults: [] });

function vertices(model: HouseModel) {
  return Array.from({ length: model.count }, (_, i) => {
    const k = i * STRIDE,
      data = model.data;
    return { x: data[k] + model.centre.x, y: data[k + 2] + model.centre.y, z: data[k + 1], up: data[k + 4], pattern: data[k + 11], colour: Array.from(data.subarray(k + 6, k + 9)) };
  });
}
const atHeight = (a: number, b: number): boolean => Math.abs(a - b) < 1e-4;
const roofTop = (p: Part): number => Math.max(...roofPatches(p, 3, tradition).flatMap(patch => patch.points.map(p => p.z)));

describe('Atelier house scene', () => {
  it('uses the storey heights and covers only the lower floor left exposed by a setback', () => {
    const lower = part(box(0, 0, 14, 9), { roof: 'flat' }),
      upper = part(box(5, 1, 5, 7), { id: 'upper', roof: 'flat' }),
      d = design([[lower], [upper]]),
      p = plan(storey(lower.outer), storey(upper.outer)),
      whole = atelierModel(d, p, -1),
      opened = atelierModel(d, p, 0),
      cover = vertices(whole).filter(v => v.pattern === 11 && atHeight(v.up, 1));
    expect(whole.data.length).toBe(whole.count * STRIDE);
    expect(whole.data.every(Number.isFinite)).toBe(true);
    expect(whole.bounds?.[1]).toBeCloseTo(6.65);
    expect(opened.bounds?.[1]).toBeCloseTo(2.15);
    expect(cover.some(v => atHeight(v.z, 3.05))).toBe(true);
    expect(cover.some(v => atHeight(v.z, 6.65))).toBe(true);
    for (let i = 0; i < cover.length; i += 3) {
      const triangle = cover.slice(i, i + 3);
      if (triangle.every(v => atHeight(v.z, 3.05))) expect(insideRing(triangle, { x: 7.1, y: 4.2 })).toBe(false);
    }
  });

  it('interprets roof pitch and turn in degrees and leaves every courtyard open', () => {
    const test = part(
      [
        { x: 0, y: 0 },
        { x: 8, y: 0 },
        { x: 8, y: 5 },
        { x: 0, y: 5 },
      ],
      { roof: 'flat', extra: 4 },
    );
    expect(roofTop(test)).toBeCloseTo(7.1);
    expect(roofPatches(test, 3, tradition).some(f => f.kind === 'gable' && f.points.some(p => p.z === 3))).toBe(true);
    const outer = box(0, 0, 10, 6),
      court = box(3, 2, 4, 2);
    expect(roofTop(part(outer))).toBeCloseTo(6.1);
    expect(roofTop(part(outer, { turn: 90 }))).toBeCloseTo(8.1);
    expect(roofTop(part(outer, { pitch: 30 }))).toBeCloseTo(3.1 + Math.sqrt(3));
    expect(roofPatches(part(outer, { roof: 'none' }), 3, tradition)).toEqual([]);
    for (const kind of ['flat', 'gable', 'hip', 'cone'] as const) {
      const roof = roofPatches(part(outer, { roof: kind, holes: [court] }), 3, tradition).filter(patch => patch.kind === 'cover');
      expect(roof.reduce((sum, { points }) => sum + Math.abs(polygonArea(points)), 0)).toBeCloseTo(52);
      expect(roof.every(({ points }) => points.every(p => !insideRing(box(3.001, 2.001, 3.998, 1.998), p)))).toBe(true);
      if (kind !== 'flat') expect(roof.some(({ points }) => points.some(p => p.z > 3.2))).toBe(true);
    }
  });

  it('opens the actual upper stair well and keeps the lower treads and both furniture layouts', () => {
    const outer = box(0, 0, 12, 8),
      stairs = [{ outline: box(2, 2, 4.8, 1.2), foot: { x: 2, y: 2.6 }, head: { x: 6.8, y: 2.6 } }],
      lower = storey(outer, { stairs, furniture: [{ kind: 'bed', outline: box(8, 4, 1.6, 2.1) }] }),
      upper = storey(outer, { stairs, furniture: [{ kind: 'table', outline: box(2, 5, 1.8, 1.3) }] }),
      model = atelierModel(design([[part(outer)], [part(outer)]]), plan(lower, upper), 1),
      mesh = vertices(model),
      floor = 2.95,
      atWell = { x: 4.9, y: 2.6 };
    expect(mesh.some(v => v.x > 3 && v.x < 6 && v.y > 2.01 && v.y < 3.2 && v.z > 1 && v.z < floor)).toBe(true);
    expect(mesh.some(v => atHeight(v.x, 8) && atHeight(v.y, 4) && v.z > 0.4 && v.z < 1.5)).toBe(true);
    expect(mesh.some(v => atHeight(v.x, 2) && atHeight(v.y, 5) && v.z > floor + 0.2)).toBe(true);
    for (let i = 0; i < mesh.length; i += 3) {
      const triangle = mesh.slice(i, i + 3);
      if (triangle.every(v => atHeight(v.z, floor))) expect(insideRing(triangle, atWell)).toBe(false);
    }
  });

  it('paints open grounds without adding enclosure or a roof', () => {
    const outer = box(0, 0, 12, 8),
      d = { ...design([[part(outer)]]), role: 'open.common' },
      p = plan(storey(outer, { wall: 0, grounds: [{ kind: 'path', outline: box(1, 1, 10, 1) }] }));
    const model = atelierModel(d, p, -1);
    expect(model.bounds?.[1]).toBeCloseTo(0.185);
    expect(model.data.every(Number.isFinite)).toBe(true);
  });
});
