import { describe, it } from 'vitest';
import { cultureRuns, generateCase, expectInvariants, expectSignature } from './cultureCases';

// URBAN_GEOMETRY.md §6 invariants and the plan signatures of every culture preset and mix, size 'town', seeds 1–4.
describe('culture invariants — town', () => {
  for (const [c, seed] of cultureRuns('town')) {
    it(`${c.label} seed ${seed}`, () => {
      const w = generateCase(c, 'town', seed);
      expectInvariants(w);
      expectSignature(c, w);
    });
  }
});
