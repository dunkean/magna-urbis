import { describe, expect, it } from 'vitest';
import { FOREST_MESHES } from '../src/render/world/forestSheets';
import { TREE_PROFILES } from '../src/render/world/treeProfiles';
import { TREE_MESHES, WORLD_TREE_FS, WORLD_TREE_VS } from '../src/render/world/treesShader';

describe('Satellite trees beyond the detailed prefixes', () => {
  it('uses a single full quad per root in both looks, with no overlapping triangles', () => {
    expect(TREE_PROFILES).toHaveLength(2);
    for (const mesh of TREE_PROFILES) {
      expect(mesh.segments).toBe(0);
      expect(mesh.vertices).toHaveLength(16);
      expect(mesh.indices).toEqual([0, 1, 2, 1, 3, 2]);
      expect(mesh.vertices.filter((_, i) => i % 4 >= 2)).toEqual([0, 0, 1, 0, 0, 1, 1, 1]);
      expect(mesh.vertices.filter((_, i) => i % 4 === 0)).toEqual([4, 5, 8, 9]);
    }
    expect(TREE_MESHES.map(m => m.indices.length / 3)).toEqual([130, 36, 6]);
    expect(FOREST_MESHES.map(m => m.indices.length / 3)).toEqual([130, 34, 6]);
  });

  it('reserves distinct markers outside the atlas and keeps the specialist palm and orchard paths', () => {
    const used = new Set(FOREST_MESHES.flatMap(mesh => mesh.vertices.filter((_, i) => i % 4 === 1)));
    for (const [i, mesh] of TREE_PROFILES.entries()) {
      const marker = i ? 22 : 9;
      expect(used.has(marker)).toBe(false);
      expect(mesh.vertices.filter((_, j) => j % 4 === 1)).toEqual(Array(4).fill(marker));
      expect(WORLD_TREE_VS).toContain(`meshVertex.y==${marker}.`);
    }
    expect(WORLD_TREE_FS).toContain('grain.z<0.&&!palm&&!fruit');
    expect(WORLD_TREE_FS).toContain('profileMiss()');
  });

  it('samples the three complete profile cells of the existing atlas and writes only the nearest hit', () => {
    const cards = FOREST_MESHES[2].vertices.filter((_, i) => i % 16 === 1);
    expect(cards.map(marker => 4 * (marker - 10) + 3)).toEqual([3, 7, 11]);
    expect(WORLD_TREE_FS).toContain('float(4*axis+3)');
    expect(WORLD_TREE_FS).toContain('if(t<=0.||t>=best)continue');
    expect(WORLD_TREE_FS).toContain('eye+best*ray');
  });
});
