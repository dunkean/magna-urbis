import { describe, expect, it } from 'vitest';
import { fmgPlainRelief } from '../src/v2/externalCity/fmgPlainRelief';
import { fmgBurgSettings } from '../src/v2/externalCity/fmgBurgSettings';
import { cityEmbedSettings } from '../src/v2/cityEmbedGeneration';
import { cityEmbedHints } from '../src/v2/cityEmbedInput';
import { rasterizeCoastTrace, type CoastTrace } from '../src/v2/coastTrace';
import { validateTerrainModification } from '../../rust/bridge/terrainModification';

describe('physical relief of imported FMG plains', () => {
  it('keeps low, smooth ground that repeats by seed and differs between towns', () => {
    const first = fmgPlainRelief('plain-a', 4000),
      other = fmgPlainRelief('plain-b', 4000);
    expect(() => validateTerrainModification(first)).not.toThrow();
    expect(fmgPlainRelief('plain-a', 4000)).toEqual(first);
    expect(first.delta.every(v => v >= 0 && v <= 24)).toBe(true);
    const difference = first.delta.reduce((sum, v, i) => sum + Math.abs(v - other.delta[i]), 0) / first.delta.length;
    expect(difference).toBeGreaterThan(1);
    const slopes = first.delta.flatMap((v, i) => (i % 64 < 63 ? [Math.abs(v - first.delta[i + 1]) / (4000 / 64)] : []));
    expect(Math.max(...slopes)).toBeLessThan(0.15);
    expect(Math.max(...first.delta) - Math.min(...first.delta)).toBeGreaterThan(5);
  });
  it('preserves sea and the shoreline buffer rather than creating islands', () => {
    const coast: CoastTrace = { version: 1, lines: [{ closed: true, flipped: true, points: [0.65, 0, 1, 0, 1, 1, 0.65, 1] }] };
    const relief = fmgPlainRelief('coastal-plain', 4000, coast),
      sea = rasterizeCoastTrace(coast, 64);
    expect(relief.delta.every((v, i) => !sea[i] || v === 0)).toBe(true);
    expect(relief.delta.every((v, i) => Math.abs(((i % 64) + 0.5) / 64 - 0.65) * 4000 > 100 || v === 0)).toBe(true);
    expect(Math.max(...relief.delta)).toBeGreaterThan(5);
  });
  it('shares the physical layer between the import and preview while retaining other relief families', () => {
    const hints = cityEmbedHints(JSON.stringify({ format: 'fmg-burg-v1', name: 'Plain', population: 5000, mfcgSeed: '12345', elevation: 100, river: true, coast: null }));
    const imported = fmgBurgSettings(hints),
      preview = cityEmbedSettings(hints, false, 'compact');
    expect(imported.terrain?.modification).toBeDefined();
    expect(preview.terrain?.modification).toEqual(imported.terrain?.modification);
    expect(imported.urban?.layout?.programme?.quarterInfillVariation).toBe(0.14);
    expect(preview.urban?.layout?.programme).toEqual(imported.urban?.layout?.programme);
    expect(fmgBurgSettings({ ...hints, relief: 'hills' }).terrain?.modification).toBeUndefined();
  });
  it('draws both open plains and more pronounced landforms at town scale', () => {
    const peaks = Array.from({ length: 20 }, (_, i) => Math.max(...fmgPlainRelief(`town-${i}`, 4000, undefined, 410).delta));
    expect(Math.min(...peaks)).toBeLessThan(24);
    expect(Math.max(...peaks)).toBeGreaterThan(65);
  });
});
