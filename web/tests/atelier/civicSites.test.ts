import { describe, expect, it } from 'vitest';
import { bbox } from '../../src/gen/core/geom';
import { civicSite } from '../../src/v2/atelier/civicSites';
import { example } from '../../src/v2/atelier/document';
import { area, combine, validateDesign } from '../../src/v2/atelier/geometry';
import { sheetSeeds } from '../../src/v2/atelier/sheetReview';
import type { Part } from '../../src/v2/atelier/types';

// Compare the relative order of facades and party walls, not dimensions,
// north/south scaling, roof finishes, number of beds or ephemeral part ids.
function arrangement(parts: Part[]) {
  const ranges = parts.map(p => bbox(p.outer));
  const order = (axis: [number, number][]) => {
    const positions = [...new Set(axis.flat())].sort((a, b) => a - b);
    return axis.map(pair => pair.map(value => positions.indexOf(value)));
  };
  const ys = order(ranges.map(b => [b.minY, b.maxY]));
  const view = (mirror: boolean) => {
    const xs = order(ranges.map(b => (mirror ? [-b.maxX, -b.minX] : [b.minX, b.maxX])));
    return xs
      .map((x, i) => [...x, ...ys[i]].join(','))
      .sort()
      .join('/');
  };
  return [view(false), view(true)].sort()[0];
}

describe('Civic plots and covered markets', () => {
  it('leaves caravansaries, open sites and specialist native types alone', () => {
    for (const role of ['commerce.caravanserai', 'commerce.funduq', 'caravanserai', 'commerce.tianguis', 'civic.forum', 'rural.ferry', 'wooden_pier', 'craft.shipyard', 'well', 'dwelling', 'commerce.mall']) {
      expect(civicSite(role, 'medina', 26, 30, 0.55, 1), role).toBeUndefined();
    }
  });

  for (const role of ['defence.arsenal', 'civic.bathhouse', 'commerce.exchange', 'commerce.market', 'civic.harbour', 'commerce.warehouse', 'commerce.inn']) {
    it(role + ' has distinct plans on the review sheet and connected ranges', () => {
      for (const culture of ['european-organic', 'medina', 'hanseatic', 'elven']) {
        const plans = new Set<string>();
        for (const seed of sheetSeeds) {
          const site = civicSite(role, culture, 26, 30, 0.55, seed)!;
          const { levels } = validateDesign({ ...example(true), role, culture, seed, ...site });
          const main = levels.map(l => l.parts.filter(p => !p.annexUse));
          plans.add(arrangement(main[0]));
          for (const [i, parts] of main.entries()) {
            const land = combine(parts, [], 'union');
            expect(land).toHaveLength(1);
            expect(area(land[0])).toBeCloseTo(parts.reduce((sum, p) => sum + area(p), 0));
            if (i) expect(combine(parts, main[i - 1], 'difference')).toHaveLength(0);
            else {
              const { x, y } = site.entrance;
              const ring = land[0].outer;
              expect(
                ring.some((a, j) => {
                  const b = ring[(j + 1) % ring.length];
                  return a.y === y && b.y === y && Math.min(a.x, b.x) + 0.8 <= x && Math.max(a.x, b.x) - 0.8 >= x;
                }),
                [role, culture, seed].join('/'),
              ).toBe(true);
            }
          }
          for (const p of levels.flatMap(l => l.parts)) {
            expect(p.outer.every(q => Math.abs(q.x) <= 13 && Math.abs(q.y) <= 15)).toBe(true);
            expect(p.pitch === 0).toBe(p.roof === 'flat');
          }
          if (role === 'commerce.inn') {
            expect(levels.length).toBeGreaterThan(1);
            expect(levels[0].parts.map(p => p.annexUse)).toContain('stable');
            expect(combine(levels[0].parts, [], 'union')).toHaveLength(3);
          }
          if (role === 'civic.bathhouse') {
            expect(levels).toHaveLength(1);
            expect(main[0].some(p => p.roof === 'dome' || p.roof === 'barrel')).toBe(true);
          }
        }
        expect(plans.size, culture).toBe(sheetSeeds.length);
      }
    });
  }

  it('scales the harbour office to a narrow waterfront without losing the lookout', () => {
    const draw = (wealth: number) => civicSite('civic.harbour', 'hanseatic', 10, 16, wealth, 14)!;
    const site = draw(0.65);
    const parts = site.levels.flatMap(l => l.parts);
    expect(parts.some(p => p.roof === 'pyramid' && p.extra)).toBe(true);
    expect(parts.every(p => p.outer.every(q => Math.abs(q.x) <= 5 && Math.abs(q.y) <= 8))).toBe(true);
    expect(site.levels.map(l => l.parts.map(p => p.outer))).toEqual(draw(0.65).levels.map(l => l.parts.map(p => p.outer)));
    expect(draw(0).levels[0].height).toBeLessThan(draw(1).levels[0].height);
  });
});
