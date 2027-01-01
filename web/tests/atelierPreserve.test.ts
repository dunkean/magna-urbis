import { beforeEach, describe, expect, it, vi } from 'vitest';
import { area, circle, combine, rectangle, transform, validateDesign } from '../src/v2/atelier/geometry';
import { fits, footprint } from '../src/v2/atelier/planFootprint';
import { prepareLayouts } from '../src/v2/atelier/preserve';
import { propose } from '../src/v2/atelier/propose';
import type { Design, Level, PlanStorey, Shape } from '../src/v2/atelier/types';
import { interiorPlan } from '../src/v2/interiors/plans';

vi.mock('../src/v2/interiors/plans', () => ({ interiorPlan: vi.fn() }));
const worker = vi.mocked(interiorPlan);
const box = (x: number, y: number, w: number, h: number) => rectangle({ x, y }, { x: x + w, y: y + h });
const base = box(0, 0, 12, 9);
const flight = { outline: box(2, 1, 3, 1).outer, foot: { x: 1.6, y: 1.5 }, head: { x: 5.4, y: 1.5 } };
const room = (s: Shape) => ({ outline: s.outer, body: 0, area: area(s), kind: 'parlour' as const });
const layout = (): PlanStorey => ({
  rooms: [room(box(0, 0, 6, 9)), { ...room(box(6, 0, 6, 9)), kind: 'kitchen' }],
  furniture: [
    { kind: 'table', outline: box(2, 5, 1, 2).outer },
    { kind: 'rack', outline: box(8, 3, 2, 1).outer },
  ],
  stairs: [],
  hearths: [],
  doors: [
    { at: { x: 3, y: 0 }, along: { x: 1, y: 0 }, width: 1, rooms: [0, null], front: true },
    { at: { x: 6, y: 5 }, along: { x: 0, y: 1 }, width: 1, rooms: [0, 1], front: false },
  ],
  windows: [{ at: { x: 12, y: 5 }, along: { x: 0, y: 1 }, width: 1, room: 1 }],
});
const level = (id: string): Level => ({ id, height: 3, seed: 0, windows: 'auto', parts: [{ ...base, id: id + '-part', turn: 0, roof: 'auto', pitch: 30 }], layout: layout() });
const design = (): Design => ({ version: 1, name: 'Test', role: 'dwelling.house', culture: 'european-organic', seed: 3, levels: [level('ground')] });

beforeEach(() => {
  worker.mockReset().mockImplementation(async card => {
    const s: PlanStorey = { rooms: card.bodies.map(({ outline }, body) => ({ ...room({ outer: outline, holes: [] }), body, kind: 'chamber' })), stairs: [], doors: [], windows: [], hearths: [] };
    return { recipe: 'house', storeys: [s], attic: false, fallback: 0, faults: [] };
  });
});

