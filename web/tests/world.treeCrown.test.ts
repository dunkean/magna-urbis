import { describe, expect, it } from 'vitest';
import { BROAD_TUFTS, FIR_WHORLS, TREE_CROWN_FS } from '../src/render/world/treeCrown';

describe('physical crown profiles', () => {
  it('keeps the broadleaf groups inside the existing proxy', () => {
    for (const [x, y, z, r] of BROAD_TUFTS) {
      expect(r).toBeGreaterThan(0);
      expect(Math.hypot(x, y) + r).toBeLessThanOrEqual(1);
      expect(Math.abs(z) + r).toBeLessThanOrEqual(1);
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

  it('overlaps tapered whorls along the stem, with a single pointed leader', () => {
    for (const [i, [base, radius, top]] of FIR_WHORLS.entries()) {
      expect(top).toBeGreaterThan(base);
      expect(radius).toBeGreaterThan(0);
      if (i) {
        expect(radius).toBeLessThan(FIR_WHORLS[i - 1][1]);
        expect(base).toBeLessThan(FIR_WHORLS[i - 1][2]);
      }
    }
    expect(FIR_WHORLS.at(-1)?.[2]).toBe(1);
  });

  it('tests individual branches without discarding the other hits on the same ray', () => {
    expect(TREE_CROWN_FS).not.toContain('discard');
  });

  it('resolves secondary sprays only in Extra, within the original tuft at every zoom', () => {
    expect(TREE_CROWN_FS).toContain('uExtraFoliage&&uPaper.a==0.?smoothstep(24.,94.,crownModel.x):0.');
    expect(TREE_CROWN_FS).toContain('hub+axis*(tuft.w*detail*l)');
    expect(TREE_CROWN_FS).toContain('tuft.w*(1.-detail*l)');
    for (const [, , , radius] of BROAD_TUFTS) {
      for (const detail of [0, 0.25, 0.5, 0.75, 1]) {
        for (const travel of [0.48, 0.62]) {
          const offset = radius * detail * travel;
          const spray = radius * (1 - detail * travel);
          const core = radius * (1 - 0.33 * detail);
          expect(offset + spray).toBeCloseTo(radius);
          expect(offset).toBeLessThan(core + spray);
        }
      }
    }
  });
});
