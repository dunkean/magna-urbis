import { describe, expect, it } from 'vitest';
import type { TreeInputs } from '../src/render/terrain3dTrees';
import { COVER_SIDE, groundCoverSteps, screeMesh } from '../src/render/world/groundCover';
import { BANK_STRIDE } from '../src/render/world/bankPlants';

const field = { x: 0, y: 0, width: 500, n: 1, rgba: new Uint8Array(4), key: 'm' };
const summer: TreeInputs = { field, seed: 27, climate: { temperature: 14, precipitation: 890 }, season: 0.5, zone: 1, renderV2: 1, water: () => 0, height: () => 22 };
function patch(change: Partial<TreeInputs> = {}, x = 0) {
  const steps = groundCoverSteps({ ...summer, ...change }, x, 0);
  let v = steps.next();
  while (!v.done) v = steps.next();
  return v.value;
}
describe('dry ground around the eye', () => {
  it('revisiting a patch restores the same plants even after other patches were requested', () => {
    const first = patch();
    expect(first.grass).toBeGreaterThan(35);
    expect(patch({}, 1).data).not.toEqual(first.data);
    expect(patch().data).toEqual(first.data);
    expect(first.data.length).toBe(first.count * BANK_STRIDE);
    for (let i = 0; i < first.count; i++) {
      const offset = i * BANK_STRIDE;
      expect(first.data[offset]).toBeGreaterThan(0);
      expect(first.data[offset + 1]).toBeLessThan(COVER_SIDE);
      expect(first.data[offset + 5]).toBe(i < first.grass ? 3 : 2);
    }
  });
  it('keeps cultivated fields low, stone-free and oriented along the parcel rows', () => {
    const crop = (axis: number) => patch({ occupation: { ...field, rgba: Uint8Array.of(0, 0, 1, 255), detail: { ...field, rgba: Uint8Array.of(0, axis, 255, 255) } } });
    const east = crop(128);
    expect(east.grass).toBeGreaterThan(10);
    expect(east.grass).toBe(east.count);
    expect(east.data).not.toEqual(crop(0).data);
    for (let i = 3; i < east.data.length; i += BANK_STRIDE) expect(east.data[i]).toBeLessThan(0.3);
  });
  it('leaves roads, foundations, water and map edges clear', () => {
    for (const cls of [4, 5, 7, 8, 9, 11, 12, 13]) expect(patch({ occupation: { ...field, rgba: Uint8Array.of(0, 0, cls, 255) } }).count).toBe(0);
    expect(patch({ water: () => 1 }).count).toBe(0);
    expect(patch({ height: () => undefined }).count).toBe(0);
    expect(patch({}, 64).count).toBe(0);
  });
  it('exposes stones instead of grass on steep scree, with valid indexed geometry', () => {
    const steep = patch({ slope: () => 0.95 });
    expect(steep.grass).toBe(0);
    expect(steep.count).toBeGreaterThan(5);
    const mesh = screeMesh();
    expect(Math.max(...mesh.indices)).toBe(mesh.vertices.length / 4 - 1);
    expect(mesh.indices.length % 3).toBe(0);
  });
});
