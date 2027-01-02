import { describe, expect, it } from 'vitest';
import enclosures from '../../rust/crates/core/src/urban/enclosures.json';
import table from '../src/render/boundaryWalls.json';
import { townWall, wallChart, yardWall, yardWallCultures } from '../src/render/boundaryWalls';
import { city3dLotEnclosures } from '../src/render/city3d/yards';
import { city3dWalls } from '../src/render/city3d/walls';
import { eachBuildingTriangle, type BuildingTriangle } from '../src/render/urbanBuildingGeometry';
import type { Enclosure } from '../../rust/bridge/urban';
import type { YardBoundary } from '../src/render/cityLotEnclosures';
import type { PlacedBuilding } from '../../rust/bridge/urbanArchitecture';

const faces = (buildings: readonly PlacedBuilding[]): BuildingTriangle[] => {
  const out: BuildingTriangle[] = [];
  for (const b of buildings) eachBuildingTriangle(b, t => out.push(t));
  return out;
};
const wall = (culture: string, x = 60): YardBoundary => ({
  material: 'wall',
  culture,
  side: 'front',
  height: 1.5,
  path: [
    { x: 0, y: 0 },
    { x, y: 0 },
  ],
});
/** Chart metres per metre along a vertical edge of a face, or undefined. */
const drop = (t: BuildingTriangle): number | undefined => {
  for (let i = 0; i < 3; i++) {
    const a = t.points[i],
      b = t.points[(i + 1) % 3];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9 && Math.abs(a[2] - b[2]) > 0.5) return Math.abs(t.chart![i][1] - t.chart![(i + 1) % 3][1]) / Math.abs(a[2] - b[2]);
  }
  return undefined;
};

describe('boundary walls by culture', () => {
  it('describes the yard wall of every culture that builds one, each once', () => {
    const walled = new Set<string>();
    for (const group of Object.values(enclosures.groups))
      for (const culture of group.cultures) {
        const own = (enclosures.cultures as Record<string, { material?: string }>)[culture];
        if ((own?.material ?? group.material) === 'wall') walled.add(culture);
      }
    expect([...walled].filter(c => !yardWallCultures().has(c))).toEqual([]);
    const listed = Object.values(table.yards).flatMap(w => w.cultures);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it('keeps the courses at their own height whatever the length and height of the wall', () => {
    for (const culture of ['hanseatic', 'italian-comune', 'ksar-oasis']) {
      const scale = wallChart(culture, yardWall(culture))[1];
      for (const t of faces(city3dLotEnclosures([wall(culture)], x => x / 20))) {
        expect(t.chart).toHaveLength(3);
        const k = drop(t);
        if (k !== undefined) expect(k).toBeCloseTo(scale, 6);
      }
    }
    const [along, down] = wallChart('hanseatic', yardWall('hanseatic'));
    expect([along, down].map(k => (36 * k) / 3)).toEqual([1, 1].map(() => expect.closeTo(1 / 0.105, 6)));
  });

  it('goes down a slope by level steps, or by one straight line, without waves', () => {
    const bumpy = (x: number): number => x / 10 + 0.05 * Math.sin(x);
    const ridge = (culture: string): number[] => {
      const top = new Map<number, number>();
      for (const t of faces(city3dLotEnclosures([wall(culture)], bumpy))) for (const [x, y, z] of t.points) if (Math.abs(y) < 1e-9) top.set(x, Math.max(z, top.get(x) ?? -Infinity));
      return [...top].sort((a, b) => a[0] - b[0]).map(p => p[1]);
    };
    const levels = new Set(ridge('hanseatic').map(z => z.toFixed(4)));
    expect(levels.size).toBeGreaterThan(10);
    expect(levels.size).toBeLessThan(40);
    expect(ridge('italian-comune').length).toBe(2);
  });

  it('builds the town wall of the brick cultures in brick, its courses running on between its pieces', () => {
    expect(townWall('hanseatic', 'stone')?.material).toBe('brick');
    expect(townWall('european-organic', 'stone')?.material).toBe('stone');
    const town: Enclosure = {
      kind: 'wall',
      material: 'stone',
      height_m: 7,
      curtain_width_m: 3,
      gates: [],
      path: [
        { x: 0, y: 0 },
        { x: 400, y: 0 },
        { x: 400, y: 300 },
        { x: 0, y: 300 },
      ],
    };
    const brick = faces(city3dWalls([town], () => 0, 'w', 'hanseatic')).filter(t => t.material?.startsWith('city3d:wall:'));
    expect(brick.length).toBeGreaterThan(0);
    expect(brick.every(t => t.material!.startsWith('city3d:wall:brick') && t.chart)).toBe(true);
    // The outer face of the south side: one place per metre, past the joints between the pieces.
    const k = wallChart('hanseatic', townWall('hanseatic', 'stone')!)[0];
    for (const t of brick) if (t.normal[1] < -0.99) for (const [i, p] of t.points.entries()) if (Math.abs(p[1] + 1.5) < 1e-6 && p[0] > 10 && p[0] < 390) expect((t.chart![i][0] / k - p[0] + 4000) % 1400).toBeCloseTo(4000 % 1400, 1);
  });
});
