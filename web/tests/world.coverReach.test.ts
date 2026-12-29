import { expect, it } from 'vitest';
import { BANK_STRIDE } from '../src/render/world/bankPlants';
import { COVER_BANDS, COVER_MAX, coverEnd, coverOrder, coverReach } from '../src/render/world/groundCover';

it('extends Extra ground detail with tree visibility and view depth without exceeding the patch grid', () => {
  expect(coverReach(200, 1)).toBe(40);
  expect(coverReach(600, 1)).toBe(64);
  expect(coverReach(600, 2)).toBeCloseTo(90.51, 2);
  expect(coverReach(1200, 1)).toBe(coverReach(600, 2));
  expect(coverReach(5000, 8)).toBe(COVER_MAX);
});

it('retains the same roots in both prefixes until their individual fades have finished', () => {
  const grass = 2 * COVER_BANDS,
    count = 2 * grass,
    data = new Float32Array(count * BANK_STRIDE);
  for (let i = 0; i < count; i++) {
    data[i * BANK_STRIDE] = i;
    data[i * BANK_STRIDE + 6] = (i * Math.PI) / 128;
  }
  const ordered = coverOrder({ grass, count, data });
  for (const stone of [false, true]) {
    const first = stone ? grass : 0,
      end = first + grass;
    expect(coverEnd(ordered.ends, 0, stone)).toBe(end);
    let previous = end;
    for (const nearest of [24, 34, 46, 64, 90, 112]) {
      const current = coverEnd(ordered.ends, nearest, stone);
      expect(current).toBeLessThanOrEqual(previous);
      expect(current).toBeGreaterThan(first);
      for (let i = current; i < end; i++) {
        const id = ordered.data[i * BANK_STRIDE];
        const rank = (((id * 73 + 19) % COVER_BANDS) + 0.5) / COVER_BANDS;
        if (id < first || id >= end || (stone ? 34 : 24) / Math.sqrt(rank) > nearest) throw new Error('Removed a visible root or crossed the grass/stone boundary');
      }
      previous = current;
    }
    expect(previous - first).toBeLessThan(grass / 8);
  }
});
