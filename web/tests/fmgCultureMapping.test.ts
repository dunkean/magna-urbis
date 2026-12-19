import { expect, it } from 'vitest';
import mapping from '../src/v2/externalCity/fmgCultureMapping.json';
import { FMG_NAME_BASES, FMG_BASE_CULTURES, FMG_CULTURE_PROFILES, fmgBaseOf, resolveFmgNameBase } from '../src/v2/externalCity/azgaarTables';
import { parseAzgaarBurg } from '../src/v2/externalCity/azgaar';
import { CULTURES } from '../src/gen/options';

it('keeps the editable FMG mapping connected to valid source families, MU cultures and the density range', () => {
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
  expect(mapping.density.smallTownBelow).toBe(2000);
  expect(mapping.density.minimum).toBe(0.7);
  expect(mapping.density.maximum).toBe(1);
});

it('keeps new FMG name bases distinct from legacy numeric indices and culture labels', () => {
  expect(fmgBaseOf(22)).toBe('Celtic');
  expect(fmgBaseOf('33')).toBe('Elven');
  expect(fmgBaseOf(52)).toBeUndefined();
  expect(resolveFmgNameBase('Georgian', 'Norse')).toBe('Ruthenian');
  expect(resolveFmgNameBase(undefined, 'Kartlian')).toBe('Ruthenian');
  expect(resolveFmgNameBase(undefined, 'Rohand')).toBe(fmgBaseOf('gothic'));
  expect(resolveFmgNameBase('dark-elven', 'Kartlian')).toBe('Dark Elven');
  expect(resolveFmgNameBase('human-generic', 'Norse')).toBe('Human Generic');
  expect(resolveFmgNameBase('sindarin', 'Norse')).toBe('Elven');
  expect(resolveFmgNameBase('dovahzul', 'Norse')).toBe('Draconic');

  const burg = { format: 'fmg-burg-v1', i: 17, name: 'Test burg', population: 1800 };
  for (const [baseId, culture] of [
    ['georgian', 'russian-kremlin'],
    ['khmer', 'khmer'],
    ['maya', 'maya'],
    ['tibetan', 'tibetan-monastery'],
  ] as const) {
    expect(parseAzgaarBurg(JSON.stringify({ ...burg, culture: { baseId, base: 'Nordic', name: 'Norse' } }))?.culture).toBe(culture);
  }
});
