import { describe, expect, it } from 'vitest';
import { distToRing } from '../../src/gen/geo/poly';
import { example } from '../../src/v2/atelier/document';
import { validateDesign } from '../../src/v2/atelier/geometry';
import { footprint, size, clip } from '../../src/v2/atelier/planFootprint';
import { sheetSeeds } from '../../src/v2/atelier/sheetReview';
import { stronghold } from '../../src/v2/atelier/stronghold';
import { recommendedLot } from '../../src/v2/atelier/variants';

describe('automatic strongholds', () => {
  it('leaves compact keeps and unrelated buildings to the ordinary plot generator', () => {
    for (const role of ['garrison_keep', 'defence.keep', 'defence.tower', 'elite.palace']) {
      expect(stronghold(role, 'medina', 56, 70, 0.6, 1)).toBeUndefined();
    }
    expect(stronghold('defence.fort', 'medina', 31, 35, 0.6, 1)).toBeUndefined();
  });

  it('joins real ranges at every level and puts a gate between the street and every ward', () => {
    const role = 'defence.castle.european';
    const base = example(true);
    for (const culture of ['european-organic', 'medina', 'elven']) {
      const plans = new Set<string>();
      const [width, depth] = recommendedLot(role, culture);
      for (const seed of sheetSeeds) {
        const castle = stronghold(role, culture, width, depth, 0.55, seed)!;
        const design = validateDesign({ ...base, role, culture, seed, ...castle });
        const ground = design.levels[0];
        const { land, programs } = footprint(ground);
        const gates = ground.parts.filter(p => p.program === 'gate');
        expect(programs).toContain('keep');
        expect(gates.some(g => distToRing(g.outer, castle.entrance) < 0.002)).toBe(true);
        expect(distToRing(land[0].outer, castle.entrance)).toBeLessThan(0.002);
        expect(land[0].holes).toHaveLength(gates.length);
        for (const ward of land[0].holes) {
          expect(gates.some(g => g.outer.some(p => distToRing(ward, p) < 0.002))).toBe(true);
        }
        for (const [i, level] of design.levels.entries()) {
          const map = footprint(level);
          if (!i) expect(map.land).toHaveLength(1);
          // Independent turret floors are served vertically, with no aerial
          // corridor to the keep. A separate island needs a full support.
          if (i)
            for (const island of map.land) {
              expect(size(clip([island], footprint(design.levels[i - 1]).land, 'difference'))).toBeLessThan(0.001);
            }
          expect(map.bodies).toHaveLength(level.parts.length);
          expect(size(map.land)).toBeCloseTo(size(level.parts), 6);
          expect(map.bodies.flat().every(p => Math.abs(p.x) <= width / 2 && Math.abs(p.y) <= depth / 2)).toBe(true);
          if (i) {
            const supports = new Set(design.levels[i - 1].parts.map(p => JSON.stringify(p.outer)));
            expect(level.parts.every(p => supports.has(JSON.stringify(p.outer)))).toBe(true);
          }
        }
        plans.add([ground.parts.length, gates.length, programs.filter(p => p === 'tower').length, programs.filter(p => p === 'rampart').length].join('/'));
      }
      expect(plans.size).toBeGreaterThan(1);
    }
  });

  it('uses the gun fort trace for a modern garrison and keeps its salients low', () => {
    const castle = stronghold('defence.fort', 'industrial-victorian', 70, 70, 0.7, 42)!;
    const batteries = castle.levels[0].parts.filter(p => p.program === 'tower');
    expect(batteries).toHaveLength(4);
    expect(batteries.every(p => p.outer.length === 6 && p.roof === 'flat')).toBe(true);
    expect(castle.levels).toHaveLength(2);
  });
});
