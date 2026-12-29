import { expect, it } from 'vitest';
import { connect, entrance } from '../../src/v2/atelier/planOpenings';
import type { PlanDoor, PlanRoom, PlanStorey } from '../../src/v2/interiors/contract';
import { wallsOf } from '../../src/v2/interiors/walls';

const rectangle = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
const room = (kind: PlanRoom['kind'], x: number, y: number, w: number, h: number): PlanRoom => ({ kind, body: 0, outline: rectangle(x, y, w, h), area: w * h });
const door = (a: number, b: number | null, x: number, y: number): PlanDoor => ({ at: { x, y }, along: { x: 1, y: 0 }, width: 0.9, rooms: [a, b], front: b === null });
const storey = (rooms: PlanRoom[], doors: PlanDoor[] = []): PlanStorey => ({ rooms, doors, windows: [], stairs: [], hearths: [] });
const hasDoor = (s: PlanStorey, a: number, b: number): boolean => wallsOf(s).some(w => !w.outer && w.openings.some(({ door }) => door?.rooms.includes(a) && door.rooms.includes(b)));

it('opens adjacent corridors even when an existing route already leads through the rooms', () => {
  const s = storey([room('passage', 0, 0, 3, 2), room('passage', 3, 0, 3, 2), room('parlour', 0, 2, 6, 4)], [door(2, null, 2, 6), door(0, 2, 1.5, 2), door(1, 2, 4.5, 2)]);
  expect(connect(s, true, true)).toBe(true);
  expect(hasDoor(s, 0, 1)).toBe(true);
  expect(s.doors).toHaveLength(4);
});

it('serves rooms directly from the corridor and takes an upper stair head as the root', () => {
  const manual = { ...door(0, 2, 2, 2), along: { x: 0, y: 1 } };
  const s = storey([room('landing', 0, 0, 2, 3), room('gallery', 2, 0, 8, 1), room('chamber', 2, 1, 3, 5), room('chamber', 5, 1, 5, 5)], [manual]);
  s.stairs.push({ outline: rectangle(0.25, 0.3, 0.6, 0.65), foot: { x: 0.55, y: 0.25 }, head: { x: 0.55, y: 1.04 } });
  expect(connect(s, false, false)).toBe(true);
  for (const [a, b] of [
    [0, 1],
    [1, 3],
  ])
    expect(hasDoor(s, a, b)).toBe(true);
  expect(s.doors).toContain(manual);
  expect(hasDoor(s, 2, 3)).toBe(false);
  expect(s.doors.every(d => d.rooms[1] !== null)).toBe(true);
});

it('clears and opens a small vestibule when passages would otherwise be separated', () => {
  const s = storey([room('passage', 0, 0, 4, 2), { ...room('store', 4, 0, 2, 2), purpose: 'archive' }, room('passage', 6, 0, 4, 2)], [door(0, null, 1, 0)]);
  s.furniture = [
    { kind: 'crates', outline: rectangle(4.5, 0.5, 1, 1) },
    { kind: 'bench', outline: rectangle(8.5, 0.5, 1, 1) },
  ];
  expect(connect(s, true, false)).toBe(true);
  expect(s.rooms[1].kind).toBe('passage');
  expect(s.rooms[1].purpose).toBeUndefined();
  expect(s.furniture.map(i => i.kind)).toEqual(['bench']);
  expect(hasDoor(s, 0, 1)).toBe(true);
  expect(hasDoor(s, 1, 2)).toBe(true);
});

it.each([
  [6, false],
  [2, true],
] as const)('leaves the room use and furniture intact across a %sm partition with preserve=%s', (width, preserve) => {
  const s = storey([room('passage', 0, 0, 4, 3), room('parlour', 4, 0, width, 3), room('passage', 4 + width, 0, 4, 3)], [door(0, null, 1, 0)]);
  s.furniture = [{ kind: 'table', outline: rectangle(4.7, 0.3, 0.6, 0.4) }];
  expect(connect(s, true, preserve)).toBe(true);
  expect(s.rooms[1].kind).toBe('parlour');
  expect(s.furniture).toHaveLength(1);
});

it('promotes an exterior corridor door and keeps an accepted approach on an edited plan', () => {
  const side = { ...door(1, null, 5, 0), front: false };
  const s = storey([room('hall', 0, 0, 4, 4), room('passage', 4, 0, 4, 4)], [door(0, null, 2, 0), side]);
  entrance(s, { x: 2, y: 0 }, true, true);
  expect(s.doors.find(d => d.front)?.rooms).toEqual([0, null]);
  entrance(s, { x: 2, y: 0 }, true);
  expect(s.doors.find(d => d.front)).toBe(side);
  expect(s.doors.filter(d => d.front)).toHaveLength(1);
});
