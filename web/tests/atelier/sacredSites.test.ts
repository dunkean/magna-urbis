import { describe, expect, it } from 'vitest';
import { example } from '../../src/v2/atelier/document';
import { area, combine, validateDesign } from '../../src/v2/atelier/geometry';
import { sacredSite } from '../../src/v2/atelier/sacredSites';
import { sheetSeeds } from '../../src/v2/atelier/sheetReview';
import type { Part } from '../../src/v2/atelier/types';

// MU opens the great hall into adjoining bodies through a shared wall
// longer than 1.4 metres. A touching vertex does not make an accessible arm.
function passage(a: Part, b: Part) {
  return a.outer.some((p, i) => {
    const q = a.outer[(i + 1) % a.outer.length];
    const axis = p.x === q.x ? 'x' : 'y';
    const along = axis === 'x' ? 'y' : 'x';
    return b.outer.some((r, j) => {
      const s = b.outer[(j + 1) % b.outer.length];
      if (p[axis] !== q[axis] || p[axis] !== r[axis] || p[axis] !== s[axis]) return false;
      const left = Math.max(Math.min(p[along], q[along]), Math.min(r[along], s[along]));
      const right = Math.min(Math.max(p[along], q[along]), Math.max(r[along], s[along]));
      return right - left > 1.4;
    });
  });
}

describe('Sacred catalogue sites', () => {
  const cases = [
    ['worship.chapel', 12, 22],
    ['worship.parish', 24, 40],
    ['worship.cathedral', 40, 72],
    ['worship.masjid', 20, 20],
    ['worship.mosque.friday', 40, 44],
    ['worship.temple', 16, 20],
    ['worship.temple.major', 28, 36],
  ] as const;
  for (const [role, w, d] of cases) {
    it(role + ' has distinct, door-connected plans and an exposed threshold', () => {
      for (const culture of ['european-organic', 'medina', 'hanseatic', 'elven']) {
        const signatures = new Set<string>();
        for (const seed of sheetSeeds) {
          const site = sacredSite(role, culture, w, d, 0.55, seed)!;
          const { levels } = validateDesign({ ...example(true), role, culture, seed, ...site });
          const parts = levels[0].parts;
          const land = combine(parts, [], 'union');
          const context = [role, culture, seed].join('/');
          expect(land, context).toHaveLength(1);
          expect(area(land[0]), context).toBeCloseTo(parts.reduce((sum, p) => sum + area(p), 0));
          const reached = new Set([parts[0]]);
          for (const part of reached)
            for (const other of parts) {
              if (!reached.has(other) && passage(part, other)) reached.add(other);
            }
          expect(reached.size, context).toBe(parts.length);
          const { x, y } = site.entrance;
          const ring = land[0].outer;
          expect(
            ring.some((a, i) => {
              const b = ring[(i + 1) % ring.length];
              return a.y === y && b.y === y && Math.min(a.x, b.x) <= x - 0.8 && Math.max(a.x, b.x) >= x + 0.8;
            }),
            context,
          ).toBe(true);
          expect(
            parts.some(p => p.program === 'nave'),
            context,
          ).toBe(true);
          if (/chapel|parish|cathedral/.test(role)) expect(parts.filter(p => p.program === 'choir')).toHaveLength(1);
          for (const p of parts) {
            expect(p.outer.every(q => Math.abs(q.x) <= w / 2 && Math.abs(q.y) <= d / 2)).toBe(true);
            expect(p.pitch === 0).toBe(p.roof === 'flat');
          }
          signatures.add([ring.length, land[0].holes.length, ...parts.map(p => p.program)].join('/'));
        }
        expect(signatures.size, culture).toBeGreaterThanOrEqual(3);
      }
    });
  }

  it('respects native specialist and non-worship recipes', () => {
    for (const role of ['worship.monastery', 'worship.synagogue', 'worship.pagoda', 'worship.kiva', 'worship.baptistery', 'commerce.inn']) {
      expect(sacredSite(role, 'medina', 30, 40, 0.55, 1)).toBeUndefined();
    }
  });

  it('crowns a Russian church with the domes of its Orthodox neighbours', () => {
    const domes = (culture: string) => sheetSeeds.some(seed => sacredSite('worship.parish', culture, 24, 40, 0.55, seed)!.levels.some(l => l.parts.some(p => p.roof === 'dome')));
    expect(domes('byzantine-greek')).toBe(true);
    expect(domes('russian-kremlin')).toBe(true);
    expect(domes('hanseatic')).toBe(false);
  });
});
