import { describe, expect, it } from 'vitest';
import type { Point } from '../../../rust/bridge/urban';
import type { World } from '../../src/gen/types';
import { gridMeasure, tableScene, uvttDocument, uvttFrame } from '../../src/v2/uvtt';
import { fileName, foundryScene } from '../../src/v2/vttFormats';
import { battleObjects, eavesWalls, openRing, WALKED } from '../../src/v2/vttScene';

const ring = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
const house = (id: string, outers: Point[][], entrance: Point, role = 'dwelling.house') => ({ id, parcel_id: id, function: 'domestic', footprint: outers.map(outer => ({ outer, holes: [] })), entrance, programme: { role } });
/** Two houses wall to wall, an inn of two wings and a barn, along a street that runs at y = 40. */
function town(turn = (points: Point[]): Point[] => points): World {
  const buildings = [
    house('left', [turn(ring(20, 20, 10, 12))], { x: 25, y: 38 }),
    house('right', [turn(ring(30, 20, 10, 12))], { x: 35, y: 38 }),
    house('inn', [turn(ring(50, 20, 12, 8)), turn(ring(50, 28, 6, 8))], { x: 53, y: 38 }, 'commerce.inn'),
    house('barn', [turn(ring(20, 48, 14, 10))], { x: 27, y: 42 }, 'storage.barn'),
  ];
  const street = {
    path: [
      { x: 0, y: 40 },
      { x: 200, y: 40 },
    ],
    widths: [6],
    rank: 1,
    role: 'street',
  };
  const layout = { key: 'main', culture: 'european-organic', center: { x: 40, y: 40 }, quarters: [], streets: [street], blocks: [], warnings: [] };
  return { stats: {}, debug: { v2RustCities: { main: { layouts: [layout], scene: { buildings } } } } } as unknown as World;
}
const RECT = { x: 0, y: 0, width: 90, height: 60 };
const frame = uvttFrame(RECT, 1800, 1.5);

/** Whether a look from a to b is stopped, by the rule of Foundry: LEFT (1) stops what comes from the left of the wall. */
function stopped(walls: ReturnType<typeof foundryScene>['walls'], sense: 'sight' | 'move', a: Point, b: Point): boolean {
  const cross = (p: Point, q: Point, r: Point): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return walls.some(({ c: [x1, y1, x2, y2], dir, ...wall }) => {
    if (!wall[sense]) return false;
    const p = { x: x1 / 20, y: y1 / 20 },
      q = { x: x2 / 20, y: y2 / 20 };
    if (cross(p, q, a) * cross(p, q, b) >= 0 || cross(a, b, p) * cross(a, b, q) >= 0) return false;
    // y goes down: a point on the left hand of p to q has a negative cross product.
    return !dir || cross(p, q, a) < 0 === (dir === 1);
  });
}

describe('battle objects', () => {
  it('puts one door on the street side of each house, wide for a barn, never in a shared wall', () => {
    const { doors, outlines } = battleObjects(town(), RECT);
    expect(outlines.map(o => o.building)).toEqual(['left', 'right', 'inn', 'barn']);
    expect(doors.map(d => d.building)).toEqual(['left', 'right', 'inn', 'barn']);
    expect(doors.map(d => d.a.y)).toEqual([32, 32, 36, 48]);
    expect(doors.map(d => Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y)).map(w => +w.toFixed(3))).toEqual([1.2, 1.2, 1.2, 2.6]);
  });

  it('lights the inn and the main street, sparsely, the same whatever the frame', () => {
    const { lights } = battleObjects(town(), RECT);
    expect(lights.filter(l => l.kind === 'door')).toHaveLength(1);
    expect(lights.filter(l => l.kind === 'street').length).toBeLessThanOrEqual(4);
    expect(lights.some(l => l.kind === 'street')).toBe(true);
    const shifted = battleObjects(town(), { ...RECT, x: 10 }).lights.filter(l => l.x < 90);
    expect(shifted).toEqual(lights.filter(l => l.x >= 10));
  });

  it('leaves a frame too wide to be walked in alone', () => {
    expect(battleObjects(town(), { ...RECT, width: WALKED + 1 })).toEqual({ doors: [], lights: [], outlines: [], low: [], high: [] });
  });

  it('opens a ring at its doors and nowhere else', () => {
    const { walls, gaps } = openRing(ring(0, 0, 10, 10), [
      { at: { x: 0.2, y: 0 }, width: 1 },
      { at: { x: 5, y: 10 }, width: 2 },
    ]);
    const length = walls.reduce((sum, { points }) => sum + points.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - points[i].x, p.y - points[i].y), 0), 0);
    expect(length).toBeCloseTo(37);
    // The wall is closed around: each door joins the ends of the walls beside it.
    const ends = walls.flatMap(({ points }) => [points[0], points.at(-1)!]);
    for (const jamb of gaps.flat()) expect(ends.some(p => Math.hypot(p.x - jamb.x, p.y - jamb.y) < 1e-9)).toBe(true);
  });

  it('pulls joined houses in as one, with their doors', () => {
    const { walls, gaps } = eavesWalls(battleObjects(town(), RECT), 0.6);
    expect(gaps).toHaveLength(4);
    const row = walls.flatMap(w => w.points).filter(p => p.y < 33 && p.x < 45);
    expect(Math.min(...row.map(p => p.x))).toBeCloseTo(20.6);
    expect(Math.max(...row.map(p => p.x))).toBeCloseTo(39.4);
    // Nothing stands between the two houses.
    expect(row.some(p => p.x > 28 && p.x < 32 && p.y < 31)).toBe(false);
  });
});

