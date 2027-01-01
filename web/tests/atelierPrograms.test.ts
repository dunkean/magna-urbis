import { beforeEach, describe, expect, it, vi } from 'vitest';
import { area, rectangle, validateDesign } from '../src/v2/atelier/geometry';
import { fits, footprint } from '../src/v2/atelier/planFootprint';
import { propose } from '../src/v2/atelier/propose';
import type { Design, Level, Part, PlanStorey } from '../src/v2/atelier/types';
import { interiorPlan } from '../src/v2/interiors/plans';

vi.mock('../src/v2/interiors/plans', () => ({ interiorPlan: vi.fn() }));
const worker = vi.mocked(interiorPlan);

const part = (id: string, program: Part['program'], x: number, y: number, w: number, h: number): Part => ({ ...rectangle({ x, y }, { x: x + w, y: y + h }), id, program, roof: 'auto', pitch: 30, turn: 0 });
const level = (id: string, ...parts: Part[]): Level => ({ id, parts, seed: 0, height: 3, windows: 'auto' });
const design = (role: string, ...levels: Level[]): Design => ({ version: 1, name: 'Atelier', role, culture: 'european-organic', seed: 7, levels });
const shell = (p: Part): PlanStorey => ({ rooms: [{ kind: 'hall', area: area(p), body: 0, outline: p.outer }], doors: [], windows: [], stairs: [], hearths: [] });

beforeEach(() => {
  // A planner that found nothing, as opposed to one that failed.
  worker.mockReset().mockResolvedValue({ storeys: [], attic: false, fallback: 2, faults: [], recipe: 'house' });
});

describe('Atelier building programmes', () => {
  it('keeps the furnished MU keep and provides a through gate and an unfurnished wall walk', async () => {
    const keep = part('k', 'keep', 0, 0, 12, 9);
    keep.extra = 2;
    const wall = part('w', 'rampart', 12, 0, 9, 2);
    const gate = part('g', 'gate', 21, 0, 5, 6);
    const d = design('defence.castle', level('0', keep, wall, gate));
    d.entrance = { x: 23.5, y: 0 };
    const native = shell(keep);
    native.furniture = [{ kind: 'throne', outline: rectangle({ x: 4, y: 3 }, { x: 5, y: 4 }).outer }];
    worker.mockResolvedValue({ storeys: [native], attic: false, fallback: 1, faults: [], recipe: 'fort' });
    const { plan } = await propose(d);
    const ground = plan.storeys[0];
    expect(worker.mock.calls[0][0].bodies).toEqual([{ outline: keep.outer, floors: 1, eave: 5 }]);
    expect(ground.rooms.map(r => r.kind)).toEqual(['hall', 'passage', 'gateway']);
    expect(ground.furniture).toEqual(native.furniture);
    expect(ground.doors.find(o => o.front)?.at).toEqual(d.entrance);
    expect(ground.doors.filter(o => o.rooms[0] === 2 && o.rooms[1] === null)).toHaveLength(2);
    expect(ground.windows.every(w => w.room === 0)).toBe(true);
    expect(fits(ground, footprint(d.levels[0]).land)).toBe(true);
    expect(native.rooms).toHaveLength(1);
    d.levels[0].layout = ground;
    const reopened = validateDesign(JSON.parse(JSON.stringify(d)));
    expect((await propose(reopened)).plan.storeys).toEqual(plan.storeys);
    expect(worker).toHaveBeenCalledTimes(1);
  });

  it('retains the open nave, choir and separate belfry when MU cannot solve the whole church', async () => {
    const tower = part('t', 'tower', -6, 2, 6, 6);
    const d = design('worship.parish', level('0', part('n', 'nave', 0, 0, 18, 10), part('c', 'choir', 18, 1, 6, 8), tower), level('1', tower));
    d.entrance = { x: -6, y: 5 };
    const { plan, warnings } = await propose(d);
    const [ground, upper] = plan.storeys;
    expect(warnings.join(' ')).toContain('simplified');
    expect(ground.rooms.map(r => r.kind)).toEqual(['hall', 'choir', 'tower']);
    expect(ground.rooms[0].zone).toEqual(ground.rooms[1].zone);
    expect(ground.furniture?.map(f => f.kind)).toContain('altar');
    expect(ground.doors.some(o => o.front)).toBe(true);
    expect(upper.rooms.map(r => r.kind)).toEqual(['tower']);
    expect(upper.stairs).toHaveLength(1);
    expect(upper.stairs).toEqual(ground.stairs);
    expect(upper.doors.every(o => o.rooms[1] !== null)).toBe(true);
    for (const [i, l] of d.levels.entries()) {
      l.layout = plan.storeys[i];
      expect(fits(l.layout, footprint(l).land)).toBe(true);
    }
    expect(validateDesign(d).levels.map(l => l.layout)).toEqual(plan.storeys);
  });

  it('keeps a preserved floor furnished when the only possible stair would displace its contents', async () => {
    const p = part('t', 'tower', 0, 0, 6, 6);
    const d = design('defence.tower', level('0', p), level('1', p));
    const s = shell(p);
    s.furniture = [{ kind: 'rug', outline: rectangle({ x: 0.1, y: 0.1 }, { x: 5.9, y: 5.9 }).outer }];
    d.levels[0].layout = s;
    const { plan, warnings } = await propose(d);
    expect(plan.storeys[0]).toEqual(s);
    expect(warnings.join(' ')).toContain('for a stair');
  });

  it('fills only an omitted wing and preserves the worker’s equipment', async () => {
    const hall = part('h', undefined, 0, 0, 16, 10);
    const d = design('civic.hospital', level('0', hall, part('a', undefined, 16, 0, 8, 8)));
    const native = shell(hall);
    native.rooms[0].kind = 'dormitory';
    native.furniture = [{ kind: 'bed', outline: rectangle({ x: 2, y: 2 }, { x: 3, y: 4 }).outer }];
    worker.mockResolvedValue({ storeys: [native], attic: false, fallback: 1, faults: [], recipe: 'hospital' });
    const { plan, warnings } = await propose(d);
    expect(warnings.join(' ')).toContain('ailes');
    expect(plan.storeys[0].furniture).toContainEqual(native.furniture[0]);
    expect(plan.storeys[0].doors.some(o => o.rooms[1] !== null)).toBe(true);
    expect(fits(plan.storeys[0], footprint(d.levels[0]).land)).toBe(true);
  });
});
