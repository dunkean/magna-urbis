import { describe, expect, it } from 'vitest';
import { roofHeight } from '../../src/render/houseRoofArt';
import { logHeight } from '../../src/render/houseSurfaceTexture';

describe('workshop material profile in mm', () => {
  it.each(['tile', 'slate', 'shingle', 'slab', 'country-clay', 'pressed-clay', 'glazed', 'thatch', 'reed', 'palm', 'turf', 'pantile', 'metal', 'service-panel', 'bamboo'])('wraps %s without changing its height between repeats', style => {
    const height = roofHeight(style)!;
    let low = Infinity,
      high = -Infinity;
    for (let i = 0; i < 41; i++)
      for (let j = 0; j < 39; j++) {
        const u = (i + 0.33) / 41,
          v = (j + 0.21) / 39,
          z = height(u, v);
        low = Math.min(low, z);
        high = Math.max(high, z);
        expect(height(u - 1, v + 2)).toBeCloseTo(z, 5);
      }
    expect(low).toBeGreaterThanOrEqual(0);
    expect(high).toBeLessThanOrEqual(75);
    expect(high - low).toBeGreaterThan(10);
  });
  it('rounds each tile across its width and varies the tilt between neighbours', () => {
    const tile = roofHeight('tile')!;
    const course = (x: number) => tile(x / 13, 0.68 / 12);
    expect(course(0.5)).toBeGreaterThan((course(0.1) + course(0.9)) / 2 + 12);
    expect(course(0.2) - course(0.8)).not.toBeCloseTo(course(1.2) - course(1.8), 3);
  });
  it('raises the exposed tile lip and the middle of horizontal logs', () => {
    const tile = roofHeight('tile')!;
    expect(tile(0.5 / 13, 0.94 / 12)).toBeGreaterThan(tile(0.5 / 13, 0.04 / 12) + 22);
    expect(logHeight(0.15, 0.5 / 11)).toBeGreaterThan(logHeight(0.15, 0) + 60);
    expect(logHeight(0.31, 0.5 / 11)).toEqual(logHeight(0.93, 0.5 / 11));
    expect(roofHeight('earth')).toBeUndefined();
  });
});
