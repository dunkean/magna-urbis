import { expect, test } from 'vitest';
import { connect, incoming } from '../src/v2/atelier/planOpenings';
import { rectangle } from '../src/v2/atelier/geometry';
import type { PlanStorey } from '../src/v2/atelier/types';

const flight = (x: number) => ({ foot: { x, y: 1 }, head: { x, y: 5 }, outline: rectangle({ x: x - 0.5, y: 1.5 }, { x: x + 0.5, y: 4.5 }).outer });
const floor = (...stairs: PlanStorey['stairs']): PlanStorey => ({ rooms: [0, 6].map(x => ({ kind: 'hall', body: 0, area: 36, outline: rectangle({ x, y: 0 }, { x: x + 6, y: 6 }).outer })), windows: [], doors: [], hearths: [], stairs, wall: 0.35 });

test('the stair to a turret does not replace a door to the landing from downstairs', () => {
  const a = flight(2),
    b = flight(10);
  const levels = [floor(a), floor(a, b), floor(b)];
  const roots = incoming(levels, 1, 0);
  expect(roots).toEqual([a.head]);
  expect(connect(levels[1], false, false, false, roots)).toBe(true);
  expect(levels[1].doors).toHaveLength(1);
  expect(incoming(levels, 1, 2)).toEqual([b.foot]);
});
