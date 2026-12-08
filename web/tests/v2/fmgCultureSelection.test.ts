import { describe, expect, it, vi } from 'vitest';
import { pickMuCulture, type CultureSite } from '../../src/v2/externalCity/azgaarTables';

// Exercise the documented tuning controls independently of the shipped editorial choices.
vi.mock('../../src/v2/externalCity/fmgCultureMapping.json', async importOriginal => {
  const { default: original } = await importOriginal<{ default: typeof import('../../src/v2/externalCity/fmgCultureMapping.json') }>();
  return {
    default: {
      ...original,
      profiles: {
        ...original.profiles,
        English: { primary: { 'european-organic': 3, 'italian-comune': 1, 'roman-core': 0 }, rareChance: 0, rare: { bastide: { weight: 1 } } },
        Italian: { primary: { 'italian-comune': 1 }, rareChance: 1, rare: { 'venetian-lagoon': { weight: 0 }, 'roman-core': { weight: 1 } } },
        French: { primary: { 'european-organic': 1 }, rareChance: 1, rare: { bastide: { weight: 1, when: { climates: ['temperate'], reliefs: ['flat'], types: ['river'], coast: false, lake: false, capital: true, populationBelow: 2000 } } } },
        Nordic: { primary: { 'norse-ringfort': 1 }, smallPrimary: { 'barbarian-norse': 1 }, primaryByClimate: { arctic: { 'russian-kremlin': 1 } }, rareChance: 0 },
        Draconic: { fantasy: true, primary: {}, rareChance: 1, rare: { 'wizard-city': { weight: 1 } } },
      },
    },
  };
});

describe('FMG JSON tuning controls', () => {
  it('honors family rareChance overrides, relative primary weights and zero weights', () => {
    const sample = Array.from({ length: 2000 }, (_, i) => pickMuCulture('English', 'Naval', `weights-${i}`));
    expect(new Set(sample)).toEqual(new Set(['european-organic', 'italian-comune']));
    const european = sample.filter(c => c === 'european-organic').length;
    expect(european).toBeGreaterThan(1400);
    expect(european).toBeLessThan(1600);
    for (let i = 0; i < 10; i++) {
      expect(pickMuCulture('Italian', undefined, `forced-${i}`)).toBe('roman-core');
      expect(pickMuCulture('Draconic', undefined, `unsupported-${i}`)).toBeUndefined();
    }
  });

  it('requires every condition, including explicit false values and population limits', () => {
    const site: CultureSite = { zone: 'temperate', relief: 'flat', coast: false, lake: false, capital: true, population: 1999 };
    expect(pickMuCulture('French', ['Generic', ' RIVER '], 'conditions', site)).toBe('bastide');
    expect(pickMuCulture('French', 'Naval', 'conditions', site)).toBe('european-organic');
    for (const field of Object.keys(site)) {
      const missing = { ...site };
      delete missing[field as keyof CultureSite];
      expect(pickMuCulture('French', 'River', 'conditions', missing), field).toBe('european-organic');
    }
    for (const change of [{ coast: true }, { lake: true }, { capital: false }, { population: 2000 }, { zone: 'desert' as const }, { relief: 'mountains' }]) {
      expect(pickMuCulture('French', 'River', 'conditions', { ...site, ...change })).toBe('european-organic');
    }
  });

  it('uses smallPrimary before climate overrides, and never enables camps for unknown populations', () => {
    expect(pickMuCulture('Nordic', undefined, 'small', { zone: 'arctic', population: 299 })).toBe('barbarian-norse');
    expect(pickMuCulture('Nordic', undefined, 'small', { zone: 'arctic', population: 300 })).toBe('russian-kremlin');
    expect(pickMuCulture('Nordic', 'Nomadic', 'small')).toBe('norse-ringfort');
    expect(pickMuCulture('Nordic', undefined, 'small', { zone: 'arctic' })).toBe('russian-kremlin');
  });
});
