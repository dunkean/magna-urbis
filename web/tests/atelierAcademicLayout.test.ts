import { describe, expect, it } from 'vitest';
import { distToRing } from '../src/gen/geo/poly';
import { academicLayout } from '../src/v2/atelier/academicLayout';
import { roomSides } from '../src/v2/atelier/editGeometry';
import { rectangle } from '../src/v2/atelier/geometry';
import { fits, footprint, shape, type Footprint } from '../src/v2/atelier/planFootprint';
import type { PlanStorey, Point, Shape } from '../src/v2/atelier/types';
import { wallsOf } from '../src/v2/interiors/walls';

const box = (x: number, y: number, x2: number, y2: number) => rectangle({ x, y }, { x: x2, y: y2 });
const ring = (...points: [number, number][]) => shape(points.map(([x, y]) => ({ x, y })));
const layout = (...parts: Shape[]) => footprint({ id: 'floor', height: 3, seed: 0, windows: 'auto', parts: parts.map((p, i) => ({ ...p, id: String(i), roof: 'auto', pitch: 30, turn: 0 })) });

function check(map: Footprint, s: PlanStorey, entrance?: Point) {
  expect(fits(s, map.land)).toBe(true);
  expect(s.wall).toBeGreaterThan(0);
  expect(s.rooms.every(r => r.zone === undefined)).toBe(true);
  expect(s.rooms.filter(r => r.kind !== 'passage').every(r => r.area > 9)).toBe(true);
  expect([s.doors, s.windows, s.stairs, s.furniture ?? []].flat()).toHaveLength(0);
  // Start at the intended entrance. Mark rooms reached through real shared
  // walls, stopping at every occupied room, however large it may be.
  const first = s.rooms.findIndex(r => r.kind === 'passage' && (!entrance || distToRing(r.outline, entrance) < 0.001));
  expect(first).toBeGreaterThanOrEqual(0);
  const edges = wallsOf(s)
    .filter(w => !w.outer && w.length >= 1.2)
    .map(w => roomSides(s.rooms, w));
  const reached = new Set([first]);
  for (const i of reached) {
    if (s.rooms[i].kind !== 'passage') continue;
    for (const [a, b] of edges) {
      if (a === i) reached.add(b);
      if (b === i) reached.add(a);
    }
  }
  expect(reached.size).toBe(s.rooms.length);
}

describe('Academic galleries', () => {
  it('connects all four campus ranges to the street, leaving the court open', () => {
    const map = layout(box(-20.229, -23.095, 19.848, -11.639), box(11.833, -11.639, 19.848, 22.73), box(-20.229, -11.639, -10.61, 22.73), box(-10.61, 15.856, 11.833, 22.73));
    const toward = { x: -0.19, y: 22.73 };
    const s = academicLayout(map, 0, toward, 1)!;
    check(map, s, toward);
    expect(s.rooms.filter(r => r.kind === 'passage')).toHaveLength(4);
    expect(s.rooms.filter(r => r.kind !== 'passage').length).toBeGreaterThan(10);
    expect(academicLayout(map, 0, toward, 1)).toEqual(s);
  });

  it('serves the turrets on the oblique walls of the great hall and the far side of the court', () => {
    const map = layout(
      ring([-22, 1], [-18, -3], [-18, -7], [-10, -7], [-10, -2], [-7, -2], [-7, 28.5], [-9.5, 28.5], [-11.5, 30.5], [-11.5, 33.5], [-11, 34], [-18, 34], [-17.5, 33.5], [-17.5, 30.5], [-19.5, 28.5], [-22, 28.5]),
      ring([-10, -12], [4, -12], [4, -10], [10, -10], [10, -12], [18, -12], [18, -8], [17, -8], [17, -6], [13, -6], [13, -2], [-10, -2]),
      ring([13, -6], [17, -6], [17, -3], [19, -3], [19, 17], [18, 16], [13, 17]),
      ring([-7, 17], [13, 17], [11, 19], [11, 23], [-7, 23]),
      ring([11, 19], [13, 17], [18, 16], [21, 19], [21, 23], [18, 26], [14, 26], [11, 23]),
      ring([-24.5, 30.5], [-22.5, 28.5], [-19.5, 28.5], [-17.5, 30.5], [-17.5, 33.5], [-19.5, 35.5], [-22, 34], [-24.5, 33.5]),
      ring([-11.5, 30.5], [-9.5, 28.5], [-6.5, 28.5], [-4.5, 30.5], [-4.5, 33.5], [-7, 34], [-9.5, 35.5], [-11.5, 33.5]),
    );
    const toward = { x: -14.5, y: 34 };
    const ground = academicLayout(map, 0, toward, 1)!;
    check(map, ground, toward);
    check(map, academicLayout(map, 1, toward, 2)!);
    expect(ground.rooms.filter(r => r.body >= 5).map(r => r.kind)).toEqual(['chamber', 'chamber']);
  });

  it('absorbs the tiny triangle beside a pair of towers before drawing partitions', () => {
    const map = layout(
      ring([-35, -15], [-34, -15], [-35, -14]),
      ring([-38, -19.5], [-36.5, -18], [-32, -17], [-34, -15], [-38, -15]),
      ring([-32, -17], [-28, -21.5], [-28, -26.5], [-28.5, -27], [4, -27], [4, -15], [-22, -15], [-24, -17]),
      ring([-38, -11], [-32, -17], [-24, -17], [-18, -11], [-18, -3], [-24, 3], [-32, 3], [-38, -3]),
      ring([-40, -26.5], [-36.5, -30], [-31.5, -30], [-28, -26.5], [-28, -21.5], [-32, -17], [-36.5, -18], [-40, -21.5]),
    );
    const toward = { x: 4, y: -21 };
    const ground = academicLayout(map, 0, toward, 7)!;
    check(map, ground, toward);
    expect(ground.rooms.every(r => r.body >= 2)).toBe(true);
  });
});
