import { describe, expect, it } from 'vitest';
import type { Layout, Quay } from '../../rust/bridge/urban';
import { city3dQuays } from '../src/render/city3dQuays';
import { eachBuildingTriangle } from '../src/render/urbanBuildingGeometry';

describe('market stall frame', () => {
  it.each(['canvas', 'mat'])('supports a rotated %s awning at all four corners on sloping terrain', material => {
    const at = (u: number, v: number) => ({ x: 10 + 0.8 * u - 0.6 * v, y: 30 + 0.6 * u + 0.8 * v });
    const ground = (x: number) => 4 + x * 0.06;
    const shape = { outer: [at(0, 0), at(3.2, 0), at(3.2, 2.2), at(0, 2.2)], holes: [] };
    const stall: Quay = { kind: 'stall', material, deck_z_m: 25, shape };
    const layout = { culture: 'hanseatic', structure: { furniture: [stall] } } as unknown as Layout;
    const [building] = city3dQuays([layout], ground, () => 50);
    expect(building.footprint).toEqual([shape]);
    const [awning, ...frame] = building.volumes;
    const posts = frame.filter(v => v.id.includes(':post:'));
    expect(posts).toHaveLength(4);
    const corners = new Set<number>();
    for (const post of posts) {
      const [a, b, c] = post.footprint[0].outer;
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeCloseTo(0.1);
      const x = (a.x + c.x) / 2,
        y = (a.y + c.y) / 2;
      corners.add(shape.outer.findIndex(p => Math.hypot(p.x - x, p.y - y) < 0.3));
      expect(post.z_m).toBeLessThan(ground(x));
      expect(post.z_m + post.wall_height_m).toBeGreaterThanOrEqual(awning.z_m);
      expect(post.z_m + post.wall_height_m).toBeLessThan(awning.z_m + awning.wall_height_m);
    }
    expect(corners).toEqual(new Set([0, 1, 2, 3]));
    const counter = frame.find(v => v.id.endsWith(':counter'))!;
    expect(counter.z_m + counter.wall_height_m).toBeCloseTo(ground(at(1.6, 1.1).x) + 0.9);
    expect(counter.materials.coating).toContain('timber');
    let triangles = 0;
    eachBuildingTriangle(building, () => triangles++);
    expect(triangles).toBeGreaterThanOrEqual(70);
    expect(triangles).toBeLessThanOrEqual(74);
  });
});