describe('Atelier keeps the accepted layout', () => {
  it('unlocks the edited plan intact and persists it through style, height and roof changes', async () => {
    const d = design();
    d.levels[0].fixed = layout();
    d.levels[0].layout!.rooms[0].kind = 'store';
    const next = structuredClone(d);
    delete next.levels[0].fixed;
    next.culture = 'medieval-english';
    next.levels[0].height++;
    next.levels[0].parts[0].pitch++;
    prepareLayouts(d, next);
    const saved = validateDesign(JSON.parse(JSON.stringify(next)));
    const { plan } = await propose(saved);
    expect(plan.storeys[0]).toEqual(d.levels[0].fixed);
    plan.storeys[0].rooms.length = 0;
    expect(saved.levels[0].layout!.rooms).toHaveLength(2);
    expect(worker).not.toHaveBeenCalled();
  });

  it('keeps neighbouring floors and their stairs on a scoped reroll, protecting fixed layouts on a full reroll', async () => {
    const d = design();
    d.levels.push(level('up'));
    for (const l of d.levels) l.layout!.stairs = [flight];
    const next = structuredClone(d);
    next.levels[1].seed++;
    prepareLayouts(d, next);
    expect(next.levels[1].layout).toBeUndefined();
    const { plan } = await propose(next);
    expect(plan.storeys[0]).toEqual(d.levels[0].layout);
    expect(plan.storeys[1].stairs).toEqual([flight]);
    d.levels[1].fixed = layout();
    const all = structuredClone(d);
    all.seed++;
    prepareLayouts(d, all);
    expect(all.levels[0].layout).toBeUndefined();
    expect(all.levels[1].fixed).toEqual(d.levels[1].fixed);
  });

  it('only asks MU for the new wing and rehangs openings on the actual exterior', async () => {
    const d = design();
    d.levels[0].fixed = layout();
    const before = structuredClone(d);
    const next = structuredClone(d);
    Object.assign(next.levels[0].parts[0], combine([base], [box(9, 2, 8, 6)], 'union')[0]);
    prepareLayouts(d, next);
    const { plan } = await propose(validateDesign(next));
    const s = plan.storeys[0];
    expect(worker).toHaveBeenCalledTimes(1);
    expect(worker.mock.calls[0][0].bodies[0].outline.every(p => p.x >= 12)).toBe(true);
    expect(s.rooms.map(r => r.kind)).toEqual(['parlour', 'kitchen', 'chamber']);
    expect(s.furniture!.slice(0, 2)).toEqual(d.levels[0].fixed!.furniture);
    expect(s.furniture!.slice(2).some(f => f.kind === 'bed' && f.outline.every(p => p.x >= 12))).toBe(true);
    expect(s.windows.some(w => w.at.x === 12 && w.at.y === 5)).toBe(false);
    expect(s.doors.some(o => o.rooms.includes(2) && o.rooms.includes(1))).toBe(true);
    expect(fits(s, footprint(next.levels[0]).land)).toBe(true);
    expect(d).toEqual(before);
  });

  it('keeps a bed along the entire join and ignores tiny gaps between existing rooms', async () => {
    const d = design();
    const accepted = d.levels[0].layout!;
    accepted.rooms[1].outline = box(6 + 1e-14, 0, 6 - 1e-14, 9).outer;
    accepted.furniture!.push({ kind: 'bed', outline: box(10.2, 2.5, 1.5, 3).outer });
    const next = structuredClone(d);
    Object.assign(next.levels[0].parts[0], combine([base], [box(9, 3, 7, 2)], 'union')[0]);
    prepareLayouts(d, next);
    const { plan } = await propose(validateDesign(next));
    const s = plan.storeys[0];
    // The existing bed stays in place. Only the new wing may receive additional furniture.
    const old = accepted.furniture!.length;
    expect(s.furniture!.slice(0, old)).toEqual(accepted.furniture);
    expect(s.furniture!.slice(old).every(f => f.outline.every(p => p.x >= 12))).toBe(true);
    expect(s.rooms.at(-1)?.outline.every(p => p.x >= 12)).toBe(true);
    expect(s.doors.some(o => o.rooms[0] === 2 && o.rooms[1] === null)).toBe(true);
    expect(validateDesign({ ...next, levels: [{ ...next.levels[0], layout: s, extend: undefined }] }).levels[0].layout).toEqual(s);
  });

  it('cuts a courtyard through a room and loose partition, retaining all furnishings outside the void', async () => {
    const d = design();
    d.levels[0].looseWalls = [{ a: { x: 7, y: 3.5 }, b: { x: 11, y: 3.5 } }];
    const next = structuredClone(d);
    next.levels[0].parts[0].holes = [circle({ x: 9, y: 3.5 }, 1.4, 24).outer];
    const notes = prepareLayouts(d, next);
    const s = (await propose(next)).plan.storeys[0];
    expect(notes.join(' ')).toContain('furniture');
    expect(s.furniture).toEqual([d.levels[0].layout!.furniture![0]]);
    expect(next.levels[0].looseWalls).toHaveLength(2);
    expect(fits(s, footprint(next.levels[0]).land)).toBe(true);
    expect(worker).not.toHaveBeenCalled();
  });

  it('moves furnishings, openings, entrance and partitions together without rotating tangents', async () => {
    const d = design();
    d.entrance = { x: 3, y: 0 };
    d.levels[0].looseWalls = [{ a: { x: 7, y: 6 }, b: { x: 9, y: 6 } }];
    const next = structuredClone(d);
    Object.assign(next.levels[0].parts[0], transform(base, { x: 21, y: -3 }));
    prepareLayouts(d, next);
    const s = (await propose(next)).plan.storeys[0];
    expect(next.entrance).toEqual({ x: 24, y: -3 });
    expect(s.doors[0]).toMatchObject({ at: next.entrance, along: { x: 1, y: 0 } });
    expect(s.furniture![0].outline).toEqual(box(23, 2, 1, 2).outer);
    expect(next.levels[0].looseWalls![0].a).toEqual({ x: 28, y: 3 });
    expect(worker).not.toHaveBeenCalled();
  });

  it('changes windows and entrance without drawing a different plan', async () => {
    const d = design(),
      next = structuredClone(d);
    next.entrance = { x: 9, y: 0 };
    next.levels[0].windows = 'none';
    prepareLayouts(d, next);
    const s = (await propose(next)).plan.storeys[0];
    expect(s.windows).toEqual([]);
    expect(s.doors.find(o => o.front)?.at).toEqual(next.entrance);
    expect(s.rooms).toEqual(d.levels[0].layout!.rooms);
    expect(s.furniture).toEqual(d.levels[0].layout!.furniture);
    expect(worker).not.toHaveBeenCalled();
  });

  it('copies a furnished level and drops only its orphaned flight after deletion', async () => {
    const d = design(),
      next = structuredClone(d);
    next.levels.push(level('copy'));
    prepareLayouts(d, next);
    const [ground, upper] = (await propose(next)).plan.storeys;
    expect(ground.stairs.length).toBeGreaterThan(0);
    expect(ground.stairs).toEqual(upper.stairs);
    expect(upper.doors.every(o => o.rooms[1] !== null)).toBe(true);
    expect(upper.furniture).toEqual(d.levels[0].layout!.furniture);
    const single = structuredClone(next);
    single.levels.pop();
    prepareLayouts(next, single);
    expect((await propose(single)).plan.storeys[0]).toEqual(d.levels[0].layout);
    expect(worker).not.toHaveBeenCalled();
  });
});
