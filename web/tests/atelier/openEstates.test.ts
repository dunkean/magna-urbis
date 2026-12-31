import { describe, expect, it } from 'vitest';
import { example } from '../../src/v2/atelier/document';
import { area, combine, validateDesign } from '../../src/v2/atelier/geometry';
import { nativeCourt, openEstate } from '../../src/v2/atelier/openEstates';
import { footprint } from '../../src/v2/atelier/planFootprint';
import { sheetSeeds } from '../../src/v2/atelier/sheetReview';

const courts = ['civic.stadium', 'civic.ballcourt', 'civic.stepwell', 'commerce.maidan'];
const roles = [
  ...courts,
  'civic.arch',
  'civic.monument',
  'civic.moot-tree',
  'civic.war-pit',
  'craft.kiln',
  'craft.ropewalk',
  'lore.necropolis',
  'paddock',
  'worship.grove',
  'worship.huaca',
  'worship.precinct',
  'worship.pyramid-precinct',
  'worship.stupa',
  'worship.ushnu',
  'worship.wayside',
  'worship.ziggurat',
];

describe('Open estates', () => {
  for (const role of roles) {
    it(role + ' varies actual equipment grounds without overlaps', () => {
      for (const culture of ['european-organic', 'medina', 'elven']) {
        const signatures = new Set<string>();
        const counts = new Set<number>();
        for (const seed of sheetSeeds) {
          const site = openEstate(role, culture, 22, 28, 0.55, seed)!;
          const ground = validateDesign({ ...example(true), role, culture, seed, ...site }).levels[0];
          const parts = ground.parts;
          expect(parts.every(p => p.roof === 'none' && p.outer.every(q => Math.abs(q.x) <= 11 && Math.abs(q.y) <= 14))).toBe(true);
          const net = combine(parts, [], 'union').reduce((n, p) => n + area(p), 0);
          expect(net).toBeCloseTo(
            parts.reduce((n, p) => n + area(p), 0),
            4,
          );
          if (courts.includes(role)) expect(nativeCourt(role, footprint(ground))).toBe(true);
          counts.add(parts.length);
          signatures.add(
            parts
              .map(p => [p.outer.length, p.holes.length].join('/'))
              .sort()
              .join(','),
          );
        }
        expect(signatures.size, culture).toBeGreaterThanOrEqual(3);
        expect(counts.size, culture).toBeGreaterThanOrEqual(3);
      }
    });
  }

  it('only lets the worker pave an exact filled court, never an edited opening', () => {
    const ground = openEstate('civic.stadium', 'medina', 68, 88, 0.6, 32)!.levels[0];
    expect(nativeCourt('civic.stadium', footprint(ground))).toBe(true);
    ground.parts.at(-1)!.outer.forEach(p => {
      p.x *= 0.85;
    });
    expect(nativeCourt('civic.stadium', footprint(ground))).toBe(false);
    ground.parts.pop();
    expect(nativeCourt('civic.stadium', footprint(ground))).toBe(false);
  });

  it('keeps already varied native sites and buildings on their own path', () => {
    for (const role of ['civic.arena', 'well', 'craft.shipyard', 'commerce.caravanserai']) {
      expect(openEstate(role, 'medina', 24, 32, 0.55, 17)).toBeUndefined();
    }
  });
});
