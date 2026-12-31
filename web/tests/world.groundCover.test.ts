import { describe, expect, it } from 'vitest';
import type { TreeInputs } from '../src/render/terrain3dTrees';
import { COVER_SIDE, groundCoverSteps, screeMesh } from '../src/render/world/groundCover';
import { BANK_STRIDE } from '../src/render/world/bankPlants';
import { mineralPatch, SURFACE } from '../src/render/world/sward';

const field = { x: 0, y: 0, width: 500, n: 1, rgba: new Uint8Array(4), key: 'm' };
const summer: TreeInputs = { field, seed: 27, climate: { temperature: 14, precipitation: 890 }, season: 0.5, zone: 1, renderV2: 1, water: () => 0, height: () => 22 };
function patch(change: Partial<TreeInputs> = {}, x = 0) {
  const steps = groundCoverSteps({ ...summer, ...change }, x, 0);
  let v = steps.next();
  while (!v.done) v = steps.next();
  return v.value;
}
describe('dry ground around the eye', () => {
  it('keeps salt crusts bare and scatters small stones on open desert and tundra', () => {
    // At the origin all noise fields vanish. A 50 m depression on
    // the steppe reaches the salt rim, a level plateau stays fertile.
    const steppe = { ...summer, climateZone: 'steppe' } as const;
    const basin = { ...steppe, height: (x: number, y: number) => (x > 200 || y > 200 ? 122 : 22) };
    expect(mineralPatch(basin, 0, 0, COVER_SIDE)?.(0, 0, 22, 0)).toBe(SURFACE.sandOrSalt);
    expect(mineralPatch(steppe, 0, 0, COVER_SIDE)?.(0, 0, 22, 0)).toBe(SURFACE.soil);
    expect(patch(basin).grass).toBeLessThan(patch(steppe).grass);
    const occupation = { ...field, rgba: Uint8Array.of(0, 0, 6, 255) };
    expect(patch({ ...basin, occupation }).grass).toBeLessThan(patch({ ...steppe, occupation }).grass);
    for (const climateZone of ['arctic', 'desert'] as const) {
      let stones = 0;
      for (let x = 0; x < 12; x++) {
        const block = patch({ climateZone }, x);
        if (climateZone === 'desert') expect(block.grass).toBe(0);
        stones += block.count - block.grass;
      }
      expect(stones).toBeGreaterThan(0);
      expect(stones).toBeLessThan(80);
    }
  });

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
  it('keeps grassy slopes as densely covered as the plain', () => {
    for (const grade of [0, 0.25, 0.5, 0.7]) {
      const bank = patch({ slope: () => grade, height: x => 22 + x * grade });
      expect(bank.count - bank.grass).toBeLessThan(12);
      expect(bank.grass).toBe(patch().grass);
      expect(bank.grass).toBeGreaterThan(200);
      expect(bank.grass).toBeLessThanOrEqual(400);
    }
    const dry = patch({ climate: { temperature: 27, precipitation: 90 }, slope: () => 0.23 });
    expect(dry.count - dry.grass).toBeLessThan(12);
  });
  it('limits loose stones to small groups on scree and keeps the cliff clear', () => {
    const rocks: [number, number][] = [];
    for (let bx = 0; bx < 8; bx++) {
      const steep = patch({ slope: () => 0.95 }, bx);
      expect(steep.grass).toBe(0);
      for (let i = 0; i < steep.data.length; i += BANK_STRIDE) {
        rocks.push([steep.data[i] + bx * COVER_SIDE, steep.data[i + 1]]);
        expect(steep.data[i + 4]).toBeLessThan(0.33);
      }
    }
    expect(rocks.length).toBeGreaterThan(20);
    expect(rocks.length).toBeLessThan(8 * 38);
    const grouped = rocks.filter(([x, y], i) => rocks.some(([u, v], j) => i !== j && Math.hypot(x - u, y - v) < 1));
    expect(grouped.length).toBeGreaterThan(rocks.length * 0.6);
    expect(patch({ slope: () => 1 }).count).toBe(0);
    const mesh = screeMesh();
    expect(Math.max(...mesh.indices)).toBe(mesh.vertices.length / 4 - 1);
    expect(mesh.indices.length % 3).toBe(0);
  });
  it('recognises the foot of a cliff and dry shingle without spreading onto sand, water or farmland', () => {
    const beach = { ...field, beach: { x: 0, y: 0, width: 500, n: 1, data: Uint8Array.of(255) } };
    const shore = { field: beach, height: () => 2, slope: () => 0.24 };
    let toe = 0,
      shingle = 0;
    for (let bx = 0; bx < 6; bx++) {
      const edge = patch({ slope: (_, y) => (y < 8 ? 0.52 : 1.15) }, bx);
      toe += edge.count - edge.grass;
      const block = patch(shore, bx);
      expect(block.grass).toBe(0);
      shingle += block.count;
    }
    expect(toe).toBeGreaterThan(0);
    expect(shingle).toBeGreaterThan(0);
    expect(patch({ ...shore, slope: () => 0 }).count).toBe(0);
    expect(patch({ ...shore, water: () => 1 }).count).toBe(0);
    for (const cls of [1, 2, 3, 6]) {
      const protectedGround = patch({ ...shore, occupation: { ...field, rgba: Uint8Array.of(255, 0, cls, 255) } });
      expect(protectedGround.grass).toBe(protectedGround.count);
    }
  });
});
