import { expect, it } from 'vitest';
import mapping from '../src/v2/externalCity/fmgCultureMapping.json';
import { FMG_NAME_BASES } from '../src/v2/externalCity/azgaarTables';
import { CULTURES } from '../src/gen/options';

it('keeps the editable FMG mapping connected to valid source families, MU cultures and density bands', () => {
  const cultures = new Set<string>(CULTURES);
  const bases = new Set<string>(FMG_NAME_BASES);
  expect(Object.keys(mapping.regionalCandidates).sort()).toEqual([...bases].sort());
  for (const base of [...Object.values(mapping.cultureNames), ...Object.values(mapping.baseAliases)]) expect(bases.has(base), base).toBe(true);
  for (const id of [...Object.values(mapping.regionalCandidates).flat(), ...Object.values(mapping.typeCandidates).flat(), ...mapping.organicCultures, ...mapping.tribalCultures, ...mapping.disabledCultures]) expect(cultures.has(id), id).toBe(true);
  expect(mapping.biomes).toHaveLength(13);
  for (const weight of [mapping.selection.organicWeight, mapping.selection.otherWeight]) {
    expect(Number.isInteger(weight) && weight >= 0 && weight <= 1000).toBe(true);
  }
  expect(mapping.selection.organicWeight + mapping.selection.otherWeight).toBeGreaterThan(0);
  expect(mapping.density.minimum).toBe(0.15);
  expect(mapping.density.minimum).toBeLessThan(mapping.density.smallTownMaximum);
  expect(mapping.density.smallTownMaximum).toBeLessThanOrEqual(mapping.density.otherTownMaximum);
});
