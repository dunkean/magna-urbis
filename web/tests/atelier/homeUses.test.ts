import { describe, expect, it } from 'vitest';
import { accessGraph, accessIssues } from '../../src/v2/atelier/accessGraph';
import { level, part } from '../../src/v2/atelier/document';
import { rectangle } from '../../src/v2/atelier/geometry';
import { habitat } from '../../src/v2/atelier/habitat';
import { settleHome } from '../../src/v2/atelier/homeUses';
import { lightRooms } from '../../src/v2/atelier/planOpenings';
import type { PlanDoor, PlanRoom, PlanStorey, RoomUse } from '../../src/v2/interiors/contract';

const box = (x: number, y: number, w: number, h: number) => rectangle({ x, y }, { x: x + w, y: y + h });
const room = (kind: RoomUse, x: number, y: number, w: number, h: number): PlanRoom => ({ kind, body: 0, area: w * h, outline: box(x, y, w, h).outer });
const door = (a: number, b: number | null, x: number, y: number, front = false): PlanDoor => ({ rooms: [a, b], at: { x, y }, along: { x: 0, y: 1 }, width: 0.9, front });
const household = { habitat: habitat('european-organic', 0.55), fantasy: false, yard: [] };

/** Four rooms in a square of 12 by 8 metres, each served from the first. */
function house(...kinds: RoomUse[]): PlanStorey {
  const [a, b, c, d] = kinds;
  return {
    rooms: [room(a, 0, 0, 6, 8), room(b, 6, 0, 6, 3), room(c, 6, 3, 6, 2), room(d, 6, 5, 6, 3)],
    doors: [door(0, null, 0, 4, true), door(0, 1, 6, 1.5), door(0, 2, 6, 4), door(0, 3, 6, 6.5)],
    windows: [{ at: { x: 0, y: 1.5 }, along: { x: 0, y: 1 }, width: 0.9, room: 0 }],
    stairs: [],
    hearths: [],
    checkedAccess: true,
  };
}

describe('the uses of a home', () => {
  it('keeps the planned kitchen and bedroom and a single hall', () => {
    const s = house('hall', 'kitchen', 'hall', 'chamber');
    expect(settleHome([s], [], household)).toEqual([[2]]);
    expect(s.rooms.map(r => r.kind)).toEqual(['hall', 'kitchen', 'parlour', 'chamber']);
  });

  it('never leaves a room behind a bedroom, nor touches an accepted one', () => {
    const s = house('chamber', 'kitchen', 'store', 'chamber');
    const saved = structuredClone(s);
    settleHome([saved], [4], household);
    expect(saved).toEqual(s);
    settleHome([s], [], household);
    const issues = accessIssues(accessGraph([s])[0]);
    expect([issues.indirect, issues.disconnected]).toEqual([[], []]);
    expect(s.rooms[0].kind).toBe('hall');
    expect(s.rooms[1].kind).toBe('kitchen');
  });

  it('gives each blind bedroom one window on its own facade, except where windows are refused', () => {
    const shell = level([part(box(0, 0, 12, 8))]);
    const s = house('hall', 'kitchen', 'store', 'chamber');
    const closed = structuredClone(s);
    lightRooms(closed, { ...shell, windows: 'none' }, 0);
    expect(closed.windows).toEqual(s.windows);
    lightRooms(s, shell, 0);
    expect(s.windows.filter(w => w.room === 3)).toHaveLength(1);
    expect(s.windows.some(w => w.room === 2)).toBe(false);
    const lit = structuredClone(s.windows);
    lightRooms(s, shell, 0);
    expect(s.windows).toEqual(lit);
  });
});
