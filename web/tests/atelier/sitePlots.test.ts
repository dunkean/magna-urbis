import { describe, expect, it } from 'vitest';
import { example } from '../../src/v2/atelier/document';
import { area, combine, validateDesign } from '../../src/v2/atelier/geometry';
import { millSite, workingMill } from '../../src/v2/atelier/millSites';
import { ceremonial } from '../../src/v2/atelier/ceremonial';
import { serviceEstate, serviceFloors } from '../../src/v2/atelier/serviceEstates';
import type { PlanStorey } from '../../src/v2/atelier/types';
import { disposition, plantPlots, sitePlots } from '../../src/v2/atelier/sitePlots';
import { sheetSeeds, sheetRoles } from '../../src/v2/atelier/sheetReview';
import { variantsFor } from '../../src/v2/atelier/variants';

describe('Catalogue arrangements on one fixed plot', () => {
  for (const role of [
    'boat_gristmill',
    'animal_gristmill',
    'rural.watermill',
    'funerary.mausoleum',
    'charcoal',
    'charcoal_clamp',
    'chinampa',
    'garden',
    'open.cemetery',
    'open.common',
    'funerary.mausoleum.ruin',
    'worship.monastery',
    'public_latrine',
    'monastic_dormitory',
    'tailor_shop',
    'civic.townhall',
  ]) {
    it(role + ' has different structural profiles without overlaps', () => {
      for (const culture of ['european-organic', 'medina', 'elven']) {
        const signatures = new Set<string>();
        const args = (seed: number) => [role, culture, 38, 42, 0.55, seed] as const;
        expect(new Set(sheetSeeds.map(seed => disposition(role, culture, seed))).size).toBe(5);
        for (const seed of sheetSeeds) {
          const site =
            sitePlots(...args(seed), 'auto') ??
            millSite(...args(seed), 'auto') ??
            serviceEstate(...args(seed)) ??
            ceremonial(...args(seed));
          const design = validateDesign({ ...example(true), role, culture, seed, variant: 'auto', ...site });
          const ground = design.levels[0].parts;
          const union = combine(ground, [], 'union');
          expect(union.reduce((sum, p) => sum + area(p), 0)).toBeCloseTo(
            ground.reduce((sum, p) => sum + area(p), 0),
            4,
          );
          expect(ground.every(p => p.outer.every(q => Math.abs(q.x) <= 19 && Math.abs(q.y) <= 21))).toBe(true);
          signatures.add(JSON.stringify(ground.map(p => [p.outer.length, p.roof]).sort()));
          if (role === 'boat_gristmill' || role === 'rural.watermill') expect(workingMill(design)!.faces.length).toBeGreaterThan(50);
          if (role === 'animal_gristmill') expect(workingMill(design)).toBeUndefined();
          if (role === 'public_latrine' || role === 'worship.monastery') {
            const plan = serviceFloors(design)!;
            expect(plan).toHaveLength(design.levels.length);
            if (role === 'public_latrine') {
              const floor = plan[0];
              const privy = floor.rooms.findIndex(r => r.kind === 'privy');
              expect(privy).toBeGreaterThan(0);
              expect(floor.doors.filter(d => d.rooms.includes(privy))).toHaveLength(1);
            }
          }
        }
        expect(signatures.size, culture).toBeGreaterThanOrEqual(3);
      }
    });
  }
  it('separates formal walks, food gardens and irrigated crops', () => {
    for (const role of ['garden', 'open.garden', 'chinampa', 'cemetery']) {
      const site = sitePlots(role, 'medina', 20, 24, 0.6, 631, 'auto')!;
      const ground: PlanStorey = {
        rooms: site.levels[0].parts.map((p, body) => ({ kind: 'ground', body, outline: p.outer, area: area(p) })),
        doors: [],
        windows: [],
        stairs: [],
        hearths: [],
      };
      const design = { ...example(true), variant: 'auto', culture: 'medina', role, ...site };
      plantPlots(design, ground);
      const kinds = new Set(ground.furniture?.map(f => f.kind));
      if (role === 'open.garden') {
        expect(kinds.has('tree')).toBe(true);
        expect(kinds.has('bench')).toBe(true);
      }
      if (role === 'garden' || role === 'chinampa') expect(kinds.has('crop')).toBe(true);
      expect(kinds.has('pool')).toBe(role === 'open.garden' || role === 'chinampa');
      expect(kinds.has('grave')).toBe(role === 'cemetery');
    }
  });
  it('keeps named variants and recognises the former labels', () => {
    for (const [role, prefix] of [
      ['chinampa', 'plot.'],
      ['boat_gristmill', 'mill.'],
    ]) {
      expect(variantsFor(role, 'medina').filter(v => v.id.startsWith(prefix))).toHaveLength(5);
    }
    expect(sheetRoles(['common'], { common: 'Terrain communal' }, new Set(), 'Commons', 'all', new Map())).toEqual(['common']);
  });
});
