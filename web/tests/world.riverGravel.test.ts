import { describe, expect, it } from 'vitest';
import type { TreeInputs } from '../src/render/terrain3dTrees';
import { BANK_STRIDE } from '../src/render/world/bankPlants';
import { COVER_SIDE, groundCoverSteps } from '../src/render/world/groundCover';
import { SUBMERGED_STONE } from '../src/render/world/riverGravel';
import { treeWater } from '../src/render/world/treesWater';

const field = { x: 0, y: 0, width: 1024, n: 1, rgba: new Uint8Array(4), key: 'river' };
const raster = { n: 1, width: field.width, water: Uint8Array.of(3) };
const rivers = Float32Array.of(0, 4, 1024, 4, 4, 4, 1, 0, 0);
const source: TreeInputs = {
  field, seed: 387, zone: 1, season: 0.5, renderV2: 1, climate: { temperature: 14, precipitation: 900 },
  height: x => 24 + 0.14 * x, slope: () => 0.14, water: treeWater({ raster, rivers }),
};

function stones(change: Partial<TreeInputs> = {}, blocks = 20) {
  const found = [];
  for (let bx = 0; bx < blocks; bx++) {
    const steps = groundCoverSteps({ ...source, ...change }, bx, 0);
    let s = steps.next();
    while (!s.done) s = steps.next();
    const { data, grass } = s.value;
    for (let i = grass * BANK_STRIDE; i < data.length; i += BANK_STRIDE)
      found.push({ x: bx * COVER_SIDE + data[i], y: data[i + 1], z: data[i + 2], radius: data[i + 4], wet: data[i + 5] === SUBMERGED_STONE });
  }
  return found;
}

describe('river gravel on the drawn ribbon', () => {
  it('uses the banks and the shallow inside margin, even when the entire routing pixel is water', () => {
    const gravel = stones();
    const wet = gravel.filter(p => p.wet);
    expect(wet.length).toBeGreaterThan(5);
    expect(gravel.filter(p => !p.wet && Math.abs(p.y - 4) <= 3.15).length).toBeGreaterThan(5);
    for (const p of gravel) {
      expect(p.z).toBeCloseTo(source.height(p.x, p.y)!, 4);
      if (p.wet) {
        expect(Math.abs(p.y - 4)).toBeGreaterThanOrEqual(1.35);
        expect(Math.abs(p.y - 4)).toBeLessThanOrEqual(2);
      } else expect(Math.abs(p.y - 4)).toBeGreaterThan(2);
    }
    expect(stones()).toEqual(gravel);
  });

  it('excludes standing water and sea even over a running segment, and leaves marshes, towns and bridges clear', () => {
    for (const code of [1, 2]) expect(stones({ water: treeWater({ raster: { ...raster, water: Uint8Array.of(code) }, rivers }) })).toHaveLength(0);
    expect(stones({ water: treeWater({ raster }) })).toHaveLength(0);
    for (const cls of [1, 7, 8, 10, 12]) expect(stones({ occupation: { ...field, rgba: Uint8Array.of(255, 0, cls, 255) } }, 2)).toHaveLength(0);
    const ways = [{ path: [{ x: 5, y: 0 }, { x: 5, y: 8 }], half: 3 }];
    const bridge = stones({ occupation: { ...field, rgba: Uint8Array.of(0, 0, 0, 255), ways } });
    expect(bridge.some(p => p.wet)).toBe(true);
    expect(bridge.every(p => Math.abs(p.x - 5) > 3 + p.radius)).toBe(true);
  });

  it('keeps only occasional small pockets among uninterrupted grass and under trees', () => {
    const water = () => 0;
    const plain = stones({ water }, 128);
    const woods = stones({ water, occupation: { ...field, rgba: Uint8Array.of(0, 255, 0, 255) } }, 128);
    expect(woods).toEqual(plain);
    expect(plain.length).toBeLessThan(80);
    expect(plain.every(p => !p.wet && p.radius < 0.09)).toBe(true);
  });
});
