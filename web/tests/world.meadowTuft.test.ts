import { describe, expect, it } from 'vitest';
import { meadowTuftMesh } from '../src/render/world/meadowTuft';

describe('near-ground meadow geometry', () => {
  it('keeps seven independently rooted blades within the tuft triangle budget', () => {
    const { vertices, indices } = meadowTuftMesh();
    expect(vertices.length % 4).toBe(0);
    expect(vertices.every(Number.isFinite)).toBe(true);
    expect(indices.length % 3).toBe(0);
    expect(indices.length / 3).toBeLessThanOrEqual(28);
    expect(new Set(indices).size).toBe(vertices.length / 4);
    const roots = new Set<number>(),
      tips = new Set<number>();
    for (let i = 0; i < vertices.length; i += 4) {
      const [seed, side, height] = vertices.slice(i, i + 3);
      if (height === 0) roots.add(seed);
      if (height === 1 && side === 0) tips.add(seed);
    }
    expect(roots.size).toBe(7);
    expect(tips).toEqual(roots);
    for (let i = 0; i < indices.length; i += 3) {
      const triangle = indices.slice(i, i + 3);
      expect(new Set(triangle).size).toBe(3);
      expect(triangle.every(v => Number.isInteger(v) && v >= 0 && v < vertices.length / 4)).toBe(true);
      expect(new Set(triangle.map(v => vertices[4 * v])).size).toBe(1);
    }
  });

  it('joins the folded seed head to the central stem and point on both sides', () => {
    const { vertices, indices } = meadowTuftMesh();
    const neighbours = new Set<number>();
    for (let i = 0; i < indices.length; i += 3) {
      const triangle = indices.slice(i, i + 3);
      const ridge = triangle.find(v => vertices[4 * v] === 0 && vertices[4 * v + 1] === 0 && vertices[4 * v + 2] < 1);
      if (ridge !== undefined) for (const v of triangle) if (v !== ridge) neighbours.add(v);
    }
    expect(neighbours.size).toBe(5);
    expect(new Set([...neighbours].map(v => vertices[4 * v + 1]))).toEqual(new Set([-1, 0, 1]));
    expect(new Set([...neighbours].map(v => vertices[4 * v + 2]))).toEqual(new Set([0.76, 0.89, 1]));
  });
});
