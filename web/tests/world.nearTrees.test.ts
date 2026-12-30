import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NearestCrowns, nearRow, readNearModels } from '../src/render/world/nearTrees';
import { TREE_PALM } from '../src/render/terrain3dTrees';

describe('Ultra walk trees', () => {
  it('keeps nine independent indexed models within the shared upload budget', () => {
    const file = readFileSync('src/render/world/forest/near.mesh');
    const { counts, wood, offsets, indices, vertices } = readNearModels(new Uint8Array(file).buffer);
    let next = 0;
    for (let i = 0; i < 9; i++) {
      const start = offsets[i] / 4;
      const row = indices.subarray(start, start + counts[i]);
      expect(row.subarray(0, wood[i]).every(v => vertices[v * 10 + 3] === 0)).toBe(true);
      expect(row.subarray(wood[i]).every(v => vertices[v * 10 + 3] > 0)).toBe(true);
      expect(row.length / 3).toBeGreaterThan(15000);
      expect(row.reduce((low, v) => Math.min(low, v), Infinity)).toBe(next);
      next = row.reduce((high, v) => Math.max(high, v), 0) + 1;
    }
    expect(next * 10).toBe(vertices.length);
    expect(() => readNearModels(new ArrayBuffer(36))).toThrow();
  });

  it('gives close trees priority across block seams and holds nearly tied roots', () => {
    const near = new NearestCrowns(), a = new Uint8Array(48), b = new Uint8Array(2);
    a[47] = 1;
    near.begin();
    for (let i = 0; i < 48; i++) near.offer(a, i, 100 + i);
    near.offer(b, 0, 2);
    near.offer(b, 1, 150);
    a.fill(0);
    near.finish();
    expect(b).toEqual(new Uint8Array([1, 0]));
    expect(a[47]).toBe(1);
    expect(a[46]).toBe(0);
    expect(a.reduce((sum, n) => sum + n, 0)).toBe(47);
  });

  it('preserves the profile rows of palms, firs, acacias and broadleaves', () => {
    const rows = (form: number, flags = 0) => [0, .1, .2].map(phase => nearRow(form, flags, phase));
    expect(rows(0)).toEqual([0, 1, 2]);
    expect(rows(1)).toEqual([4, 4, 5]);
    expect(rows(2)).toEqual([3, 3, 6]);
    expect(rows(3)).toEqual(rows(1));
    expect(rows(2, TREE_PALM)).toEqual([7, 7, 8]);
  });
});
