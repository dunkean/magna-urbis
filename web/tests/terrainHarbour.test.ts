import { describe, expect, it } from 'vitest';
import { applyHarbourApron, validateHarbourApron } from '../../rust/bridge/terrainHarbour';
import { cityEmbedHints } from '../src/v2/cityEmbedInput';
import { cityEmbedSettings } from '../src/v2/cityEmbedGeneration';
import { fmgBurgSettings } from '../src/v2/externalCity/fmgBurgSettings';
import { effectiveTerrainSettings, validateTerrainSettings } from '../src/v2/terrainSettings';

describe('ground reserved for a declared coastal port', () => {
  it('turns a cliff into an accessible waterfront without changing water or distant hills', () => {
    const n = 200,
      width = 1000,
      cell = width / n;
    const base = Float32Array.from({ length: n * n }, (_, i) => (i % n >= 100 ? -20 : 100));
    const port = { x: 400, y: 500, radius: 250 };
    const result = applyHarbourApron(base, n, width, port);
    expect(result).toEqual(applyHarbourApron(base, n, width, port));
    for (let i = 0; i < base.length; i++) {
      if (base[i] <= 0) expect(result[i]).toBe(base[i]);
      expect(result[i]).toBeLessThanOrEqual(base[i]);
    }
    // The full dry route from the town to its quay follows a street-grade ramp.
    for (let x = 70; x < 99; x++) expect(Math.abs(result[100 * n + x + 1] - result[100 * n + x]) / cell).toBeLessThan(0.06);
    expect(result[100 * n + 80]).toBeLessThan(5);
    expect(result[0]).toBe(base[0]);
    expect(base[100 * n + 80]).toBe(100);
    const inland = new Float32Array(n * n).fill(100);
    expect(applyHarbourApron(inland, n, width, port)).toBe(inland);
  });

  it('keeps the port preparation identical in the script and iframe recipes, including hills', () => {
    const hints = cityEmbedHints(
      JSON.stringify({
        format: 'fmg-burg-v1',
        name: 'Wuchang',
        population: 5991,
        mfcgSeed: '9453575560319',
        port: true,
        river: false,
        elevation: 961,
        coast: {
          water: 'ocean',
          sea: 1.5503,
          shore: {
            distance: 0.0253,
            points: [
              [-0.7, 0.3],
              [0, 0],
              [0.7, 0.3],
            ],
          },
        },
      }),
    );
    const imported = fmgBurgSettings(hints),
      preview = cityEmbedSettings(hints, false, 'compact');
    expect(imported.terrain?.harbourApron).toEqual(preview.terrain?.harbourApron);
    expect(imported.terrain?.harbourApron?.radius).toBeGreaterThan(600);
    expect(effectiveTerrainSettings(imported, imported.extent as number).harbourApron).toEqual(imported.terrain?.harbourApron);
    expect(() => validateTerrainSettings(imported.terrain)).not.toThrow();
    expect(fmgBurgSettings({ ...hints, port: false }).terrain?.harbourApron).toBeUndefined();
    expect(() => validateHarbourApron({ x: 0, y: 0, radius: NaN })).toThrow();
  });
});