describe('scenes', () => {
  for (const [name, turn] of [
    ['one way', (points: Point[]) => points],
    ['the other', (points: Point[]) => [...points].reverse()],
  ] as const)
    it(`shows a roof and hides what is behind it, outlines turning ${name}`, () => {
      const { walls } = foundryScene(tableScene(town(turn), RECT, true), frame, 'x', 'x.png');
      const street = { x: 24.1, y: 44 };
      expect(stopped(walls, 'sight', street, { x: 24.1, y: 22 })).toBe(false);
      expect(stopped(walls, 'sight', street, { x: 24.1, y: 10 })).toBe(true);
      expect(stopped(walls, 'sight', { x: 24.1, y: 10 }, street)).toBe(true);
      // The door is a wall for the step until it opens; so is the rest of the front.
      for (const x of [22.1, 25.1]) expect(stopped(walls, 'move', { x, y: 40 }, { x, y: 30 })).toBe(true);
      const open = walls.filter(w => !w.door);
      expect(stopped(open, 'move', { x: 25.1, y: 40 }, { x: 25.1, y: 30 })).toBe(false);
      expect(stopped(open, 'move', { x: 22.1, y: 40 }, { x: 22.1, y: 30 })).toBe(true);
    });

  it('keeps everything inside the frame and leaves no half door', () => {
    const rect = { x: 25, y: 25, width: 30, height: 20 },
      small = uvttFrame(rect, 1500, 1.5),
      table = tableScene(town(), rect, true);
    for (const { c } of foundryScene(table, small, 'x', 'x.png').walls)
      c.forEach((value, i) => {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(i % 2 ? small.height : small.width);
      });
    expect(table.objects.doors.map(d => d.building)).toEqual(['right', 'inn']);
    expect(uvttDocument(table, small, '').portals).toHaveLength(2);
  });

  it('burns no lantern by day in a Universal VTT file, and keeps them dark in Foundry until night', () => {
    const table = tableScene(town(), RECT, true);
    expect(uvttDocument(table, frame, '').lights).toEqual([]);
    const night = uvttDocument(table, frame, '', { light: 'night' });
    expect(night.lights[0]).toMatchObject({ range: 5, color: 'ffffb45e' });
    expect(night.environment.baked_lighting).toBe(false);
    const scene = foundryScene(table, frame, 'x', 'x.png', { light: 'night', unit: 'ft' });
    expect(scene).toMatchObject({ grid: { distance: 5, units: 'ft' }, environment: { darknessLevel: 0.9, globalLight: { enabled: false } } });
    expect(scene.lights[0].config).toMatchObject({ dim: 25, bright: 12.5, darkness: { min: 0.3 } });
  });

  it('says squares in feet and names files in plain letters', () => {
    expect(gridMeasure(1.524, 'ft')).toEqual({ distance: 5, units: 'ft' });
    expect(gridMeasure(1.5, 'ft')).toEqual({ distance: 5, units: 'ft' });
    expect(gridMeasure(1.5, 'm')).toEqual({ distance: 1.5, units: 'm' });
    expect(fileName("Saint-Élme d'Aur")).toBe('Saint-Elme-dAur');
  });
});
