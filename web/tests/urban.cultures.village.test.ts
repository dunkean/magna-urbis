import { describe, it } from 'vitest';
import { cultureRuns, generateCase, expectInvariants } from './cultureCases';

// URBAN_GEOMETRY.md §6 invariants on every culture preset and mix, size 'village', seeds 1–4.
describe('culture invariants — village', () => {
  for (const [c, seed] of cultureRuns('village')) {
    it(`${c.label} seed ${seed}`, () => expectInvariants(generateCase(c, 'village', seed)));
  }
});
