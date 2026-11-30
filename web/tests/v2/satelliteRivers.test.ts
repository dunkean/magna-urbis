import { describe, expect, it } from 'vitest';
import { riverInstances, RIVER_INSTANCE_FLOATS } from '../../src/ui/terrain/riverProfiles';
import { SatelliteRivers } from '../../src/v2/display/satelliteRivers';

describe('Satellite river capsule lists', () => {
  it('keeps the GPU course profiles when culling against a padded tile', () => {
    const rivers = new Float32Array([24, 21, 32, 21, 3, 5, 1, 1, 0, 32, 21, 44, 27, 5, 8, 1, 1, 0.15, 180, 140, 190, 130, 10, 10, 1, 1, 0]);
    const source = new SatelliteRivers(-120, 310, 256, rivers);
    const records = source.forTile({ x: 44, y: 12, pixels: 24, gutter: 3, metresPerPixel: 1 });
    const profiled = riverInstances(rivers, true).slice(0, 2 * RIVER_INSTANCE_FLOATS);
    for (let at = 0; at < profiled.length; at += RIVER_INSTANCE_FLOATS) {
      profiled[at] -= 120;
      profiled[at + 1] += 310;
      profiled[at + 2] -= 120;
      profiled[at + 3] += 310;
    }
    expect(records).toEqual(profiled);
  });

  it('converts legacy literal colours and retains the distinct optical marks', () => {
    const rivers = new Float32Array([10, 10, 30, 10, 4, 4, 0.16, 0.36, 0.39]);
    const mouths = new Float32Array([30, 10, 60, 10, 4, 45, 0.8, 0.2, -1]);
    const source = new SatelliteRivers(0, 0, 256, rivers, mouths, false);
    const records = source.forTile({ x: 0, y: 0, pixels: 40, gutter: 2, metresPerPixel: 1 });
    expect(records.slice(6, 9)).toEqual(new Float32Array([1, 1, 0]));
    expect(records.slice(RIVER_INSTANCE_FLOATS + 6, RIVER_INSTANCE_FLOATS + 9)).toEqual(mouths.slice(6, 9));
    expect(source.forTile({ x: 100, y: 100, pixels: 32, gutter: 1, metresPerPixel: 1 })).toHaveLength(0);
  });

  it('keeps tapered headwaters on the coarse root and channels at a split bake edge', () => {
    const rivers = new Float32Array([0, 1, 142, 131, 0, 1, 1, 1, 0, 301, 824, 330, 824, .25, .48, 1, 1, 0]);
    const source = new SatelliteRivers(-120, 310, 6000, rivers);
    expect(source.forTile({ x: -12, y: -12, pixels: 128, gutter: 12, metresPerPixel: 6000 / 128 })).toHaveLength(2 * RIVER_INSTANCE_FLOATS);
    const metresPerPixel = 1;
    const withRoot = source.forTile({ x: 256, y: 850, pixels: 32, gutter: 0, metresPerPixel });
    expect(withRoot.slice(0, 6)).toEqual(new Float32Array([181, 1134, 210, 1134, .25, .48]));
    expect(source.forTile({ x: 256, y: 856, pixels: 32, gutter: 0, metresPerPixel })).toHaveLength(0);
  });
});
