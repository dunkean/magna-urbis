import { beforeEach, describe, expect, it, vi } from 'vitest';
import { area, circle, combine, has, rectangle } from '../src/v2/atelier/geometry';
import { propose } from '../src/v2/atelier/propose';
import type { Design, Level, PlanStorey, Shape } from '../src/v2/atelier/types';
import type { InteriorCard, InteriorPlan } from '../src/v2/interiors/contract';
import { familyOf } from '../src/v2/interiors/families';
import { interiorPlan } from '../src/v2/interiors/plans';
import { wallsOf } from '../src/v2/interiors/walls';

// A worker double tests the adapter in Node, including bad and missing results.
// Its plans, like MU's worker cache, must remain usable after the editor changes a copy.
vi.mock('../src/v2/interiors/plans', () => ({ interiorPlan: vi.fn() }));
const worker = vi.mocked(interiorPlan);
const box = (x: number, y: number, w: number, h: number) => rectangle({ x, y }, { x: x + w, y: y + h });
const base = box(0, 0, 12, 9);
const level = (...shapes: Shape[]): Level => ({ id: 'floor', height: 3, seed: 0, windows: 'auto', parts: shapes.map((s, i) => ({ ...s, id: String(i), roof: 'auto', turn: 0, pitch: 30 })) });
const design = (...levels: Level[]): Design => ({ version: 1, name: 'Atelier', role: 'dwelling.house', culture: 'medieval-english', seed: 17, levels: levels.map((s, i) => ({ ...s, id: String(i) })) });
const flight = { outline: box(2, 1, 3, 1).outer, foot: { x: 1.6, y: 1.5 }, head: { x: 5.4, y: 1.5 } };
const make = (outer = base.outer): PlanStorey => ({ rooms: [{ kind: 'hall', body: 0, outline: outer, area: area({ outer, holes: [] }) }], doors: [], windows: [], stairs: [], hearths: [] });
const result = (...storeys: PlanStorey[]): InteriorPlan => ({ storeys, recipe: 'house', fallback: 0, attic: false, faults: [] });
const shapes = (s: PlanStorey): Shape[] => s.rooms.map(r => ({ outer: r.outline, holes: [] }));
function covered(s: PlanStorey, land: Shape[]) {
  expect(combine(shapes(s), land, 'difference')).toEqual([]);
  expect(combine(land, shapes(s), 'difference')).toEqual([]);
  expect(shapes(s).reduce((n, r) => n + area(r), 0)).toBeCloseTo(
    combine(land, [], 'union').reduce((n, r) => n + area(r), 0),
    4,
  );
}

beforeEach(() => {
  worker.mockReset().mockImplementation(async (card: InteriorCard) => {
    const s = make();
    s.rooms = card.bodies.map(({ outline }, body) => ({ ...make(outline).rooms[0], body }));
    return { ...result(s), recipe: familyOf(card.role) };
  });
});

