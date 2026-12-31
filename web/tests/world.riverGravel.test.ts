import { describe, expect, it } from 'vitest';
import type { TreeInputs } from '../src/render/terrain3dTrees';
import { BANK_STRIDE } from '../src/render/world/bankPlants';
import { COVER_SIDE, groundCoverSteps } from '../src/render/world/groundCover';
import { SUBMERGED_STONE } from '../src/render/world/riverGravel';
import { treeWater } from '../src/render/world/treesWater';

const field = { x: 0, y: 0, width: 1024, n: 1, rgba: new Uint8Array(4), key: 'river' };
const raster = { n: 1, width: field.width, water: Uint8Array.of(3) };
const rivers = Float32Array.of(0, 4, 1024, 4, 4, 4, 1, 0, 0);
const source: TreeInputs = { field, seed: 387, zone: 1, season: 0.5, renderV2: 1, climate: { temperature: 14, precipitation: 900 }, height: x => 24 + 0.14 * x, slope: () => 0.14, water: treeWater({ raster, rivers }) };

function stones(change: Partial<TreeInputs> = {}, blocks = 20) {
  const found = [];
  for (let bx = 0; bx < blocks; bx++) {
    const steps = groundCoverSteps({ ...source, ...change }, bx, 0);
    let s = steps.next();
    while (!s.done) s = steps.next();
    const { data, grass } = s.value;
    for (let i = grass * BANK_STRIDE; i < data.length; i += BANK_STRIDE) found.push({ x: bx * COVER_SIDE + data[i], y: data[i + 1], z: data[i + 2], radius: data[i + 4], wet: data[i + 5] === SUBMERGED_STONE });
  }
  return found;
}

describe('river gravel on the drawn ribbon', () => {
  it('uses the banks and the shallow inside margin, even when the entire routing pixel is water', () => {
    const gravel = stones();
    const wet = gravel.filter(p => p.wet);
    expect(wet.length).toBeGreaterThan(5);
    expect(gravel.filter(p => !p.wet && Math.abs(p.y - 4) <= 3.5).length).toBeGreaterThan(5);
    for (const p of gravel) {
      expect(p.z).toBeCloseTo(source.height(p.x, p.y)!, 4);
      if (p.wet) {
        expect(Math.abs(p.y - 4)).toBeGreaterThanOrEqual(1.05);
        expect(Math.abs(p.y - 4)).toBeLessThanOrEqual(2);
      } else expect(Math.abs(p.y - 4)).toBeGreaterThan(2);
    }
    expect(stones()).toEqual(gravel);
  });

  it('excludes standing water and sea even over a running segment, and leaves marshes, towns and bridges clear', () => {
    for (const code of [1, 2]) expect(stones({ water: treeWater({ raster: { ...raster, water: Uint8Array.of(code) }, rivers }) })).toHaveLength(0);
    expect(stones({ water: treeWater({ raster }) })).toHaveLength(0);
    for (const cls of [1, 7, 8, 10, 12]) expect(stones({ occupation: { ...field, rgba: Uint8Array.of(255, 0, cls, 255) } }, 2)).toHaveLength(0);
    const ways = [
      {
        path: [
          { x: 5, y: 0 },
          { x: 5, y: 8 },
        ],
        half: 3,
      },
    ];
    const bridge = stones({ occupation: { ...field, rgba: Uint8Array.of(0, 0, 0, 255), ways } });
    expect(bridge.some(p => p.wet)).toBe(true);
    expect(bridge.every(p => Math.abs(p.x - 5) > 3 + p.radius)).toBe(true);
  });

  it('keeps stones on the dry banks of major rivers, including tributary mouths', () => {
    // The lower bank is at y=2, with a tributary crossing the channel.
    for (const width of [60, 110]) {
      const centre = 2 + width / 2;
      const main = [0, centre, 1024, centre, width, width, 1, 0, 0];
      const gravel = stones({ water: treeWater({ raster, rivers: Float32Array.of(...main, ...rivers) }) });
      expect(gravel.length).toBeGreaterThan(10);
      expect(gravel.every(p => !p.wet && p.y < 2)).toBe(true);
    }
  });

  it('uses only dry shores beside the sea and lakes without river segments', () => {
    for (const code of [1, 2]) {
      const water = new Uint8Array(256 * 256);
      water.fill(code, 256);
      const gravel = stones({ water: treeWater({ raster: { n: 256, width: 1024, water } }), height: () => 0.45 });
      expect(gravel.length).toBeGreaterThan(10);
      expect(gravel.every(p => !p.wet && p.y >= 2.5 && p.y < 4)).toBe(true);
    }
  });

  it('reaches low streams through meadows, pastures and commons', () => {
    for (const cls of [2, 3, 6]) {
      const occupation = { ...field, rgba: Uint8Array.of(0, 0, cls, 255) };
      const gravel = stones({ occupation, height: () => 0.4 });
      expect(gravel.filter(p => p.wet).length).toBeGreaterThan(10);
      expect(gravel.filter(p => !p.wet).length).toBeGreaterThan(10);
      expect(stones({ occupation, height: () => 0.4, water: () => 0 })).toHaveLength(0);
    }
  });

  it('keeps only occasional small pockets among uninterrupted grass and under trees', () => {
    const water = () => 0;
    const plain = stones({ water }, 128);
    const woods = stones({ water, occupation: { ...field, rgba: Uint8Array.of(0, 255, 0, 255) } }, 128);
    expect(woods).toEqual(plain);
    expect(plain.length).toBeGreaterThan(4);
    expect(plain.length).toBeLessThan(80);
    for (const cls of [2, 3, 6]) {
      expect(stones({ water, occupation: { ...field, rgba: Uint8Array.of(0, 0, cls, 255) } }, 128)).toEqual(plain);
    }
    expect(plain.every(p => !p.wet && p.radius < 0.09)).toBe(true);
  });
});
