import { expect, it } from 'vitest';
import mapping from '../src/v2/externalCity/fmgCultureMapping.json';
import { FMG_NAME_BASES, FMG_BASE_CULTURES, FMG_CULTURE_PROFILES } from '../src/v2/externalCity/azgaarTables';
import { CULTURES } from '../src/gen/options';

it('keeps the editable FMG mapping connected to valid source families, MU cultures and density bands', () => {
  const cultures = new Set<string>(CULTURES);
  const bases = new Set<string>(FMG_NAME_BASES);
  expect(Object.keys(mapping.profiles).sort()).toEqual([...bases].sort());
  for (const base of [...Object.values(mapping.cultureNames), ...Object.values(mapping.baseAliases)]) expect(bases.has(base), base).toBe(true);
  for (const id of [...Object.values(FMG_BASE_CULTURES).flat(), mapping.nomadic.default, ...Object.values(mapping.nomadic.byClimate), ...mapping.tribalCultures, ...mapping.disabledCultures]) expect(cultures.has(id), id).toBe(true);
  expect(mapping.biomes).toHaveLength(13);
  expect(mapping.selection.rareChance).toBeGreaterThanOrEqual(0);
  expect(mapping.selection.rareChance).toBeLessThanOrEqual(1);
  expect(bases.has(mapping.selection.unknownProfile)).toBe(true);
  for (const profile of Object.values(FMG_CULTURE_PROFILES)) {
    if (profile.rareChance !== undefined) {
      expect(profile.rareChance).toBeGreaterThanOrEqual(0);
      expect(profile.rareChance).toBeLessThanOrEqual(1);
    }
    for (const weights of [profile.primary, profile.smallPrimary ?? {}, ...Object.values(profile.primaryByClimate ?? {})]) {
      for (const weight of Object.values(weights)) expect(Number.isFinite(weight) && weight >= 0).toBe(true);
      if (Object.keys(weights).length) expect(Object.values(weights).some(weight => weight > 0)).toBe(true);
    }
  }
  expect(mapping.density.smallTownMinimum).toBe(0.4);
  expect(mapping.density.otherTownMinimum).toBe(0.8);
  expect(mapping.density.smallTownMinimum).toBeLessThan(mapping.density.smallTownMaximum);
  expect(mapping.density.smallTownMaximum).toBeLessThanOrEqual(mapping.density.otherTownMaximum);
});
