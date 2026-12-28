import { describe, expect, it } from 'vitest';
import { setFacade } from '../src/v2/atelier/facade';
import type { InteriorPlan, PlanStorey, Point } from '../src/v2/atelier/types';
import { wallsOf } from '../src/v2/interiors/walls';

const p = (x: number, y: number): Point => ({ x, y });
const box = (x: number, y: number, w: number, h: number) => [p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h)];
const floor = (...outlines: Point[][]): PlanStorey => ({ rooms: outlines.map((outline, body) => ({ kind: 'hall', area: 30, body, outline })), windows: [], doors: [], stairs: [], hearths: [] });
const plan = (...storeys: PlanStorey[]): InteriorPlan => ({ recipe: 'house', storeys, faults: [], attic: false, fallback: 0 });
const windowAt = (x: number, room: number) => ({ at: p(x, 0), room, width: 0.75, along: p(1, 0) });

describe('laying out one continuous facade', () => {
  it('crosses room splits of either winding, stops at a gap, and preserves every other opening and floor', () => {
    const s = floor(box(0, 0, 6, 5), box(6, 0, 6, 5).reverse(), box(14, 0, 4, 5));
    const side = { at: p(0, 2), room: 0, width: 1, along: p(0, 1) };
    const separate = windowAt(15, 2);
    s.windows.push(windowAt(2, 0), windowAt(10, 1), side, separate);
    s.furniture = [{ kind: 'bench', outline: box(2, 3, 1.8, 0.5) }];
    s.doors.push({ at: p(6, 2), along: p(0, 1), width: 1, rooms: [0, 1], front: false });
    const input = plan(s, structuredClone(s)),
      before = structuredClone(input);
    const changed = setFacade(input, 0, p(9, -0.2), 4, 1, false);
    const windows = changed.storeys[0].windows.slice(2);
    expect(windows.map(w => w.at.x)).toEqual([1.5, 4.5, 7.5, 10.5]);
    expect(windows.map(w => w.room)).toEqual([0, 0, 1, 1]);
    expect(windows.every(w => w.width === 1 && w.at.y === 0)).toBe(true);
    expect(changed.storeys[0].windows.slice(0, 2)).toEqual([side, separate]);
    expect(changed.storeys[0].doors).toEqual(s.doors);
    expect(changed.storeys[0].furniture).toEqual(s.furniture);
    expect(changed.storeys[1]).toEqual(s);
    expect(input).toEqual(before);
    expect(setFacade(input, 0, p(1, 0), 4, 1, true)).toEqual(changed);
    const blind = setFacade(changed, 0, p(1, 0), 0, 0, true);
    expect(blind.storeys[0].windows).toEqual([side, separate]);
    expect(changed.storeys[0].windows).toHaveLength(6);
  });

  it('adjusts the regular pitch symmetrically around a door and keeps the jambs clear', () => {
    const s = floor(box(0, 0, 18, 5));
    s.doors.push({ at: p(9, 0), along: p(1, 0), width: 3, rooms: [0, null], front: true });
    const changed = setFacade(plan(s), 0, p(9, 0), 4, 1, true).storeys[0];
    const [a, b, c, d] = changed.windows.map(w => w.at.x);
    expect(a + d).toBeCloseTo(18);
    expect(b + c).toBeCloseTo(18);
    expect(b - a).toBeCloseTo(c - b);
    expect(c - b).toBeCloseTo(d - c);
    expect(b + 0.5).toBeLessThan(7.5);
    expect(c - 0.5).toBeGreaterThan(10.5);
    const facade = wallsOf(changed).find(w => w.openings.some(o => o.door))!;
    expect(facade.openings).toHaveLength(5);
    for (let j = 1; j < facade.openings.length; j++) expect(facade.openings[j].from - facade.openings[j - 1].to).toBeGreaterThan(0.29);
  });

  it('fits a dense asymmetric request clear of stair landings, hearths, doors and corners', () => {
    const s = floor(box(0, 0, 20, 6));
    s.stairs = [{ outline: box(1.5, 0.4, 3, 1), foot: p(1.1, 0.9), head: p(4.9, 0.9) }];
    s.hearths = [{ outline: box(14.5, 0.3, 2, 0.8) }];
    s.doors = [{ at: p(10, 0), along: p(1, 0), width: 2, rooms: [0, null], front: true }];
    const changed = setFacade(plan(s), 0, p(15, 0.1), 5, 1, false).storeys[0];
    const xs = changed.windows.map(w => w.at.x);
    expect(xs).toHaveLength(5);
    xs.forEach((x, i) => {
      expect(x).toBeGreaterThan(5.9);
      expect(Math.abs(x - 10)).toBeGreaterThan(1.79);
      expect(Math.abs(x - 15.5)).toBeGreaterThan(1.79);
      expect(x).toBeLessThan(19.21);
      if (i) expect(x - xs[i - 1]).toBeGreaterThan(1.29);
    });
  });

  it('projects an oblique facade and keeps an odd window off the internal partition', () => {
    const turn = ({ x, y }: Point) => p(0.8 * x - 0.6 * y + 10, 0.6 * x + 0.8 * y - 3);
    const s = floor(box(0, 0, 6, 4).map(turn), box(6, 0, 6, 4).map(turn));
    const { windows } = setFacade(plan(s), 0, turn(p(2, 0.2)), 5, 1, true).storeys[0];
    expect(windows).toHaveLength(5);
    const pitch = windows[1].at.x - windows[0].at.x;
    windows.slice(1).forEach(({ at }, i) => expect(at.x - windows[i].at.x).toBeCloseTo(pitch));
    for (const { at, room } of windows) {
      const t = (at.x - 10) / 0.8;
      expect(at.y).toBeCloseTo(turn(p(t, 0)).y);
      expect(Math.abs(t - 6)).toBeGreaterThan(0.69);
      expect(room).toBe(t > 6 ? 1 : 0);
    }
  });

  it('reports the usable capacity without partially editing an impossible request', () => {
    const s = floor(box(0, 0, 3, 5));
    s.windows = [windowAt(1, 0)];
    const original = plan(s);
    expect(() => setFacade(original, 0, p(1, 0), 3, 1, true)).toThrow(/maximum 2/);
    expect(() => setFacade(original, 0, p(1, 0), 3, 1, false)).toThrow(/up to 2/);
    expect(s.windows).toEqual([windowAt(1, 0)]);
    expect(setFacade(original, 0, p(1, 0), 2, 1, true).storeys[0].windows).toHaveLength(2);
    expect(() => setFacade(original, 0, p(1.5, 3), 2, 1, true)).toThrow(/mur extérieur/);
    expect(() => setFacade(original, 0, p(1, 0), 1.5, 1, false)).toThrow(/whole number/);
    expect(() => setFacade(original, 0, p(1, 0), 2, 0, false)).toThrow(/positive/);
    s.wall = 0;
    expect(() => setFacade(original, 0, p(1, 0), 0, 1, false)).toThrow(/exterior wall/);
  });
});
