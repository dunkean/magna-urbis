import { describe, expect, it } from 'vitest';
import { cottage } from '../../src/v2/atelier/cottages';
import { example } from '../../src/v2/atelier/document';
import { area, combine, validateDesign } from '../../src/v2/atelier/geometry';
import { sheetSeeds } from '../../src/v2/atelier/sheetReview';

describe('Small residential plots', () => {
  it('leaves other roles, native round homes and out-of-range plots alone', () => {
    for (const role of ['dwelling.farm', 'commerce.inn', 'ger', 'roundhouse', 'dwelling.mansion']) {
      expect(cottage(role, 'elven', 12, 18, 0.55, 1)).toBeUndefined();
    }
    for (const [w, d] of [
      [7, 18],
      [12, 9],
      [19, 18],
      [12, 25],
    ]) {
      expect(cottage('dwelling', 'medina', w, d, 0.55, 1)).toBeUndefined();
    }
  });

  for (const culture of ['european-organic', 'medina', 'hanseatic', 'elven']) {
    it(culture + ' varies actual floor outlines on a 12 by 18 metre lot', () => {
      const outlines = new Set<string>();
      for (const seed of sheetSeeds) {
        const site = cottage('dwelling', culture, 12, 18, 0.55, seed)!;
        const { levels } = validateDesign({ ...example(true), role: 'dwelling', culture, seed, ...site });
        const ground = combine(levels[0].parts, [], 'union');
        const { x, y } = site.entrance;
        const ring = ground[0].outer;
        expect(
          ring.some((a, i) => {
            const b = ring[(i + 1) % ring.length];
            return a.y === y && b.y === y && Math.min(a.x, b.x) + 0.8 <= x && x <= Math.max(a.x, b.x) - 0.8;
          }),
        ).toBe(true);
        outlines.add([ring.length, levels[0].parts.length].join('/'));
        if (culture === 'elven') expect(ring.length).toBeGreaterThan(4);
        for (const [i, storey] of levels.entries()) {
          const occupied = combine(storey.parts, [], 'union');
          expect(occupied).toHaveLength(1);
          expect(area(occupied[0])).toBeCloseTo(storey.parts.reduce((sum, p) => sum + area(p), 0));
          if (i) expect(combine(storey.parts, levels[i - 1].parts, 'difference')).toHaveLength(0);
          for (const p of storey.parts) {
            expect(p.outer.every(q => Math.abs(q.x) <= 6 && Math.abs(q.y) <= 9)).toBe(true);
            expect(p.pitch === 0).toBe(culture === 'medina');
            expect(p.roof === 'flat').toBe(culture === 'medina');
          }
        }
      }
      expect(outlines.size).toBeGreaterThan(1);
    });
  }

  it('keeps minimum-size huts low and repeats geometry without sharing editable ids', () => {
    const make = () => cottage('shepherd_hut', 'elven', 8, 10, 0.2, 46)!;
    const a = make(),
      b = make();
    expect(a.levels).toHaveLength(1);
    expect(a.levels[0].parts.map(p => p.outer)).toEqual(b.levels[0].parts.map(p => p.outer));
    expect(a.levels[0].parts[0].id).not.toBe(b.levels[0].parts[0].id);
    expect(a.levels[0].parts.flatMap(p => p.outer).every(p => Math.abs(p.x) <= 4 && Math.abs(p.y) <= 5)).toBe(true);
  });
});
