import { describe, expect, it } from 'vitest';
import { earcut } from '../src/render/cityGlEarcut';

const triArea = (data: number[], idx: number[]): number => {
  let s = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
    s += Math.abs((data[2 * b] - data[2 * a]) * (data[2 * c + 1] - data[2 * a + 1]) - (data[2 * c] - data[2 * a]) * (data[2 * b + 1] - data[2 * a + 1])) / 2;
  }
  return s;
};

describe('earcut', () => {
  it('covers a square with a hole exactly', () => {
    const data = [0, 0, 10, 0, 10, 10, 0, 10, 3, 3, 3, 7, 7, 7, 7, 3];
    const idx = earcut(data, [4]);
    expect(idx.length / 3).toBe(8);
    expect(triArea(data, idx)).toBeCloseTo(100 - 16, 6);
  });
  it('triangulates a concave L of either winding', () => {
    const l = [0, 0, 6, 0, 6, 2, 2, 2, 2, 6, 0, 6];
    expect(triArea(l, earcut(l))).toBeCloseTo(20, 6);
    const r: number[] = [];
    for (let i = l.length - 2; i >= 0; i -= 2) r.push(l[i], l[i + 1]);
    expect(triArea(r, earcut(r))).toBeCloseTo(20, 6);
  });
  it('triangulates a many-vertex ring (z-order hashing path)', () => {
    const ring: number[] = [];
    for (let i = 0; i < 200; i++) {
      const a = (i / 200) * Math.PI * 2,
        r = i % 2 ? 50 : 40;
      ring.push(Math.cos(a) * r, Math.sin(a) * r);
    }
    const idx = earcut(ring);
    expect(idx.length / 3).toBe(198);
  });
});
