import { expect, it } from 'vitest';
import { distToRing } from '../../src/gen/geo/poly';
import { footprint, size } from '../../src/v2/atelier/planFootprint';
import { ruralEstate } from '../../src/v2/atelier/ruralEstates';
import { sheetSeeds } from '../../src/v2/atelier/sheetReview';
import { recommendedLot } from '../../src/v2/atelier/variants';

const roles = [
  'worship.baptistery',
  'cistern_house',
  'dovecote',
  'funerary',
  'ger',
  'goat_shelter',
  'llama_shelter',
  'longhouse',
  'marabout_tomb',
  'minaret',
  'mortuary_house',
  'civic.habitat-dome.ward',
  'ossuary',
  'pigeon-tower',
  'pit-house',
  'reindeer_shelter',
  'housing.tower',
  'roundhouse',
  'rural.dovecote',
  'rural.tomb',
  'rural.windmill',
  'silo',
  'veterinary_shelter',
  'civic.water-tower',
  'wind_gristmill',
  'yak_shelter',
  'housing.slab',
];

it.each(['european-organic', 'medina', 'elven'])('keeps the rural repertoire connected on the %s review lots', culture => {
  for (const role of roles) {
    const [w, d] = recommendedLot(role, culture);
    const plans = new Set<string>();
    for (const seed of sheetSeeds) {
      const { levels, entrance } = ruralEstate(role, culture, w, d, 0.55, seed)!;
      const ground = footprint(levels[0]);
      expect(ground.land, role).toHaveLength(1);
      expect(distToRing(ground.land[0].outer, entrance), role).toBeLessThan(0.002);
      expect(size(ground.land), role).toBeCloseTo(size(levels[0].parts), 6);
      expect(
        ground.bodies.flat().every(p => Math.abs(p.x) <= w / 2 && Math.abs(p.y) <= d / 2),
        role,
      ).toBe(true);
      for (const l of levels.slice(1)) {
        expect(l.parts, role).toHaveLength(1);
        expect(l.parts[0].outer).toEqual(levels[0].parts[0].outer);
      }
      plans.add(
        levels
          .map(l =>
            l.parts
              .map(p => p.outer.length)
              .sort()
              .join(','),
          )
          .join('|'),
      );
    }
    expect(plans.size, role).toBeGreaterThanOrEqual(3);
  }
});

it('does not replace general town or open site recipes', () => {
  for (const role of ['dwelling.house', 'defence.tower', 'well', 'worship.parish', 'commerce.stable']) {
    expect(ruralEstate(role, 'medina', 20, 25, 0.5, 1)).toBeUndefined();
  }
});