describe('Atelier procedural interiors', () => {
  it('sends a single MU card including heights, use, culture and entrance, ignoring surplus attic floors', async () => {
    const d = design(level(base), level(base));
    d.entrance = { x: 7, y: 9 };
    d.levels[1].height = 4;
    const ground = make(),
      upper = make(),
      attic = make();
    ground.stairs.push(flight);
    upper.stairs.push(flight);
    upper.rooms[0].kind = 'chamber';
    attic.rooms[0].kind = 'loft';
    ground.furniture = [{ kind: 'table', outline: box(7, 3, 2, 1).outer }];
    worker.mockResolvedValue({ ...result(ground, upper, attic), attic: true });
    const { plan, warnings } = await propose(d);
    expect(worker).toHaveBeenCalledTimes(1);
    expect(worker).toHaveBeenCalledWith(expect.objectContaining({ culture: d.culture, role: d.role, entrance: d.entrance, neighbours: [], bodies: [{ outline: base.outer, floors: 2, eave: 7 }] }), 0);
    expect(warnings).toEqual([]);
    expect(plan.attic).toBe(false);
    expect(plan.storeys.map(s => s.rooms[0].kind)).toEqual(['hall', 'chamber']);
    expect(plan.storeys[0].stairs).toEqual([flight]);
    expect(plan.storeys[1].stairs).toEqual([flight]);
    expect(plan.storeys[0].doors.find(door => door.front)?.at).toEqual(d.entrance);
    expect(ground.doors).toHaveLength(0);
    plan.storeys[0].furniture!.length = 0;
    expect(ground.furniture).toHaveLength(1);
  });

  it('retains the wings of a court, dissolves overlaps and leaves two independent voids empty', async () => {
    const court = { ...base, holes: [box(2, 2, 3, 4).outer, box(7, 3, 2, 2).outer] };
    const wing = box(10, -2, 5, 6);
    const { plan } = await propose(design(level(court, wing)));
    expect(worker.mock.calls[0][0].bodies.length).toBeGreaterThan(1);
    const ground = plan.storeys[0];
    covered(ground, [court, wing]);
    expect(shapes(ground).some(s => has(s, { x: 3, y: 4 }) || has(s, { x: 8, y: 4 }))).toBe(false);
    expect(ground.doors.some(d => d.rooms[1] !== null)).toBe(true);
  });

  it('preserves a nonconvex outline and a round tower beyond the solver cap, including matching stairs', async () => {
    const bent = combine([base], [box(8, 6, 8, 7)], 'union')[0];
    const tower = circle({ x: 8, y: 6 }, 3.5, 24);
    const d = design(level(bent), ...Array.from({ length: 5 }, () => level(tower)));
    d.role = 'defence.tower';
    const { plan } = await propose(d);
    expect(plan.recipe).toBe('watch');
    expect(plan.storeys).toHaveLength(6);
    covered(plan.storeys[0], [bent]);
    plan.storeys.slice(1).forEach((s, j) => {
      covered(s, [tower]);
      expect(s.stairs.length).toBeGreaterThan(0);
      expect(plan.storeys[j].stairs).toContainEqual(s.stairs[0]);
      expect(s.doors.every(d => d.rooms[1] !== null)).toBe(true);
    });
  });

  it('keeps neighbouring floors byte-for-byte stable on a scoped reroll, including the connections', async () => {
    worker.mockImplementation(async (_, seed) => {
      const lower = make(),
        upper = make();
      const f = seed ? { ...flight, foot: { x: 1.8, y: 1.5 } } : flight;
      lower.stairs = [f];
      upper.stairs = [f];
      upper.rooms[0].kind = seed ? 'chamber' : 'dormitory';
      return result(lower, upper);
    });
    const d = design(level(base), level(base));
    const a = await propose(d);
    d.levels[1].seed = 3;
    const b = await propose(d);
    expect(a.plan.storeys[0]).toEqual(b.plan.storeys[0]);
    expect(b.plan.storeys[1].stairs).toEqual([flight]);
    expect(b.plan.storeys[1].rooms[0].kind).toBe('chamber');
    expect(await propose(d)).toEqual(b);
  });

  it('never edits a fixed storey, even when the automatic floor has no compatible access', async () => {
    const fixed = make();
    fixed.furniture = [{ kind: 'bench', outline: box(4, 4, 2, 0.6).outer }];
    const d = design({ ...level(base), fixed, windows: 'more', seed: 3 }, level(base));
    const before = structuredClone(d);
    const { plan, warnings } = await propose(d);
    expect(d).toEqual(before);
    expect(plan.storeys[0]).toEqual(before.levels[0].fixed);
    expect(plan.storeys[0]).not.toBe(fixed);
    expect(plan.storeys[1].stairs).toEqual([]);
    expect(warnings.join(' ')).toContain('edited plan');
    fixed.stairs = [flight];
    expect((await propose(d)).plan.storeys[1].stairs).toEqual([flight]);
  });

  it('keeps openings on the facade with their correct room and respects window overrides', async () => {
    const floor = make();
    floor.windows = [{ at: { x: 3, y: 0 }, along: { x: 1, y: 0 }, room: 0, width: 1 }];
    worker.mockResolvedValue(result(floor));
    const d = design(level(base));
    const auto = (await propose(d)).plan.storeys[0];
    expect(auto.windows).toEqual(floor.windows);
    d.levels[0].windows = 'more';
    const more = (await propose(d)).plan.storeys[0];
    expect(more.windows.length).toBeGreaterThan(auto.windows.length);
    for (const w of wallsOf(more)) {
      for (let j = 1; j < w.openings.length; j++) expect(w.openings[j].from).toBeGreaterThan(w.openings[j - 1].to);
    }
    d.levels[0].windows = 'none';
    expect((await propose(d)).plan.storeys[0].windows).toHaveLength(0);
    expect(floor.windows).toHaveLength(1);
  });

  it('keeps an open site wall-less and a church with a terrace and altar intact', async () => {
    const d = design({ ...level(base), windows: 'more' });
    d.role = 'open.plaza';
    const plaza = make();
    plaza.rooms[0].kind = 'court';
    plaza.wall = 0;
    worker.mockResolvedValueOnce({ ...result(plaza), recipe: 'plaza' });
    expect((await propose(d)).plan.storeys[0]).toEqual(plaza);
    d.role = 'worship.parish';
    const church = make(box(0, 0, 12, 7).outer);
    church.wall = 0.8;
    church.grounds = [{ kind: 'dais', outline: box(0, 7, 12, 2).outer }];
    church.furniture = [{ kind: 'altar', outline: box(5, 3, 2, 1).outer }];
    worker.mockResolvedValueOnce({ ...result(church), recipe: 'church', fallback: 1 });
    const { plan, warnings } = await propose(d);
    expect(warnings).toEqual([]);
    expect(plan.recipe).toEqual('church');
    expect(plan.storeys[0]).toMatchObject({ wall: 0.8, grounds: church.grounds, furniture: church.furniture });
  });

  it('keeps an overhanging room and locates new stairs only on shared floor area', async () => {
    const overhang = box(6, -2, 10, 9);
    const { plan, warnings } = await propose(design(level(base), level(overhang)));
    expect(warnings).toEqual([]);
    const [ground, upper] = plan.storeys;
    covered(upper, [overhang]);
    expect(ground.stairs).toHaveLength(1);
    expect(upper.stairs).toEqual(ground.stairs);
    const { outline, foot, head } = ground.stairs[0];
    for (const p of [...outline, foot, head]) {
      expect(has(base, p)).toBe(true);
      expect(has(overhang, p)).toBe(true);
    }
  });

  it('reports the bare MU emergency shell and still suggests usable rooms', async () => {
    const shell = make();
    shell.wall = 0.3;
    worker.mockResolvedValue({ ...result(shell), fallback: 1 });
    const { plan, warnings } = await propose(design(level(base)));
    expect(warnings.join(' ')).toContain('simplified');
    expect(plan.storeys[0].doors.some(d => d.front)).toBe(true);
    expect(plan.storeys[0].doors.some(d => d.rooms[1] !== null)).toBe(true);
    expect(plan.storeys[0].furniture?.length).toBeGreaterThan(0);
    covered(plan.storeys[0], [base]);
  });

  it('rejects a solver bridge over a void, divides a floor the solver gave up on and preserves empty levels', async () => {
    const court = { ...base, holes: [box(4, 3, 4, 3).outer] };
    worker.mockResolvedValueOnce(result(make())).mockResolvedValue({ ...result(), fallback: 2 });
    const d = design(level(court), level(), level(base));
    const { plan, warnings } = await propose(d);
    covered(plan.storeys[0], [court]);
    expect(plan.storeys[1].rooms).toEqual([]);
    covered(plan.storeys[2], [base]);
    expect(plan.storeys[2].rooms.length).toBeGreaterThan(1);
    expect(warnings.join(' ')).toContain('simplified');
    expect(warnings.join(' ')).toContain('for a stair');
  });

  it('reports a failed planner instead of accepting another building', async () => {
    worker.mockRejectedValue(new Error('The floor plan module could not be loaded.'));
    await expect(propose(design(level(base)))).rejects.toThrow('could not be loaded');
  });
});
