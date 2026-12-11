import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../src/v2/settings';
import { recommendedCounts, settlementEnvironment } from '../src/v2/settlementDefaults';
import { plausibleCultures, randomCulture } from '../src/v2/environmentCultures';
import { classOfPopulation, POPULATION_CLASSES, regionalPopulation } from '../src/v2/regionalPopulation';
import type { V2Settings } from '../src/v2/contracts';

describe('workbench environmental settlement suggestions', () => {
  it('scales counts with land area and density, and makes hostile terrain less populated', () => {
    const settings = defaultSettings();
    settings.extent = 20000;
    settings.terrain!.relief = 'flat';
    const total = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0);
    const plain = total(recommendedCounts(settings));
    // Density resizes the places; the list follows the map size and biome.
    expect(total(recommendedCounts(settings, 2))).toBe(plain);
    expect(total(recommendedCounts(settings, 0))).toBe(0);
    settings.extent = 40000;
    const larger = total(recommendedCounts(settings));
    expect(larger).toBeGreaterThan(plain);
    // Four times the surface/population should grow the centres, not quadruple sites.
    expect(larger).toBeLessThan(plain * 3);
    settings.extent = 20000;
    const plainPopulation = regionalPopulation(settings).population;
    settings.terrain!.relief = 'high-mountains';
    settings.options.biome = 'desert';
    // Hostile terrain keeps the floor's few small places, far fewer inhabitants.
    expect(total(recommendedCounts(settings))).toBeLessThan(plain);
    expect(regionalPopulation(settings).population).toBeLessThan(plainPopulation / 5);
  });
  it('draws among plausible desert mountain cultures when environmental follow is requested', () => {
    const settings = defaultSettings();
    settings.terrain!.relief = 'mountains';
    settings.options.biome = 'desert';
    const choices = plausibleCultures(settings);
    expect(choices).toContain('persian');
    expect(choices).not.toContain('european-organic');
    for (let i = 0; i < choices.length; i++) {
      expect(randomCulture(settings, true, () => (i + 0.5) / choices.length)).toBe(choices[i]);
    }
  });
  it('detects layer and coastline changes even when the stored climate stays the same', () => {
    const settings = defaultSettings();
    settings.terrain!.climate = 'temperate';
    const surface = settlementEnvironment(settings);
    settings.options.biome = 'underdark';
    expect(settlementEnvironment(settings)).not.toBe(surface);
    settings.options.biome = 'temperate';
    settings.terrain!.coastMask = 0;
    expect(settlementEnvironment(settings)).not.toBe(surface);
  });
  it('returns bounded integer counts without mutating a recipe', () => {
    const settings = defaultSettings();
    settings.extent = 200000;
    const before = structuredClone(settings);
    for (const n of Object.values(recommendedCounts(settings, 3))) {
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(1000);
    }
    expect(settings).toEqual(before);
  });
});

describe('settlement distribution by category', () => {
  const region = (climate: string, relief = 'flat'): V2Settings => {
    const s = defaultSettings();
    s.extent = 40000;
    s.options.seed = 'f0rtyt';
    s.options.culture = 'european-organic';
    s.terrain!.climate = climate as NonNullable<V2Settings['terrain']>['climate'];
    s.terrain!.relief = relief as NonNullable<V2Settings['terrain']>['relief'];
    return s;
  };
  const small = (counts: Record<string, number>) => counts.hamlet + counts.farmstead;
  it('lets the biome shape each category, not only the total', () => {
    // Same carrying factor, same number of places: only the settlement pattern differs.
    const nucleated = regionalPopulation(region('savanna')),
      dispersed = regionalPopulation(region('tropical'));
    expect(dispersed.environmentFactor).toBe(nucleated.environmentFactor);
    expect(dispersed.places).toHaveLength(nucleated.places.length);
    expect(small(dispersed.counts)).toBeGreaterThan(small(nucleated.counts));
  });
  it('gives the mean population of the places of each category', () => {
    const plan = regionalPopulation(region('temperate'));
    for (const id of POPULATION_CLASSES) {
      const own = plan.places.filter(p => classOfPopulation(p.population) === id);
      expect(plan.meanSizes[id]).toBe(own.length ? Math.round(own.reduce((n, p) => n + p.population, 0) / own.length) : plan.classSizes[id]);
    }
  });
  it('counts a manual place in its category and moves a resized place to its new category', () => {
    const s = region('temperate'),
      before = regionalPopulation(s);
    s.region = { customPlaces: [{ key: 'place-1', name: '', population: 30000, culture: 'european-organic', siteType: 'auto', sitePrefs: {}, position: { x: 100, y: 100 } }] };
    const added = regionalPopulation(s);
    expect(added.counts).toEqual({ ...before.counts, city: before.counts.city + 1 });
    expect(added.places).toHaveLength(before.places.length + 1);
    // The manual place shrinks to a hamlet: it leaves the cities for the hamlets.
    s.local['place-1'] = { population: 60 };
    expect(regionalPopulation(s).counts).toEqual({ ...before.counts, hamlet: before.counts.hamlet + 1 });
    // A drawn village resized to a town, even in a class whose count the user fixed.
    const village = before.places.find(p => p.key !== 'main' && classOfPopulation(p.population) === 'village')!;
    s.region.demography = { counts: { village: before.counts.village } };
    s.local[village.key] = { population: 2500 };
    const resized = regionalPopulation(s);
    expect(resized.counts.village).toBe(before.counts.village - 1);
    expect(resized.counts.town).toBe(before.counts.town + 1);
    expect(resized.places.find(p => p.key === village.key)!.population).toBe(2500);
  });
});
