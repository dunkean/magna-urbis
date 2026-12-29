import { describe, expect, it } from 'vitest';
import { BROAD_TUFTS, FIR_DROOP, FIR_HEIGHT, FIR_TUFTS } from '../src/render/world/treeCrown';

describe('physical crown profiles', () => {
  it('fits the leafy envelopes inside the existing proxy including the drooping fir tips', () => {
    expect(FIR_HEIGHT).toHaveLength(FIR_TUFTS.length);
    for (const groups of [BROAD_TUFTS, FIR_TUFTS]) {
      groups.forEach(([x, y, z, radius], i) => {
        const radial = Math.hypot(x, y);
        const vertical = groups === FIR_TUFTS ? Math.hypot(FIR_HEIGHT[i], radial * FIR_DROOP) : 1;
        expect(radius).toBeGreaterThan(0);
        expect(radial + radius).toBeLessThanOrEqual(1);
        expect(Math.abs(z) + radius * vertical).toBeLessThanOrEqual(1);
      });
    }
  });

  it('leaves room to see the fork between the lowest two broadleaf sprays from the path', () => {
    // Orthographic profile along Y before the per-root shape variation.
    const leafy = (x: number, z: number) => BROAD_TUFTS.some(([cx, , cz, r]) => Math.hypot(x - cx, z - cz) <= r);
    expect(leafy(-0.55, -0.7)).toBe(true);
    expect(leafy(0, -0.7)).toBe(false);
    expect(leafy(0.55, -0.7)).toBe(true);
    expect(leafy(0, 0.8)).toBe(true);
  });

  it('keeps the lower fir whorls broad and hanging and the leader narrow and upright', () => {
    const radius = (i: number) => FIR_TUFTS[i][3];
    const tip = FIR_TUFTS.length - 1;
    for (let i = 0; i < 4; i++) {
      expect(FIR_HEIGHT[i]).toBeLessThan(1);
      expect(radius(i)).toBeGreaterThan(3 * radius(tip));
      expect(FIR_TUFTS[i][2]).toBeLessThan(-0.5);
    }
    expect(FIR_HEIGHT[tip]).toBeGreaterThan(1);
    expect(FIR_TUFTS[tip][2] + radius(tip) * FIR_HEIGHT[tip]).toBeGreaterThan(0.95);
  });
});
