import { describe, it } from 'vitest';
import { cultureRuns, generateCase, expectInvariants, expectSignature } from './cultureCases';

// URBAN_GEOMETRY.md §6 invariants and the plan signatures of every culture preset and mix, size 'city', seeds 1–4.
describe('culture invariants — city', () => {
  for (const [c, seed] of cultureRuns('city')) {
    it(`${c.label} seed ${seed}`, () => {
      const w = generateCase(c, 'city', seed);
      expectInvariants(w);
      expectSignature(c, w);
    });
  }
});
