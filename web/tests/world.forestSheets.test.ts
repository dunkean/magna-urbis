import { describe, expect, it } from 'vitest';
import { FOREST_FS, FOREST_MESHES, FOREST_VS } from '../src/render/world/forestSheets';
import { FOREST_TIPS } from '../src/render/world/forest/tips';
import { TREE_MESHES } from '../src/render/world/treesShader';

describe('spatial Satellite profiles', () => {
  it('keeps the umbrella above the exposed fork in both the mesh and the distant ray intersection', () => {
    const table = FOREST_VS.match(/float tableOffset[^{}]+\{\s*if\(row==3\.\)return ([.\d]+);\s*if\(row==6\.\)return ([.\d]+);[^}]+\}/)!;
    expect(FOREST_FS).toContain(table[0]);
    for (const offset of table.slice(1).map(Number)) {
      const meshHeight = (1.94 * offset + 0.97) / 1.94;
      expect(meshHeight).toBeCloseTo(0.5 + offset);
      expect(meshHeight).toBeGreaterThan(0.75);
      expect(meshHeight).toBeLessThan(0.95);
    }
    expect(FOREST_VS).toContain('if(acacia&&!full&&layer!=1)');
    expect(FOREST_VS).toContain('if(axis==2)depth=1.94*tableOffset(row)');
    expect(table[0]).toContain('if(uUltraForest==0)return 0.');
    expect(table[0]).toContain('if(row>=7.)return row==7.?.25:.28;');
    expect(FOREST_FS).toContain('float planZ=tableOffset(crownAxes.y)*height');
    expect(FOREST_FS).toContain('axis==2?planZ:0.');
  });

  it('keeps all three instanced ranges inside their previous triangle and index budgets', () => {
    expect(FOREST_MESHES.map(m => m.indices.length / 3)).toEqual([126, 30, 6]);
    for (const [level, mesh] of FOREST_MESHES.entries()) {
      expect(mesh.indices.length).toBeLessThanOrEqual(TREE_MESHES[level].indices.length);
      expect(Math.max(...mesh.indices)).toBeLessThan(mesh.vertices.length / 4);
      expect(mesh.vertices.every(Number.isFinite)).toBe(true);
    }
  });

  it('places 24 unique sprays on the generated scaffold of each close tree', () => {
    expect(FOREST_TIPS).toHaveLength(9 * 24 * 3);
    expect(FOREST_TIPS.every(n => n >= -1 && n <= 1)).toBe(true);
    for (let row = 0; row < 9; row++) {
      const centres = Array.from({ length: 24 }, (_, i) => FOREST_TIPS.slice(row * 72 + 3 * i, row * 72 + 3 * i + 3).join());
      expect(new Set(centres).size).toBe(24);
    }
    const leaves = FOREST_MESHES[0].vertices.slice(-24 * 16);
    for (let i = 0; i < 24; i++) expect(leaves.slice(i * 16, i * 16 + 16).filter((_, j) => j % 4 === 1)).toEqual(Array(4).fill(30 + i));
  });

  it('can draw a palm or an orchard tree in a mixed range with the original profile vertices', () => {
    for (const mesh of FOREST_MESHES) {
      expect(mesh.indices.slice(0, 18).map(i => mesh.vertices[i * 4])).toEqual(TREE_MESHES[2].indices);
      expect(mesh.indices.slice(18).every(i => mesh.vertices[4 * i] < 0)).toBe(true);
    }
  });

  it('anchors every section to a complete sheet and every root ring to the next', () => {
    for (const [level, mesh] of FOREST_MESHES.entries()) {
      const markers = level === 2 ? [10, 11, 12] : [13, 14, 15, 16, 17, 18, 20];
      const cards = markers.length;
      for (let card = 0; card < cards; card++) {
        const vertices = mesh.vertices.slice(card * 16, card * 16 + 16);
        expect(vertices.filter((_, i) => i % 4 === 1)).toEqual(Array(4).fill(markers[card]));
        expect(vertices.filter((_, i) => i % 4 >= 2)).toEqual([0, 0, 1, 0, 0, 1, 1, 1]);
      }
      const sides = [8, 4, 0][level];
      const stem = mesh.vertices.slice(cards * 16, cards * 16 + sides * [5, 3, 0][level] * 4);
      for (let i = 0; i < stem.length; i += sides * 4) {
        const ring = stem.slice(i, i + sides * 4);
        const adjacent = mesh.indices.slice(cards * 6 + (i / 4) * 6, cards * 6 + (i / 4 + sides) * 6);
        expect(new Set(ring.filter((_, j) => j % 4 === 1)).size).toBe(1);
        if (ring[1] < 25) expect(new Set(adjacent).size).toBe(sides * 2);
      }
    }
  });
});
