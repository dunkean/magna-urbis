import { describe, expect, it } from 'vitest';
import { fmgBurgDensity, fmgBurgSettings } from '../src/v2/externalCity/fmgBurgSettings';
import { cityEmbedHints } from '../src/v2/cityEmbedInput';
import { cityEmbedSettings } from '../src/v2/cityEmbedGeneration';
import { normalizeLayoutConfig } from '../../rust/bridge/urbanConfig';
import { decodeCityCode, encodeCityCode } from '../src/v2/cityCode';

describe('seeded FMG density', () => {
  it('uses the seeded density range only below 2,000 inhabitants', () => {
    const values = Array.from({ length: 60 }, (_, i) => fmgBurgDensity({ seed: String(i), population: 1999, walls: false })!);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0.7);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    expect(new Set(values).size).toBeGreaterThan(40);
    const hints = cityEmbedHints(JSON.stringify({ format: 'fmg-burg-v1', name: 'Density', population: 1999, mfcgSeed: '12345', walls: false, river: false, coast: null }));
    expect(fmgBurgSettings({ ...hints, population: 100 }).urban?.layout?.density).toBe(fmgBurgDensity(hints));
    for (const population of [2000, 50000, undefined]) {
      expect(fmgBurgSettings({ ...hints, population }).urban?.layout?.density).toBeUndefined();
    }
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
    // A port burg is a declared port on a coast or a river alike; other burgs keep the measured navigability.
    expect(port.urban?.layout?.programme?.navigableAccess).toBe(true);
    expect(fmgBurgSettings({ ...hints, port: true, river: 'river', coast: 'none' }).urban?.layout?.programme?.navigableAccess).toBe(true);
    expect(imported.urban?.layout?.programme?.navigableAccess).toBe(false);
    expect(imported.urban?.layout?.density).toBeGreaterThanOrEqual(0.7);
    for (const size of ['normal', 'wide', 'large'] as const) expect(cityEmbedSettings(hints, false, 'compact', { size }).urban?.layout?.density).toBe(imported.urban?.layout?.density);
    expect(fmgBurgSettings({ ...hints, walls: true }).urban?.layout?.density).toBeUndefined();
    expect(fmgBurgDensity({ ...hints, walls: true })).toBeUndefined();
  });
});
