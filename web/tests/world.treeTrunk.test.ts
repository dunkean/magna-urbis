import { describe, expect, it } from 'vitest';
import { TREE_MESHES, WORLD_TREE_FS, WORLD_TREE_VS } from '../src/render/world/treesShader';

describe('Satellite Maximal trunk', () => {
  it('reserves the five sections for the near physical mesh only', () => {
    expect(TREE_MESHES.map(mesh => mesh.indices.length / 3)).toEqual([130, 36, 6]);
    expect(WORLD_TREE_VS).toContain('uExtraFoliage&&uModelledCrown&&uSegments==10&&!palm&&uPaper.a==0.');
    expect(WORLD_TREE_VS).toContain('trunk=id<0||(sculpt&&id<=2)');
    expect(WORLD_TREE_FS).toContain('uExtraFoliage&&uModelledCrown&&crownAxes.w== -2.');
  });

  it('keeps every joint closed around the bole and assigns the underside to the crown', () => {
    const { indices, vertices, segments } = TREE_MESHES[0];
    const ring = (vertex: number) => vertices[vertex * 4];
    const sections = new Map<number, number>();
    const edges = new Map<string, number>();
    for (let i = 0; i < indices.length; i += 3) {
      const triangle = indices.slice(i, i + 3);
      // Flat crown axes come from the provoking vertex. Both triangles
      // joining the collar to the first proxy rim must run the crown shader.
      const top = ring(triangle[2]);
      expect(top).toBe(Math.max(...triangle.map(ring)));
      sections.set(top, (sections.get(top) ?? 0) + 1);
      for (let j = 0; j < 3; j++) {
        const a = triangle[j],
          b = triangle[(j + 1) % 3];
        if (ring(a) === -2 && ring(b) === -2) continue;
        const key = [Math.min(a, b), Math.max(a, b)].join(',');
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    expect([...sections]).toEqual([
      [-1, 20],
      [0, 20],
      [1, 20],
      [2, 20],
      [3, 20],
      [4, 20],
      [5, 10],
    ]);
    expect([...edges.values()].every(count => count === 2)).toBe(true);
    // The projected crown must fit even between two adjacent rim vertices.
    expect(1.16 * Math.cos(Math.PI / segments)).toBeGreaterThan(1.04);
  });
});
