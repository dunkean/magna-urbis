import { describe, expect, it } from 'vitest';
import { drawWall } from '../src/v2/atelier/looseWalls';
import type { InteriorPlan, PlanStorey, Point } from '../src/v2/atelier/types';
import { wallsOf } from '../src/v2/interiors/walls';

const p = (x: number, y: number): Point => ({ x, y });
const room = { kind: 'hall' as const, body: 0, outline: [p(0, 0), p(12, 0), p(12, 8), p(0, 8)], area: 96 };
const storey: PlanStorey = { rooms: [room], doors: [], windows: [], stairs: [], hearths: [] };
const plan = (ground: PlanStorey = storey): InteriorPlan => ({ recipe: 'house', storeys: [ground, storey], attic: false, fallback: 0, faults: [] });

describe('Atelier wall drawing', () => {
  it('keeps a freestanding line as a wall without splitting its room', () => {
    const source = plan();
    const result = drawWall(source, 0, [], p(2, 4), p(8, 4), false);
    expect(result.plan).toBe(source);
    expect(result.walls).toEqual([{ a: p(2, 4), b: p(8, 4) }]);
  });

  it('splits a room with a straight wall spanning its boundaries and retains existing openings', () => {
    const source = plan({ ...storey, windows: [{ at: p(3, 0), along: p(1, 0), width: 1, room: 0 }] });
    const result = drawWall(source, 0, [], p(6, 0), p(6, 8), false);
    expect(result.plan.storeys[0].rooms).toHaveLength(2);
    expect(result.plan.storeys[0].windows).toHaveLength(1);
    expect(result.plan.storeys[1]).toBe(source.storeys[1]);
    expect(result.walls).toEqual([]);
  });

  it('promotes three connected runs to the angled boundary of two rooms', () => {
    const source = plan();
    const first = drawWall(source, 0, [], p(0, 3), p(5, 3), false);
    const second = drawWall(first.plan, 0, first.walls, p(5, 3), p(7, 5), false);
    const third = drawWall(second.plan, 0, second.walls, p(7, 5), p(12, 5), false);
    expect(second.plan).toBe(source);
    expect(third.walls).toEqual([]);
    const split = third.plan.storeys[0];
    expect(split.rooms).toHaveLength(2);
    const partitions = wallsOf(split).filter(wall => !wall.outer);
    expect(partitions).toHaveLength(3);
    expect(partitions.some(wall => Math.abs(wall.length - Math.sqrt(8)) < 0.001)).toBe(true);
    expect(source.storeys[0].rooms).toHaveLength(1);
  });

  it('joins the middle of a wall and leaves its unconsumed portion in place', () => {
    const source = plan();
    const first = drawWall(source, 0, [], p(0, 4), p(8, 4), false);
    const second = drawWall(first.plan, 0, first.walls, p(4, 4), p(4, 8), false);
    expect(second.plan.storeys[0].rooms).toHaveLength(2);
    expect(second.walls).toEqual([{ a: p(4, 4), b: p(8, 4) }]);
  });

  it('refuses a crossing, a collision with an opening, or a segment outside its room', () => {
    const source = plan({ ...storey, windows: [{ at: p(6, 0), along: p(1, 0), width: 1, room: 0 }] });
    const existing = [{ a: p(1, 4), b: p(10, 4) }];
    expect(() => drawWall(source, 0, existing, p(3, 2), p(3, 6), false)).toThrow('join it');
    expect(() => drawWall(source, 0, [], p(6, 0), p(6, 3), false)).toThrow('meets an opening');
    expect(() => drawWall(source, 0, [], p(6, 2), p(14, 2), false)).toThrow('inside one room');
    expect(source.storeys[0].rooms).toHaveLength(1);
    expect(existing).toEqual([{ a: p(1, 4), b: p(10, 4) }]);
  });
});
