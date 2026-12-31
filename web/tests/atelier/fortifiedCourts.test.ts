import { expect, it } from 'vitest';
import { distToRing } from '../../src/gen/geo/poly';
import { example } from '../../src/v2/atelier/document';
import { validateDesign } from '../../src/v2/atelier/geometry';
import { townDesign } from '../../src/v2/atelier/massing';
import { footprint } from '../../src/v2/atelier/planFootprint';
import { CASTLE } from '../../src/v2/standaloneCastle';

it('joins the catalogue fortifications at real seams and keeps an exterior gateway', async () => {
  const plans = new Set<string>();
  const base = example(true);
  for (const [role, variant] of [
    [CASTLE, CASTLE],
    ['defence.fortress', 'fort.bailey'],
  ]) {
    for (const [index, culture] of ['european-organic', 'medina', 'elven'].entries()) {
      const design = validateDesign(await townDesign({ ...base, role, culture, seed: index }, 36, 36, variant, 0.8, { catalogue: true }));
      const [ground] = design.levels;
      const { land, bodies, programs } = footprint(ground);
      expect(land).toHaveLength(1);
      expect(bodies).toHaveLength(ground.parts.length);
      expect(distToRing(land[0].outer, design.entrance!)).toBeLessThan(0.002);
      const gates = ground.parts.filter(p => p.program === 'gate');
      expect(gates.some(p => distToRing(p.outer, design.entrance!) < 0.002)).toBe(true);
      expect(land[0].holes).toHaveLength(gates.length);
      expect(design.levels.at(-1)?.parts.map(p => p.program)).toEqual(['keep']);
      for (const level of design.levels.slice(1)) expect(footprint(level).bodies).toHaveLength(level.parts.length);
      plans.add([bodies.length, gates.length, programs.filter(p => p === 'tower').length].join('/'));
    }
  }
  expect(plans.size).toBeGreaterThan(1);
});
