import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accessGraph, accessIssues } from '../src/v2/atelier/accessGraph';
import { addBasement, basementDepth } from '../src/v2/atelier/basement';
import { example, level, part, readDesign } from '../src/v2/atelier/document';
import { LEVEL_LIMIT, rectangle, validateDesign } from '../src/v2/atelier/geometry';
import type { RoofRange } from '../src/v2/atelier/pickVolume';
import { prepareLayouts } from '../src/v2/atelier/preserve';
import { propose } from '../src/v2/atelier/propose';
import { atelierModel } from '../src/v2/atelier/scene';
import type { Design, PlanStorey } from '../src/v2/atelier/types';
import { STRIDE } from '../src/v2/interiors/model';
import { interiorPlan } from '../src/v2/interiors/plans';

vi.mock('../src/v2/interiors/plans', () => ({ interiorPlan: vi.fn() }));
const worker = vi.mocked(interiorPlan);
const box = (x: number, y: number, w: number, h: number) => rectangle({ x, y }, { x: x + w, y: y + h });
const base = box(0, 0, 10, 7);
const entrance = { x: 5, y: 0 };
const ground = (): PlanStorey => ({
  rooms: [{ kind: 'passage', body: 0, area: 70, outline: base.outer }],
  doors: [{ rooms: [0, null], along: { x: 1, y: 0 }, width: 1, front: true, at: entrance }],
  windows: [{ at: { x: 7, y: 7 }, along: { x: 1, y: 0 }, width: 1, room: 0 }],
  furniture: [{ pinned: true, kind: 'chest', outline: box(2, 2, 1, 1).outer }],
  stairs: [],
  hearths: [],
});
const design = (): Design => ({ ...example(true, true), levels: [level([part(base)])], entrance, role: 'dwelling.house' });

beforeEach(() => {
  worker.mockReset().mockImplementation(async card => ({ storeys: [ground()], attic: false, fallback: 0, faults: [], recipe: card.role === 'storage' ? 'store' : 'house' }));
});

