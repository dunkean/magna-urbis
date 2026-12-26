import { describe, expect, it } from 'vitest';
import type { InteriorCard, InteriorPlan, Point } from '../../src/v2/interiors/contract';
import { openScene } from '../../src/v2/interiors/battle';
import { houseModel, STRIDE } from '../../src/v2/interiors/model';
import { layOf, obstacles } from '../../src/v2/interiors/sheet';
import { wallsOf } from '../../src/v2/interiors/walls';

const ring = (x: number, y: number, w: number, h: number): Point[] => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
// A house of 10 × 6 m, two rooms side by side: a front door at the bottom, a door between them, one window.
const card: InteriorCard = { id: 'house', role: 'dwelling.house', bodies: [{ outline: ring(0, 0, 10, 6), floors: 1 }], entrance: { x: 2, y: 6 }, neighbours: [] },
  plan: InteriorPlan = {
    recipe: 'house',
    attic: false,
    fallback: 0,
    faults: [],
    storeys: [
      {
        rooms: [
          { kind: 'hall', body: 0, outline: ring(0, 0, 6, 6), area: 32 },
          { kind: 'store', body: 0, outline: ring(6, 0, 4, 6), area: 20 },
        ],
        doors: [
          { at: { x: 2, y: 6 }, along: { x: 1, y: 0 }, width: 1, rooms: [0, null], front: true },
          { at: { x: 6, y: 3 }, along: { x: 0, y: 1 }, width: 0.8, rooms: [0, 1], front: false },
        ],
        windows: [{ at: { x: 3, y: 0 }, along: { x: 1, y: 0 }, width: 1, room: 0 }],
        stairs: [],
        hearths: [{ outline: ring(0.3, 2, 0.6, 1.4) }],
      },
    ],
  };
const house = { card, eaves: [3], footprint: [{ outer: ring(0, 0, 10, 6), holes: [] }] };
const length = ([a, b]: readonly Point[]): number => Math.hypot(b.x - a.x, b.y - a.y);

describe('the inside of a house', () => {
  it('reads each wall once, and hangs every opening on its own', () => {
    const walls = wallsOf(plan.storeys[0]),
      sum = (outer: boolean): number => walls.filter(wall => wall.outer === outer).reduce((total, wall) => total + wall.length, 0);
    expect(sum(true)).toBeCloseTo(32);
    expect(sum(false)).toBeCloseTo(6);
    expect(walls.filter(wall => wall.outer).flatMap(wall => wall.openings)).toHaveLength(2);
    expect(walls.filter(wall => !wall.outer).flatMap(wall => wall.openings)).toHaveLength(1);
  });
  it('stops figures at the walls and leaves the doors to open', () => {
    const { walls, doors, fires } = obstacles(plan.storeys[0], true);
    expect(walls.reduce((total, wall) => total + length(wall), 0)).toBeCloseTo(32 + 6 - 1.8);
    expect(doors.map(length).sort()).toEqual([expect.closeTo(0.8), expect.closeTo(1)]);
    expect(fires).toEqual([{ x: expect.closeTo(0.6), y: expect.closeTo(2.7) }]);
  });
  it('shows the wall round the yard of a keep, but keeps its size beside a long curtain', () => {
    const bar = (x: number, y: number, w: number, h: number) => ({ outline: ring(x, y, w, h), floors: 1 }),
      size = (...bars: ReturnType<typeof bar>[]): number[] => (({ width, height }) => [width, height])(layOf({ ...card, bodies: [...card.bodies, ...bars] }, plan));
    expect(size()).toEqual([expect.closeTo(12), expect.closeTo(8)]);
    expect(size(bar(-4, -4, 18, 1.2), bar(-4, 8.8, 18, 1.2), bar(-4, -2.8, 1.2, 11.6), bar(12.8, -2.8, 1.2, 11.6))).toEqual([expect.closeTo(20), expect.closeTo(16)]);
    expect(size(bar(10, 2, 60, 1.2))).toEqual([expect.closeTo(12), expect.closeTo(8)]);
  });
  it('puts the rooms of an opened house in the scene in place of its outline', () => {
    const outline = (building: string) => ({ outer: ring(0, 0, 10, 6), holes: [], building }),
      closed = { objects: { doors: [{ a: { x: 1, y: 6 }, b: { x: 2, y: 6 }, building: 'house', width: 1 }], lights: [], outlines: [outline('house'), outline('church')], low: [], high: [] }, town: { walls: [], gates: [] } } as unknown as Parameters<typeof openScene>[0],
      open = openScene(closed, [{ house, plan }]);
    expect(open.objects.outlines.map(shape => (shape as { building?: string }).building)).toEqual(['church']);
    expect(open.objects.doors).toEqual([]);
    expect(open.town.gates).toHaveLength(2);
    expect(open.town.walls.length).toBeGreaterThan(4);
    expect(open.objects.lights).toHaveLength(1);
  });
  it('opens a tower of the town wall, which no longer runs through it', () => {
    const tower = { ...house, card: { ...card, id: 'city3d-wall:0:0:tower:0', role: 'defence.tower' } },
      line = {
        points: [
          { x: -20, y: 3 },
          { x: 30, y: 3 },
        ],
        closed: false,
      },
      closed = { objects: { doors: [], lights: [], outlines: [], low: [], high: [] }, town: { walls: [line], gates: [] } } as unknown as Parameters<typeof openScene>[0],
      through = (id: typeof tower): number => openScene(closed, [{ house: id, plan }]).town.walls.filter(({ points }) => points[0].y === 3 && points[1].y === 3 && Math.abs(points[1].x - points[0].x) > 12).length;
    expect(through(tower)).toBe(2);
    expect(openScene(closed, [{ house: tower, plan }]).town.walls[0].points[1].x).toBeCloseTo(0.18);
  });
  it('builds a finite cutaway, no higher than a head above the storey shown', () => {
    const { data, count, floor } = houseModel(house, plan, 0, [0.5, 0.4, 0.3]);
    expect(data.length).toBe(count * STRIDE);
    expect(data.every(Number.isFinite)).toBe(true);
    let top = 0;
    for (let i = 1; i < data.length; i += STRIDE) top = Math.max(top, data[i]);
    expect(top).toBeCloseTo(floor + 2);
  });
});
