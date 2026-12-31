import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { highRise, highRiseFloors, towers } from '../../src/v2/atelier/highRise';
import { sheetSeeds } from '../../src/v2/atelier/sheetReview';
import { validateDesign } from '../../src/v2/atelier/geometry';
import { accessGraph, accessIssues } from '../../src/v2/atelier/accessGraph';
import { variantsFor } from '../../src/v2/atelier/variants';

function building(seed: number, variant = 'auto', culture = 'cyberpunk') {
  return validateDesign({ version: 1, role: 'commerce.skyscraper', culture, variant, name: 'Tower', seed, ...highRise(variant, culture, 34, 40, 0.55, seed) });
}
describe('Office towers', () => {
  beforeEach(() => vi.stubEnv('VITE_ATELIER_PILOT', '1'));
  afterEach(() => vi.unstubAllEnvs());
  it('uses the five profiles across the same sheet and exposes every one as a preset', () => {
    const options = variantsFor('commerce.skyscraper', 'cyberpunk').map(x => x.id);
    for (const key of Object.keys(towers)) expect(options).toContain(key);
    const profiles = sheetSeeds.map(seed => {
      const d = building(seed);
      const outline = d.levels.at(-1)!.parts[0].outer;
      expect(outline).toEqual(building(seed).levels.at(-1)!.parts[0].outer);
      return JSON.stringify(outline);
    });
    expect(new Set(profiles).size).toBe(5);
  });
  for (const variant of Object.keys(towers))
    it(variant + ' has a served WC on each landing', () => {
      const d = building(631, variant);
      expect(d.levels.length).toBeGreaterThan(20);
      const plans = highRiseFloors(d)!;
      expect(plans).toHaveLength(d.levels.length);
      const nodes = accessGraph(plans);
      for (const [i, s] of plans.entries()) {
        expect(s.rooms.filter(r => r.kind === 'privy')).toHaveLength(1);
        expect(s.rooms.find(r => r.kind === 'privy')!.area).toBeCloseTo(6.9);
        expect(s.rooms.some(r => r.purpose === 'office')).toBe(true);
        expect(nodes[i].every(n => n.reachable)).toBe(true);
        expect(accessIssues(nodes[i])).toEqual({ indirect: [], privateStairs: [], disconnected: [] });
      }
    });
});
