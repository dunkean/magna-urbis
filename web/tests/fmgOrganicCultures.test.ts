import { describe, expect, it } from 'vitest';
import { FMG_BASE_CULTURES, FMG_ORGANIC_CULTURES, pickMuCulture } from '../src/v2/externalCity/azgaarTables';

describe('organic FMG culture preference', () => {
  it('strongly favors unplanned morphology within the regional culture family, deterministically', () => {
    for (const base of ['English', 'French', 'German', 'Roman'] as const) {
      for (const type of ['Generic', 'Naval']) {
        const selected = Array.from({ length: 200 }, (_, i) => pickMuCulture(base, type, `organic-${i}`, { population: 3000, zone: 'temperate', relief: 'flat', coast: false })!);
        expect(selected.filter(c => FMG_ORGANIC_CULTURES.has(c)).length).toBeGreaterThanOrEqual(180);
        for (let i = 0; i < selected.length; i++) {
          expect(FMG_BASE_CULTURES[base]).toContain(selected[i]);
          expect(pickMuCulture(base, type, `organic-${i}`, { population: 3000, zone: 'temperate', relief: 'flat', coast: false })).toBe(selected[i]);
        }
      }
    }
  });
  it('keeps a 530-person hunting village away from planned grids where a regional rural form exists', () => {
    for (const base of ['English', 'French', 'German', 'Roman', 'Chinese'] as const)
      for (let i = 0; i < 30; i++) {
        for (const types of ['Hunting', ['Naval', 'Hunting']] as const) {
          const culture = pickMuCulture(base, types, `hunting-${i}`, { population: 530, zone: 'temperate', relief: 'flat', coast: false })!;
          expect(FMG_ORGANIC_CULTURES.has(culture), `${base}/${culture}`).toBe(true);
          expect(FMG_BASE_CULTURES[base]).toContain(culture);
        }
      }
  });
});
