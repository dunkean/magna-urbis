import { describe, expect, it } from 'vitest';
import { example, level, part, readDesign } from '../src/v2/atelier/document';
import { rectangle } from '../src/v2/atelier/geometry';
import { openings } from '../src/v2/atelier/planOpenings';
import { prepareLayouts } from '../src/v2/atelier/preserve';
import type { PlanStorey } from '../src/v2/atelier/types';

const rect = (x: number, y: number, width: number, height: number) => rectangle({ x, y }, { x: x + width, y: y + height });

function fixture() {
  const d = example(false, true);
  const left = part(rect(0, 0, 6, 6));
  const right = part(rect(6, 0, 6, 6));
  const l = level([left, right]);
  d.levels = [l];
  const storey: PlanStorey = {
    rooms: [{ kind: 'hall', outline: rect(0, 0, 12, 6).outer, area: 72, body: 0 }],
    windows: [
      { room: 0, at: { x: 3, y: 0 }, along: { x: 1, y: 0 }, width: 1 },
      { room: 0, at: { x: 8.25, y: 0 }, along: { x: 1, y: 0 }, width: 0.63 },
    ],
    doors: [{ rooms: [0, null], front: true, at: { x: 12, y: 3 }, along: { x: 0, y: 1 }, width: 0.8 }],
    stairs: [],
    hearths: [],
    furniture: [{ kind: 'table', outline: rect(8, 2, 1, 1).outer, pinned: true }],
  };
  return { d, l, left, right, storey };
}

describe('atelier block windows', () => {
  it('round-trips an explicit block choice, leaves the other block inherited, and validates the choices', () => {
    const { d, l, left, right } = fixture();
    l.windows = 'none';
    left.windows = 'auto';
    const copy = readDesign(JSON.stringify(d));
    expect(copy.levels[0].windows).toBe('none');
    expect(copy.levels[0].parts[0].windows).toBe('auto');
    expect(copy.levels[0].parts[1]).not.toHaveProperty('windows');
    expect(part(right, left).windows).toBe('auto');
    expect(() => readDesign(JSON.stringify(d).replace('"windows":"auto"', '"windows":"all"'))).toThrow();
  });

  it('uses the block mode on each section of a shared exterior wall when generating a plan', () => {
    const { l, left, right, storey } = fixture();
    l.windows = 'none';
    left.windows = 'more';
    openings(storey, l, 1, { x: 12, y: 3 }, false, true, []);
    expect(storey.windows.some(window => window.at.x === 3 && window.at.y === 0)).toBe(true);
    expect(storey.windows.some(window => window.at.x > 3 && window.at.x < 6 && window.at.y === 0)).toBe(true);
    expect(storey.windows.every(window => window.at.x < 6)).toBe(true);

    right.windows = 'more';
    openings(storey, l, -1, { x: 12, y: 3 }, false, true, []);
    expect(storey.windows).toEqual([]);
  });

  it.each(['fixed', 'layout'] as const)('updates one block in an accepted %s while keeping the other facade and fittings', key => {
    const { d, l, storey } = fixture();
    l[key] = storey;
    const before = structuredClone(d);
    l.parts[0].windows = 'none';
    prepareLayouts(before, d);
    const edited = l[key]!;
    expect(edited.windows).toEqual([storey.windows[1]]);
    expect(edited.rooms).toEqual(storey.rooms);
    expect(edited.doors).toEqual(storey.doors);
    expect(edited.furniture).toEqual(storey.furniture);

    const closed = structuredClone(d);
    delete l.parts[0].windows;
    prepareLayouts(closed, d);
    const restored = l[key]!;
    expect(restored.windows.some(window => window.at.x < 6)).toBe(true);
    expect(restored.windows.filter(window => window.at.x >= 6)).toEqual([storey.windows[1]]);
    expect(before.levels[0][key]?.windows).toEqual(storey.windows);
  });
});
