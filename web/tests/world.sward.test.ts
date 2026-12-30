import { describe, expect, it } from 'vitest';
import type { TreeInputs } from '../src/render/terrain3dTrees';
import { BANK_STRIDE } from '../src/render/world/bankPlants';
import { COVER_SIDE, groundCoverSteps } from '../src/render/world/groundCover';
import { swardAt, TUFT } from '../src/render/world/sward';

const field = { x: 0, y: 0, width: 16, n: 1, rgba: new Uint8Array(4), key: 'meadow' };
const summer: TreeInputs = { field, seed: 387, climate: { temperature: 16, precipitation: 980 }, season: 0.5, zone: 1, renderV2: 1, water: () => 0, height: () => 32 };

/** Four touching patches. Decode the same instance attributes as WORLD_BANK_VS. */
function plants(cls: number, roomByte = 255, change: Partial<TreeInputs> = {}) {
  const occupation = { ...field, rgba: Uint8Array.of(255, 0, cls, roomByte) };
  const all = [];
  for (let by = 0; by < 2; by++) {
    for (let bx = 0; bx < 2; bx++) {
      const steps = groundCoverSteps({ ...summer, ...change, occupation }, bx, by);
      let step = steps.next();
      while (!step.done) step = steps.next();
      const { count, grass, data } = step.value;
      expect(grass).toBe(count);
      expect(data.length).toBe(count * BANK_STRIDE);
      for (let i = 0; i < data.length; i += BANK_STRIDE) {
        const x = data[i] + bx * COVER_SIDE,
          y = data[i + 1] + by * COVER_SIDE;
        all.push({ x, y, height: data[i + 3], kind: data[i + 5], code: data[i + 7] });
      }
    }
  }
  return all;
}

describe('open ground and its Extra vegetation', () => {
  it('keeps the terrain mask continuous at patch boundaries', () => {
    for (const y of [0.71, 3.75, 12.83]) {
      const a = swardAt(COVER_SIDE - 1e-6, y, summer.seed, true);
      const b = swardAt(COVER_SIDE + 1e-6, y, summer.seed, true);
      expect(a.grass).toBeCloseTo(b.grass, 4);
      expect(a.pool).toBeCloseTo(b.pool, 3);
    }
  });

  it('reserves meadow blossoms for growing patches and preserves packed contact gradients', () => {
    const meadow = plants(2);
    expect(meadow.every(p => p.kind === TUFT.meadow && p.code % 65536 === 128 * 257)).toBe(true);
    const flowering = meadow.filter(p => p.code >>> 16 < 10);
    expect(flowering.length).toBeGreaterThan(0);
    expect(flowering.every(p => swardAt(p.x, p.y, summer.seed, false).bloom > 0)).toBe(true);
    expect(plants(2, 255, { season: 0 }).some(p => p.code >>> 16 < 10)).toBe(false);
  });

  it('keeps worn pasture shorter and sparser beside an existing clearance', () => {
    const pasture = plants(3),
      verge = plants(3, 129); // one metre from the exclusion
    expect(verge.length).toBeLessThan(pasture.length);
    expect(verge.length).toBeGreaterThan(0);
    expect(verge.every(p => p.kind === TUFT.grazed && p.height < 0.22)).toBe(true);
    expect(pasture.some(p => p.height > 0.3)).toBe(true);
  });

  it('places shrubs on irregular heath islands and keeps their gaps open', () => {
    const heath = plants(6),
      shrubs = heath.filter(p => p.kind === TUFT.shrub);
    expect(shrubs.length).toBeGreaterThan(0);
    expect(shrubs.length).toBeLessThan(heath.length);
    expect(shrubs.every(p => swardAt(p.x, p.y, summer.seed, false).tuft > 0.359)).toBe(true);
    expect(heath).toEqual(plants(6));
  });

  it('keeps tussocks and rushes off open marsh pools and actual water', () => {
    const marsh = plants(10);
    expect(marsh.some(p => p.kind === TUFT.sedge)).toBe(true);
    expect(marsh.some(p => p.kind === TUFT.rush)).toBe(true);
    expect(marsh.every(p => swardAt(p.x, p.y, summer.seed, true).pool < 0.341)).toBe(true);
    expect(plants(10, 255, { water: () => 1 })).toHaveLength(0);
  });
});
