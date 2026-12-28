import { describe, it, expect } from 'vitest';
import { rectangle, area, combine } from '../src/v2/atelier/geometry';
import { part } from '../src/v2/atelier/document';
import { drawSurface } from '../src/v2/atelier/surfaces';
import { wallsOf } from '../src/v2/interiors/walls';
import { atelierModel } from '../src/v2/atelier/scene';
import { STRIDE } from '../src/v2/interiors/model';
import type { Design, InteriorPlan, PlanStorey } from '../src/v2/atelier/types';
const rect = (x: number, y: number, w: number, h: number) => rectangle({ x, y }, { x: x + w, y: y + h });
describe('workshop editing', () => {
  it('unites all overlapping volumes including an unselected wing, without editing a detached building', () => {
    const a = part(rect(0, 0, 4, 4)),
      b = part(rect(6, 0, 4, 4)),
      other = part(rect(20, 0, 4, 4));
    const result = drawSurface([a, b, other], rect(3, 0, 4, 2), 'union', b.id)!;
    expect(result.parts).toHaveLength(2);
    expect(result.parts).toContain(other);
    expect(result.selected).toBe(b.id);
    expect(area(result.parts.find(p => p.id === b.id)!)).toBeCloseTo(36);
  });
  it('keeps an independent wing and no overlapping floor when overlaying', () => {
    const result = drawSurface([part(rect(0, 0, 4, 4))], rect(3, 0, 4, 2), 'overlay')!;
    expect(result.parts).toHaveLength(2);
    expect(combine(result.parts.slice(0, 1), result.parts.slice(1), 'intersection')).toEqual([]);
    expect(result.parts.reduce((n, p) => n + area(p), 0)).toBeCloseTo(22);
  });
  it('cuts the same wall bands as the map and applies interior finishes to vertical faces', () => {
    const shape = rect(0, 0, 8, 6);
    const s: PlanStorey = { rooms: [{ outline: shape.outer, kind: 'hall', area: 48, body: 0 }], doors: [], windows: [], stairs: [], hearths: [], wall: 0.55, partition: 0.24, looseWalls: [{ a: { x: 1, y: 3 }, b: { x: 4, y: 3 } }] };
    const d: Design = { name: 'House', version: 1, seed: 3, culture: 'european-organic', role: 'dwelling.house', levels: [{ id: 'one', parts: [part(shape)], seed: 0, height: 3, windows: 'auto', innerMaterial: 'brick' }] };
    const plan: InteriorPlan = { recipe: 'house', attic: false, storeys: [s], fallback: 0, faults: [] };
    const walls = wallsOf(s);
    expect(walls.filter(w => w.outer).map(w => w.thick)).toEqual([0.55, 0.55, 0.55, 0.55]);
    expect(walls.find(w => w.loose)?.thick).toBe(0.24);
    const model = atelierModel(d, plan, 0);
    const edges = Array.from({ length: model.count }, (_, i) => i * STRIDE)
      .filter(i => model.data[i + 11] === 14)
      .map(i => model.data[i + 2] + model.centre.y);
    for (const y of [0.55, 2.88, 3.12, 5.45]) expect(edges.some(v => Math.abs(v - y) < 0.001)).toBe(true);
  });
});
