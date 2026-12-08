import { describe, expect, it } from 'vitest';
import { fmgBurgDensity, fmgBurgSettings } from '../src/v2/externalCity/fmgBurgSettings';
import { cityEmbedHints } from '../src/v2/cityEmbedInput';
import { cityEmbedSettings } from '../src/v2/cityEmbedGeneration';
import { normalizeLayoutConfig } from '../../rust/bridge/urbanConfig';
import { decodeCityCode, encodeCityCode } from '../src/v2/cityCode';

describe('seeded FMG density', () => {
  it('uses the requested small-town band and changes band at exactly 2,000 inhabitants', () => {
    const values = Array.from({ length: 60 }, (_, i) => fmgBurgDensity({ seed: String(i), population: 1999, walls: false })!);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0.15);
    expect(Math.max(...values)).toBeLessThanOrEqual(0.4);
    expect(new Set(values).size).toBeGreaterThan(40);
    for (let i = 0; i < values.length; i++) expect(fmgBurgDensity({ seed: String(i), population: 1300, walls: false })).toBe(values[i]);
    const larger = Array.from({ length: 60 }, (_, i) => fmgBurgDensity({ seed: String(i), population: 2000, walls: false })!);
    expect(Math.min(...larger)).toBeGreaterThanOrEqual(0.15);
    expect(Math.max(...larger)).toBeLessThanOrEqual(1);
    expect(Math.max(...larger)).toBeGreaterThan(0.7);
  });
  it('leaves fortified towns alone and shares the same value across imports and preview sizes', () => {
    const hints = cityEmbedHints(JSON.stringify({ format: 'fmg-burg-v1', name: 'Density', population: 1300, mfcgSeed: '12345', walls: false, river: false, coast: null }));
    const imported = fmgBurgSettings(hints);
    expect(normalizeLayoutConfig(imported.urban?.layout).programme.minHousingOccupancy).toBe(6);
    const port = fmgBurgSettings({ ...hints, port: true, coast: 'E', shoreBearing: 0 });
    expect(normalizeLayoutConfig(port.urban?.layout).programme.portPopulation).toBe(2500);
    const coded = structuredClone(port);
    coded.options.seed = 'magnas';
    const shared = decodeCityCode(encodeCityCode(coded)).settings.urban?.layout?.programme;
    expect(shared?.minHousingOccupancy).toBe(6);
    expect(shared?.portPopulation).toBe(2500);
    expect(fmgBurgSettings({ ...hints, population: 2000, port: true, coast: 'E', shoreBearing: 0 }).urban?.layout?.programme?.portPopulation).toBeUndefined();
    expect(fmgBurgSettings({ ...hints, port: false }).urban?.layout?.programme?.portPopulation).toBeUndefined();
    expect(imported.urban?.layout?.density).toBeGreaterThanOrEqual(0.15);
    for (const size of ['normal', 'wide', 'large'] as const) expect(cityEmbedSettings(hints, false, 'compact', { size }).urban?.layout?.density).toBe(imported.urban?.layout?.density);
    expect(fmgBurgSettings({ ...hints, walls: true }).urban?.layout?.density).toBeUndefined();
    expect(fmgBurgDensity({ ...hints, population: 50000, walls: true })).toBeUndefined();
  });
});