describe('Atelier cellars', () => {
  it('copies just the selected wing and court, with new identities and no roof, usage or floor plan', () => {
    const d = design();
    const wing = part({ ...box(10, 0, 8, 8), holes: [box(12, 2, 3, 3).outer] });
    Object.assign(wing, { program: 'tower', extra: 7, roofGroup: 'group', coverMaterial: 'tile' });
    d.levels[0].parts.push(wing);
    d.levels[0].fixed = ground();
    d.setting = 'fantasy';
    const original = structuredClone(d.levels);
    addBasement(d, wing.id);
    expect(d.basements).toBe(1);
    expect(d.levels.slice(1)).toEqual(original);
    const [cellar] = d.levels;
    expect(cellar.parts).toHaveLength(1);
    expect(cellar.parts[0]).toMatchObject({ outer: wing.outer, holes: wing.holes, roof: 'none' });
    expect(cellar.parts[0].holes[0][0]).not.toBe(wing.holes[0][0]);
    expect(cellar.parts[0].id).not.toBe(wing.id);
    for (const key of ['program', 'extra', 'roofGroup', 'coverMaterial']) expect(cellar.parts[0]).not.toHaveProperty(key);
    expect(cellar.fixed ?? cellar.layout).toBeUndefined();
    addBasement(d);
    expect(new Set(d.levels.map(l => l.id)).size).toBe(3);
    expect(readDesign(JSON.stringify(d))).toEqual(d);
  });

  it('rejects invalid counts, unknown settings and additions beyond the document budget atomically', () => {
    const d = design();
    for (const basements of [1, -1, 0.1, null, '1']) expect(() => validateDesign({ ...d, basements })).toThrow(/basements/);
    expect(() => validateDesign({ ...d, setting: 'other' })).toThrow(/setting/);
    expect(validateDesign({ ...d, basements: 0, setting: 'realistic' }).setting).toBe('realistic');
    expect(() => addBasement(example(true, true))).toThrow();
    d.levels = Array.from({ length: LEVEL_LIMIT }, () => level([part(base)]));
    const previous = structuredClone(d);
    expect(() => addBasement(d)).toThrow();
    expect(d).toEqual(previous);
  });

  it('preserves the accepted ground floor, entrance, furniture and windows and removes the orphaned flight on deletion', async () => {
    const before = design();
    before.levels[0].layout = ground();
    const d = structuredClone(before);
    addBasement(d);
    prepareLayouts(before, d);
    expect(d.levels[1]).toEqual(before.levels[0]);
    const { plan } = await propose(d);
    expect(plan.ground).toBe(1);
    const [below, street] = plan.storeys;
    expect(worker).toHaveBeenCalledTimes(1);
    expect(worker.mock.calls[0][0].role).toBe('storage');
    expect(below.windows).toEqual([]);
    expect(below.doors.every(door => door.rooms[1] !== null)).toBe(true);
    expect(below.stairs).toHaveLength(1);
    expect(street.stairs).toEqual(below.stairs);
    expect({ ...street, stairs: [] }).toEqual(before.levels[0].layout);
    expect(accessGraph(plan.storeys, 1)[0][0].reachable).toBe(true);
    d.levels.forEach((l, i) => (l.layout = plan.storeys[i]));
    const next = structuredClone(d);
    next.levels.shift();
    next.basements = 0;
    prepareLayouts(d, next);
    expect(next.levels).toEqual(before.levels);
  });

  it('uses the same MU card above grade and never treats a cellar door as a street entrance', async () => {
    const d = design();
    await propose(d);
    const original = worker.mock.calls[0];
    worker.mockClear();
    addBasement(d);
    const { plan } = await propose(d);
    expect(worker.mock.calls.find(([card]) => card.role === d.role)).toEqual(original);
    const [cellar, street] = plan.storeys;
    expect(street.doors.find(door => door.front)?.at).toEqual(entrance);
    cellar.doors = ground().doors;
    const graph = accessGraph(plan.storeys, 1);
    expect(graph[1][0].depth).toBe(0);
    expect(graph[0][0].depth).toBe(1);
    street.doors = [];
    expect(accessGraph(plan.storeys, 1)[0][0].reachable).toBe(false);
  });

  it('keeps the basement under the selected annex and leaves the rest of the accepted building alone', async () => {
    const d = design();
    const street = ground();
    const annex = part(box(10, 0, 7, 7));
    d.levels[0].parts.push(annex);
    street.rooms.push({ kind: 'gallery', outline: annex.outer, body: 1, area: 49 });
    street.doors.push({ rooms: [0, 1], at: { x: 10, y: 3 }, along: { x: 0, y: 1 }, width: 1, front: false });
    d.levels[0].layout = street;
    addBasement(d, annex.id);
    const { plan } = await propose(d);
    const [below, above] = plan.storeys;
    expect(below.stairs).toHaveLength(1);
    expect(below.stairs[0].outline.every(p => p.x > 10 && p.x < 17)).toBe(true);
    expect({ ...above, stairs: [] }).toEqual(street);
    expect(accessGraph(plan.storeys, 1)[0].every(node => node.reachable)).toBe(true);
  });

  it('never clears furniture in an accepted room to make space for the descending flight', async () => {
    const d = design();
    const street = ground();
    street.furniture = [{ kind: 'rug', outline: box(0.1, 0.1, 9.8, 6.8).outer }];
    d.levels[0].layout = street;
    addBasement(d);
    const { plan, warnings } = await propose(d);
    expect(plan.storeys[1]).toEqual(street);
    expect(plan.storeys[0].stairs).toHaveLength(0);
    expect(warnings.join(' ')).toContain('for a stair');
  });

  it('continues a gallery stair down two floors and fits archives behind internal doors', async () => {
    const d = design();
    d.role = 'civic.academy';
    d.levels = [level([part(box(0, 0, 24, 16))])];
    d.entrance = { x: 0, y: 8 };
    addBasement(d);
    addBasement(d);
    const { plan, warnings } = await propose(d);
    const graph = accessGraph(plan.storeys, 2);
    for (const i of [0, 1]) {
      const cellar = plan.storeys[i];
      expect(cellar.stairs).toHaveLength(1);
      expect(cellar.stairs).toEqual(plan.storeys[i + 1].stairs);
      expect(cellar.windows).toHaveLength(0);
      expect(cellar.doors.every(door => door.rooms[1] !== null)).toBe(true);
      expect(cellar.rooms.some(r => r.purpose === 'archive')).toBe(true);
      expect(cellar.furniture?.length).toBeGreaterThan(0);
      expect(
        graph[i].every(n => n.reachable),
        warnings.join(' '),
      ).toBe(true);
      expect(accessIssues(graph[i]).privateStairs).toEqual([]);
    }
  });

  it('reports an inaccessible cellar under a locked storey and a floating upper floor even after reloading', async () => {
    const d = design();
    const locked = ground();
    d.levels[0].fixed = locked;
    addBasement(d);
    const upper = level([part(box(20, 0, 10, 7))]);
    upper.fixed = { ...ground(), rooms: [{ ...locked.rooms[0], outline: upper.parts[0].outer }], furniture: [], doors: [], windows: [] };
    d.levels.push(upper);
    const { plan, warnings } = await propose(d);
    expect(plan.storeys[1]).toEqual(locked);
    expect(warnings.join(' ')).toContain('edited plan');
    d.levels[0].layout = plan.storeys[0];
    const reopened = await propose(readDesign(JSON.stringify(d)));
    expect(reopened.warnings.join(' ')).toContain('without access');
    expect(reopened.warnings.join(' ')).toContain('no support');
  });

  it('leaves the closed mesh and roof height unchanged, with the right roof index and a negative cutaway elevation', async () => {
    const d = design();
    d.levels[0].layout = ground();
    d.levels[0].parts[0].roof = 'gable';
    const whole = atelierModel(d, (await propose(d)).plan, -1);
    addBasement(d);
    d.levels[0].height = 3.4;
    d.levels[0].layout = { ...ground(), windows: [], doors: [] };
    const plan = (await propose(d)).plan;
    const ranges: RoofRange[] = [];
    const closed = atelierModel(d, plan, -1, undefined, ranges);
    expect(closed.data).toEqual(whole.data);
    expect(ranges.slice(1).map(r => r.level)).toEqual([1]);
    const below = atelierModel(d, plan, 0);
    expect(below.bounds![0]).toBeCloseTo(-0.4 - basementDepth(d));
    expect(below.bounds![1]).toBeLessThan(0);
    const street = atelierModel(d, plan, 1);
    expect(street.bounds![1]).toBeCloseTo(2.15);
    expect(street.bounds![0]).toBeCloseTo(-0.4);
    // The top of the yard must stay under the street door, even if the
    // building has a deep cellar. Test the actual triangles, not the camera.
    const yard: number[] = [];
    for (let k = 0; k < street.data.length; k += STRIDE) if (street.data[k + 4] > 0.99 && Math.hypot(street.data[k], street.data[k + 2]) > street.radius + 6) yard.push(street.data[k + 1]);
    expect(Math.max(...yard)).toBeCloseTo(0);
  });
});
