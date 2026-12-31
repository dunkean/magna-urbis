import { describe, expect, it } from 'vitest';
import { doorCandidates } from '../../src/v2/atelier/pilotThreshold';
import type { PlanDoor, PlanRoom, PlanStorey } from '../../src/v2/interiors/contract';
import { wallsOf, type Wall } from '../../src/v2/interiors/walls';

const rect = (left: number, top: number, right: number, bottom: number) => [
  { x: left, y: top },
  { x: right, y: top },
  { x: right, y: bottom },
  { x: left, y: bottom },
];
const room = (outline: PlanRoom['outline']): PlanRoom => ({ outline, area: 10, body: 0, kind: 'hall' });
const storey = (...rooms: PlanRoom[]): PlanStorey => ({ rooms, doors: [], windows: [], stairs: [], hearths: [] });
const horizontal = (wall: Wall) => wall.a.y === 0 && wall.b.y === 0;
const facade = (s: PlanStorey) => wallsOf(s).find(wall => wall.outer && horizontal(wall))!;
const doorAt = (x: number, width: number): PlanDoor => ({
  at: { x, y: 0 },
  along: { x: -1, y: 0 },
  width,
  // The old indices and flags should not carry over from before the union.
  rooms: [9, null],
  front: true,
  pilotCourt: true,
});

describe('pilot door candidates', () => {
  it('keeps the legal position, width and direction while rebinding the door to its current room', () => {
    const s = storey(room(rect(0, 0, 5, 3)));
    const wall = facade(s);
    const anchor = doorAt(3, 1.2);
    const before = structuredClone({ s, wall, anchor });
    const doors = doorCandidates(s, wall, anchor);
    expect(doors.length).toBeLessThanOrEqual(6);
    expect(doors[0]).toEqual({ at: anchor.at, along: anchor.along, width: anchor.width, rooms: [0, null], front: false });
    expect({ s, wall, anchor }).toEqual(before);
    expect(facade({ ...s, doors }).openings[0].door).toBeDefined();
  });

  it('uses the requested surviving section of wall and resolves the adjoining rooms independently', () => {
    const s = storey(room(rect(0, 0, 10, 4)), room(rect(3, -3, 7, 0)));
    const walls = wallsOf(s);
    const outside = walls.find(wall => wall.outer && horizontal(wall) && wall.b.x === 3)!;
    const partition = walls.find(wall => !wall.outer && horizontal(wall))!;
    const before = doorAt(5, 0.9);
    const doors = doorCandidates(s, outside, before);
    expect(doors[0].at.x).toBeCloseTo(2.45);
    expect(doors.every(({ at, width }) => at.x - width / 2 >= 0.1 - 1e-6 && at.x + width / 2 <= 2.9 + 1e-6)).toBe(true);
    expect(doorCandidates(s, partition, before)[0]).toMatchObject({ at: before.at, rooms: [0, 1], front: false });
  });

  const lengths: [number, number | undefined][] = [
    [1.52, 0.9],
    [1.43, 0.8],
    [1.39, undefined],
  ];
  it.each(lengths)('fits a wall %.2f m long while preserving space at the corners', (length, width) => {
    const s = storey(room(rect(0, 0, length, 3)));
    const doors = doorCandidates(s, facade(s), doorAt(length / 2, 1.2));
    expect(doors[0]?.width).toBe(width);
  });

  it('slides into a narrow gap without moving neighbouring windows and doors', () => {
    const s = storey(room(rect(0, 0, 5, 3)));
    s.doors = [{ ...doorAt(1, 1.7), rooms: [0, null] }];
    s.windows = [{ at: { x: 4, y: 0 }, along: { x: 1, y: 0 }, width: 1.9, room: 0 }];
    const doors = doorCandidates(s, facade(s), doorAt(1, 0.9));
    expect(doors[0].width).toBe(0.9);
    expect(doors[0].at.x).toBeCloseTo(2.45);
    expect(doors.every(({ at, width }) => at.x - width / 2 >= 2 - 1e-6 && at.x + width / 2 <= 2.9 + 1e-6)).toBe(true);
    expect(s.doors).toHaveLength(1);
    expect(s.windows).toHaveLength(1);
  });

  it('requires space on both sides, including approach space outside a facade', () => {
    const shallow = storey(room(rect(0, 0, 2, 0.65)));
    expect(doorCandidates(shallow, facade(shallow))).toEqual([]);
    const facing = storey(room(rect(0, 0, 2, 3)), room(rect(0, -3, 2, -0.35)));
    expect(doorCandidates(facing, facade(facing))).toEqual([]);
  });

  const obstacles: [string, Partial<PlanStorey>][] = [
    ['movable furniture', { furniture: [{ kind: 'bench', outline: rect(0, 0.25, 2, 0.5) }] }],
    ['pinned furniture', { furniture: [{ kind: 'bench', pinned: true, outline: rect(0, -0.5, 2, -0.25) }] }],
    ['a hearth', { hearths: [{ outline: rect(0, -0.5, 2, -0.25) }] }],
    ['a stair flight', { stairs: [{ outline: rect(0, 0.25, 2, 0.5), foot: { x: 0, y: 1 }, head: { x: 0, y: 2 } }] }],
    ['a stair landing', { stairs: [{ outline: rect(0.8, 1, 1.2, 2), foot: { x: 1, y: 0.8 }, head: { x: 1, y: 2.4 } }] }],
    ['a loose wall', { looseWalls: [{ a: { x: 0, y: 0.4 }, b: { x: 2, y: 0.4 } }] }],
  ];
  it.each(obstacles)('protects the threshold from %s', (_, blocked) => {
    const clear = storey(room(rect(0, 0, 2, 3)), room(rect(0, -3, 2, 0)));
    expect(
      doorCandidates(
        clear,
        wallsOf(clear).find(wall => !wall.outer)!,
      ),
    ).not.toHaveLength(0);
    const s = { ...clear, ...blocked };
    expect(
      doorCandidates(
        s,
        wallsOf(s).find(wall => !wall.outer && !wall.loose)!,
      ),
    ).toEqual([]);
  });

  it('does not make a room-to-room door in a loose wall', () => {
    const s = storey(room(rect(0, 0, 4, 3)));
    s.looseWalls = [{ a: { x: 0, y: 1 }, b: { x: 4, y: 1 } }];
    expect(
      doorCandidates(
        s,
        wallsOf(s).find(wall => wall.loose)!,
      ),
    ).toEqual([]);
  });

  it('rejects a partition that disappeared when two rooms were merged', () => {
    const old = storey(room(rect(0, 0, 4, 3)), room(rect(0, -3, 4, 0)));
    const partition = wallsOf(old).find(wall => !wall.outer)!;
    const merged = storey(room(rect(0, -3, 4, 3)));
    expect(doorCandidates(merged, partition)).toEqual([]);
  });
});
