import { describe, expect, it } from 'vitest';
import { FMG_BASE_CULTURES, FMG_CULTURE_PROFILES, pickMuCulture } from '../src/v2/externalCity/azgaarTables';

describe('primary FMG culture preference', () => {
  it('keeps configured primary cultures dominant within each family, deterministically', () => {
    for (const base of ['English', 'French', 'German', 'Roman'] as const) {
      for (const type of ['Generic', 'Naval']) {
        const selected = Array.from({ length: 200 }, (_, i) => pickMuCulture(base, type, `organic-${i}`, { population: 3000, zone: 'temperate', relief: 'flat', coast: false })!);
        expect(selected.filter(c => Object.keys(FMG_CULTURE_PROFILES[base].primary).includes(c)).length).toBeGreaterThanOrEqual(180);
        for (let i = 0; i < selected.length; i++) {
          expect(FMG_BASE_CULTURES[base]).toContain(selected[i]);
          expect(pickMuCulture(base, type, `organic-${i}`, { population: 3000, zone: 'temperate', relief: 'flat', coast: false })).toBe(selected[i]);
        }
      }
    }
  });
  it('does not reclassify Hunting villages or Naval towns outside their configured family', () => {
    for (const base of ['English', 'French', 'German', 'Roman', 'Chinese'] as const)
      for (let i = 0; i < 30; i++) {
        for (const types of ['Hunting', ['Naval', 'Hunting']] as const) {
          const culture = pickMuCulture(base, types, `hunting-${i}`, { population: 530, zone: 'temperate', relief: 'flat', coast: false })!;
          expect(culture).toBe(pickMuCulture(base, 'Generic', `hunting-${i}`, { population: 530, zone: 'temperate', relief: 'flat', coast: false }));
          expect(FMG_BASE_CULTURES[base]).toContain(culture);
        }
      }
  });
});
