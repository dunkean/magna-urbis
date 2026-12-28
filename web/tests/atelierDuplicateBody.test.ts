import { describe, expect, it } from 'vitest';
import { bbox } from '../src/gen/core/geom';
import { example, level, part } from '../src/v2/atelier/document';
import { duplicateBody } from '../src/v2/atelier/duplicateBody';
import { rectangle, validateDesign } from '../src/v2/atelier/geometry';
import { prepareLayouts } from '../src/v2/atelier/preserve';
import type { PlanStorey } from '../src/v2/atelier/types';

const rect = (x: number, y: number, w: number, h: number) => rectangle({ x, y }, { x: x + w, y: y + h });
function fixture() {
  const d = example(false, true);
  const source = part(rect(0, 0, 8, 4));
  const plan: PlanStorey = {
    rooms: [
      { outline: rect(0, 0, 3, 4).outer, kind: 'hall', area: 12, body: 0 },
      { outline: rect(3, 0, 5, 4).outer, kind: 'chamber', area: 20, body: 0 },
    ],
    doors: [
      { at: { x: 0, y: 2 }, along: { x: 0, y: 1 }, width: 0.9, rooms: [0, null], front: true },
      { at: { x: 3, y: 2 }, along: { x: 0, y: 1 }, width: 0.9, rooms: [0, 1], front: false },
    ],
    windows: [],
    stairs: [{ outline: rect(4, 1, 1, 2).outer, foot: { x: 4.5, y: 1 }, head: { x: 4.5, y: 3 } }],
    hearths: [],
    furniture: [{ kind: 'table', outline: rect(1, 1, 1, 1).outer }],
  };
  d.levels = [{ ...level([source]), fixed: plan }];
  return { d, source, plan };
}

describe('atelier body duplication', () => {
  it('mirrors rooms, fitting and usable doors and avoids an extension over the copied plan', () => {
    const { d, source } = fixture();
    // A real upper landing prevents prepareLayouts from removing an orphan flight.
    const upper = structuredClone(d.levels[0].fixed!);
    upper.doors = upper.doors.filter(door => !door.front);
    d.levels.push({ ...level([part(source)]), fixed: upper });
    const before = structuredClone(d);
    const id = duplicateBody(d, 0, source.id, 'right', 2, true);
    const prepared = validateDesign(d);
    prepareLayouts(before, prepared);

    const next = prepared.levels[0];
    const copy = next.parts.find(p => p.id === id)!;
    expect(bbox(copy.outer)).toMatchObject({ minX: 10, maxX: 18 });
    expect(next.extend).toBeUndefined();
    expect(next.fixed!.rooms.slice(2).map(room => [room.kind, bbox(room.outline).minX])).toEqual([
      ['hall', 15],
      ['chamber', 10],
    ]);
    expect(next.fixed!.furniture?.map(item => bbox(item.outline).minX)).toEqual([1, 16]);
    expect(next.fixed!.stairs).toHaveLength(1);
    expect(next.fixed!.doors).toEqual(expect.arrayContaining([expect.objectContaining({ at: { x: 15, y: 2 }, rooms: [2, 3] }), expect.objectContaining({ at: { x: 18, y: 2 }, rooms: [2, null], front: false })]));
  });

  it('rejects an overlapping duplicate without editing the original floor', () => {
    const { d, source } = fixture();
    d.levels[0].parts.push(part(rect(8, 1, 5, 2)));
    const before = structuredClone(d);
    expect(() => duplicateBody(d, 0, source.id, 'right', 0, false)).toThrow();
    expect(d).toEqual(before);
  });

  it('retains the original plan if it only covers part of the selected body', () => {
    const { d, source, plan } = fixture();
    plan.rooms.pop();
    plan.doors.pop();
    const before = structuredClone(d);
    duplicateBody(d, 0, source.id, 'up', 1, false);
    expect(bbox(d.levels[0].parts[1].outer)).toMatchObject({ minY: -5, maxY: -1 });
    expect(d.levels[0].fixed).toBe(plan);
    prepareLayouts(before, d);
    expect(d.levels[0].extend).toHaveLength(1);
  });

  it('does not copy an outside door onto a joint wall', () => {
    const { d, source } = fixture();
    duplicateBody(d, 0, source.id, 'right', 0, false);
    const { doors } = d.levels[0].fixed!;
    expect(doors.every(door => door.at.x !== 8 || door.rooms[1] !== null)).toBe(true);
    expect(doors.some(door => door.at.x === 11 && door.rooms[1] !== null)).toBe(true);
  });
});
