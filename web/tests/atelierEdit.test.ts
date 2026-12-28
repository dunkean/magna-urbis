import { describe, expect, it } from 'vitest';
import { editPlan } from '../src/v2/atelier/edit';
import type { EditOptions } from '../src/v2/atelier/tools';
import type { InteriorPlan, PlanStorey, Point } from '../src/v2/atelier/types';
import { wallsOf } from '../src/v2/interiors/walls';

const p = (x: number, y: number): Point => ({ x, y });
const ring = (x: number, y: number, w: number, h: number): Point[] => [p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h)];
const room = (x: number, width: number) => ({ kind: 'hall' as const, body: 0, outline: ring(x, 0, width, 8), area: width * 8 });
const storey = (rooms = [room(0, 12)]): PlanStorey => ({ rooms, doors: [], windows: [], stairs: [], hearths: [] });
const plan = (...storeys: PlanStorey[]): InteriorPlan => ({ recipe: 'house', storeys, attic: false, fallback: 0, faults: [] });
const options: EditOptions = { room: 'kitchen', furniture: 'bed', angle: 90, width: 0.9, french: false };

describe('manual Atelier plan edits', () => {
  it('splits and merges rooms, keeps outer openings and renumbers their room references', () => {
    const ground: PlanStorey = { ...storey(), doors: [{ at: p(2, 8), along: p(1, 0), width: 1, rooms: [0, null], front: true }], windows: [{ at: p(9, 0), along: p(1, 0), width: 1, room: 0 }] };
    const source = plan(ground, storey()),
      split = editPlan(source, 0, 'split', p(6, 0), p(6, 8), options),
      left = split.storeys[0].doors[0].rooms[0],
      right = split.storeys[0].windows[0].room;
    expect(source.storeys[0].rooms).toHaveLength(1);
    expect(split.storeys[1]).toBe(source.storeys[1]);
    expect(split.storeys[0].rooms).toHaveLength(2);
    expect(split.storeys[0].rooms.every(r => r.area > 40 && r.area < 48)).toBe(true);
    expect(left).not.toBe(right);

    const furnished = editPlan(split, 0, 'room', p(3, 3), p(3, 3), options);
    expect(furnished.storeys[0].rooms[left].kind).toBe('kitchen');
    const connected = editPlan(furnished, 0, 'door', p(6, 4), p(6, 4), options);
    const inner = connected.storeys[0].doors[1];
    expect(inner.rooms.slice().sort()).toEqual([0, 1]);
    const merged = editPlan(connected, 0, 'merge', p(3, 4), p(9, 4), options);
    expect(merged.storeys[0].rooms).toHaveLength(1);
    expect(merged.storeys[0].rooms[0].kind).toBe('kitchen');
    expect(merged.storeys[0].doors).toEqual([expect.objectContaining({ rooms: [0, null], front: true })]);
    expect(merged.storeys[0].windows[0].room).toBe(0);
    expect(wallsOf(merged.storeys[0]).every(wall => wall.outer)).toBe(true);
  });

  it('moves a partition parallel to itself and takes its door along', () => {
    const ground = { ...storey([room(0, 6), room(6, 6)]), doors: [{ at: p(6, 4), along: p(0, 1), width: 1, rooms: [0, 1] as [number, number], front: false }] };
    const moved = editPlan(plan(ground), 0, 'wall', p(6, 3), p(7.5, 3), options).storeys[0];
    const partitions = wallsOf(moved).filter(wall => !wall.outer);
    expect(partitions).toHaveLength(1);
    expect(partitions[0].a.x).toBeCloseTo(7.5);
    expect(partitions[0].b.x).toBeCloseTo(7.5);
    expect(moved.doors[0].at).toEqual(p(7.5, 4));
    expect(moved.doors[0].rooms.slice().sort()).toEqual([0, 1]);
    expect(moved.rooms[0].area).toBeGreaterThan(moved.rooms[1].area);
    expect(ground.doors[0].at).toEqual(p(6, 4));
  });

  it('refuses partitions through furniture and windows that do not fit', () => {
    const source = plan({ ...storey(), furniture: [{ kind: 'table', outline: ring(5, 3, 2, 1) }] });
    expect(() => editPlan(source, 0, 'split', p(6, 0), p(6, 8), options)).toThrow('partition crosses');
    expect(() => editPlan(source, 0, 'window', p(6, 0), p(6, 0), { ...options, width: 14 })).toThrow('enough space');
    expect(source.storeys[0].rooms).toHaveLength(1);
  });

  it('rotates a fitting and refuses a move outside its room', () => {
    const source = plan(storey()),
      furnished = editPlan(source, 0, 'furniture', p(3, 4), p(3, 4), options),
      bed = furnished.storeys[0].furniture?.[0];
    expect(Math.abs(bed!.outline[0].x - bed!.outline[1].x)).toBeCloseTo(0);
    expect(Math.abs(bed!.outline[0].y - bed!.outline[1].y)).toBeCloseTo(2.05);
    expect(() => editPlan(furnished, 0, 'move', p(3, 4), p(0.1, 4), options)).toThrow('inside the room');

    const moved = editPlan(furnished, 0, 'move', p(3, 4), p(5, 4), options),
      movedBed = moved.storeys[0].furniture?.[0];
    expect(movedBed!.outline[0].x - bed!.outline[0].x).toBeCloseTo(2);
    expect(editPlan(moved, 0, 'erase', p(5, 4), p(5, 4), options).storeys[0].furniture).toEqual([]);
  });

  it('adds, moves and erases both copies of a stair and rejects a disconnected landing', () => {
    const source = plan(storey(), storey(), storey()),
      placed = editPlan(source, 0, 'stairs', p(4, 4), p(4, 4), options);
    expect(placed.storeys[0].stairs).toHaveLength(1);
    expect(placed.storeys[1].stairs).toEqual(placed.storeys[0].stairs);
    expect(placed.storeys[2]).toBe(source.storeys[2]);
    const moved = editPlan(placed, 1, 'move', p(4, 4), p(6, 4), options);
    expect(moved.storeys[0].stairs[0].foot.x).toBeCloseTo(6);
    expect(moved.storeys[1].stairs).toEqual(moved.storeys[0].stairs);
    const erased = editPlan(moved, 0, 'erase', p(6, 4), p(6, 4), options);
    expect(erased.storeys.slice(0, 2).flatMap(s => s.stairs)).toHaveLength(0);

    const setback = plan(storey(), storey([room(0, 3)]));
    expect(() => editPlan(setback, 0, 'stairs', p(4, 4), p(4, 4), { ...options, french: true })).toThrow('les deux niveaux');
    expect(setback.storeys[0].stairs).toEqual([]);
  });
});
