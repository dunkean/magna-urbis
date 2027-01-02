import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FOREST_MESHES } from '../src/render/world/forestSheets';
import { FOREST_LIMBS, FOREST_SPRAYS, FOREST_TRUNK } from '../src/render/world/forestSprays';
import { TREE_SPECIES } from '../src/render/vegetation/species';
import { sizeWithin, standingShare } from '../src/render/world/treesNear';
import { TREE_MESHES } from '../src/render/world/treesShader';

describe('spatial Satellite profiles', () => {
  it('keeps the card ranges inside their previous triangle budgets and counts the boughs and sprays of the nearest trees', () => {
    expect(FOREST_MESHES.map(m => m.indices.length / 3)).toEqual([70, 22, 6, 102 + 2 * (FOREST_LIMBS - FOREST_TRUNK + FOREST_SPRAYS)]);
    for (const [level, mesh] of FOREST_MESHES.entries()) {
      if (level === 1 || level === 2) expect(mesh.indices.length).toBeLessThanOrEqual(TREE_MESHES[level].indices.length);
      expect(Math.max(...mesh.indices)).toBeLessThan(mesh.vertices.length / 4);
      expect(mesh.vertices.every(Number.isFinite)).toBe(true);
    }
  });

  it('bakes distinct sprays all over the crown of every species', () => {
    const table = readFileSync(new URL('../src/render/world/forest/species/sprays.bin', import.meta.url)),
      row = 12 * (FOREST_LIMBS + FOREST_SPRAYS);
    expect(table).toHaveLength(row * TREE_SPECIES.length);
    for (const id of TREE_SPECIES.keys()) {
      const bytes = table.subarray(id * row, (id + 1) * row);
      expect(bytes.some(Boolean), TREE_SPECIES[id]).toBe(id > 0);
      // A tree with fewer end branches leaves the rest of its row empty: a length of zero draws nothing.
      const items = Array.from({ length: FOREST_SPRAYS }, (_, i) => [...bytes.slice(12 * (FOREST_LIMBS + i), 12 * (FOREST_LIMBS + i + 1))]),
        centres = items.filter(item => item[11]);
      // Columns of cactus carry none.
      if (!centres.length) continue;
      expect(centres.length).toBeGreaterThan(85);
      expect(new Set(centres.map(c => c.slice(0, 3).join())).size).toBe(centres.length);
      const sides = new Set(centres.slice(0, 80).map(([x, y]) => `${x > 127},${y > 127}`));
      expect(sides.size).toBe(4);
    }
  });

  it('asks for larger trees when too many are near, without a step', () => {
    const counts = new Uint32Array(96).fill(10);
    expect(sizeWithin(counts, 100, 1e6, 44)).toBe(44);
    const sizes = [20000, 20100, 20200].map(budget => sizeWithin(counts, 100, budget, 44));
    expect(sizes[0]).toBeGreaterThan(sizes[1]);
    expect(sizes[0] / sizes[2]).toBeLessThan(1.02);
  });

  it('can draw a palm or an orchard tree in a mixed range with the original profile vertices', () => {
    for (const mesh of FOREST_MESHES) {
      expect(mesh.indices.slice(0, 18).map(i => mesh.vertices[i * 4])).toEqual(TREE_MESHES[2].indices);
      expect(mesh.indices.slice(18).every(i => mesh.vertices[4 * i] < 0)).toBe(true);
    }
  });

  it('anchors every section to a complete sheet and every root ring to the next', () => {
    for (const [level, mesh] of FOREST_MESHES.entries()) {
      const markers = [10, 11, 12];
      const cards = markers.length;
      for (let card = 0; card < cards; card++) {
        const vertices = mesh.vertices.slice(card * 16, card * 16 + 16);
        expect(vertices.filter((_, i) => i % 4 === 1)).toEqual(Array(4).fill(markers[card]));
        expect(vertices.filter((_, i) => i % 4 >= 2)).toEqual([0, 0, 1, 0, 0, 1, 1, 1]);
      }
      const sides = [8, 4, 0, 8][level];
      const stem = mesh.vertices.slice(cards * 16, cards * 16 + sides * [5, 3, 0, 7][level] * 4);
      for (let i = 0; i < stem.length; i += sides * 4) {
        const ring = stem.slice(i, i + sides * 4);
        const adjacent = mesh.indices.slice(cards * 6 + (i / 4) * 6, cards * 6 + (i / 4 + sides) * 6);
        expect(new Set(ring.filter((_, j) => j % 4 === 1)).size).toBe(1);
        if (ring[1] < 25) expect(new Set(adjacent).size).toBe(sides * 2);
      }
    }
  });

  it('keeps the pictures from above until the view tilts', () => {
    expect(standingShare(0.2)).toBe(0);
    expect(standingShare(0.95)).toBe(1);
  });
});
