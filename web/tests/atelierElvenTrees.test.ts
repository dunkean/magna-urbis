import { describe, expect, it } from 'vitest';
import { atelierModel } from '../src/v2/atelier/scene';
import type { RoofRange } from '../src/v2/atelier/pickVolume';
import type { Design, InteriorPlan, PlanStorey } from '../src/v2/atelier/types';
import { STRIDE } from '../src/v2/interiors/model';

const outer = [{ x: 10, y: 8 }, { x: 22, y: 8 }, { x: 22, y: 16 }, { x: 10, y: 16 }];
const design: Design = {
  version: 1, name: 'Arbour', role: 'dwelling.house', culture: 'elven', seed: 12, entrance: { x: 16, y: 16 },
  levels: [{ id: 'ground', height: 3, seed: 1, windows: 'auto', parts: [{ id: 'hall', roof: 'hip', outer, holes: [], pitch: 30, turn: 0 }] }],
};
const empty: InteriorPlan = { recipe: 'house', storeys: [], attic: false, fallback: 0, faults: [] };
const hall: PlanStorey = {
  rooms: [{ kind: 'hall', body: 0, outline: outer, area: 96 }],
  doors: [{ at: design.entrance!, front: true, rooms: [0, null], along: { x: 1, y: 0 }, width: 1.4 }],
  windows: [], stairs: [], hearths: [],
};

function preview(d = design, plan = empty, cut = -1) {
  const ranges: RoofRange[] = [];
  const model = atelierModel(d, plan, cut, undefined, ranges);
  return { model, trees: model.data.subarray(ranges.at(-1)!.end) };
}

describe('Elven trees in the atelier', () => {
  it('uses the same rooted, branching canopy for a thumbnail and a laid-out building', () => {
    const { model, trees } = preview();
    expect(trees.length).toBeGreaterThan(0);
    expect(trees.length % (3 * STRIDE)).toBe(0);
    expect(trees.every(Number.isFinite)).toBe(true);
    expect(trees).toEqual(preview(design, { ...empty, storeys: [hall] }).trees);
    const points = Array.from({ length: trees.length / STRIDE }, (_, i) => {
      const k = i * STRIDE;
      return { x: trees[k], y: trees[k + 2], z: trees[k + 1], leaf: trees[k + 7] > trees[k + 6] };
    });
    const roots = points.filter(p => p.z === 0);
    expect(roots.some(p => p.x < -6)).toBe(true);
    expect(roots.some(p => p.x > 6)).toBe(true);
    expect(points.some(p => p.leaf && p.z > 5)).toBe(true);
    expect(points.some(p => !p.leaf && p.z > 4)).toBe(true);
    expect(points.every(p => Math.hypot(p.x, p.y) <= model.radius + 1e-4 && p.z <= model.bounds![1])).toBe(true);
    expect(points.every(p => p.z > 2.2 || Math.hypot(p.x, p.y - 4) > 1.4)).toBe(true);
  });

  it('moves roots away from a second exterior door and leaves both approaches clear', () => {
    const door = { ...hall.doors[0], at: { x: 10, y: 9 }, front: false, along: { x: 0, y: 1 } };
    const { trees } = preview(design, { ...empty, storeys: [{ ...hall, doors: [...hall.doors, door] }] });
    expect(trees.length).toBeGreaterThan(0);
    for (let k = 0; k < trees.length; k += STRIDE) {
      if (trees[k + 1] > 2.2) continue;
      expect(Math.hypot(trees[k] + 6, trees[k + 2] + 3)).toBeGreaterThan(1.4);
    }
  });

  it('leaves cutaways, open grounds and other cultures free of tree geometry', () => {
    expect(preview(design, empty, 0).trees.length).toBe(0);
    expect(preview({ ...design, culture: 'dwarven' }).trees.length).toBe(0);
    expect(preview(design, { ...empty, storeys: [{ ...hall, rooms: [], wall: 0 }] }).trees.length).toBe(0);
  });
});
