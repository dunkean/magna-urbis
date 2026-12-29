import { describe, expect, it } from 'vitest';
import { cliffGeology, cliffMass, hasCliffProgram } from '../src/render/world/cliffFace';

describe('weathering and medium scale cliff relief', () => {
  it('uses the full seed even when the map has the same rock strike', () => {
    const a = cliffGeology(29, 12, 510),
      b = cliffGeology(1053, 12, 510);
    expect(a.slice(0, 2)).toEqual(b.slice(0, 2));
    expect(a[3]).not.toBe(b[3]);
    expect(a).toEqual(cliffGeology(29, 12, 510));
    expect(Math.hypot(a[0], a[1])).toBeCloseTo(1);
  });
  it('preserves local bedding in arid regions, with more broken faces in cold and moist ones', () => {
    const dry = cliffGeology(123, 25, 90);
    expect(dry[2]).toBeGreaterThan(cliffGeology(123, -9, 45)[2]);
    expect(dry[2]).toBeGreaterThan(cliffGeology(123, 25, 1590)[2]);
  });
  it('keeps the overhead and indoor views flat and shares the wall mesh in High and Extra', () => {
    for (const mode of ['v2', 'crafted'] as const) {
      expect(hasCliffProgram(mode)).toBe(true);
      expect(cliffMass(mode, 0, true)).toBe(0);
      expect(cliffMass(mode, 1.5, false)).toBe(0);
      expect(cliffMass(mode, 0.94, true)).toBeGreaterThan(0.4);
    }
    expect(cliffMass('v2', 1.45, true)).toBeLessThan(cliffMass('crafted', 1.45, true));
    expect(cliffMass('flat', 1.45, true)).toBe(0);
  });
});
