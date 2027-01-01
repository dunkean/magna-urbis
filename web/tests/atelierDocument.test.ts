import { describe, it, expect } from 'vitest';
import { example, Journal, fromPlan, readDesign } from '../src/v2/atelier/document';
import { storeysOf } from '../src/v2/atelier/massing';
import type { InteriorPlan, Proposal } from '../src/v2/atelier/types';
import { area, combine } from '../src/v2/atelier/geometry';

describe('atelier documents', () => {
  it('joins room corners separated by roundoff without changing the plan or filling a courtyard', () => {
    const box = (x: number, y: number, right: number, bottom: number) => [
      { x, y },
      { x: right, y },
      { x: right, y: bottom },
      { x, y: bottom },
    ];
    const rooms = [box(0, 0, 5, 2), box(5 + 1e-10, 0, 10, 2), box(0, 2, 6, 6), box(8, 2, 10, 6), box(0, 6, 10, 8)].map(outline => ({ outline, kind: 'hall' as const, area: area({ outer: outline, holes: [] }), body: 0 }));
    const plan: InteriorPlan = { recipe: 'house', attic: false, fallback: 0, faults: [], storeys: [{ rooms, doors: [], windows: [], stairs: [], hearths: [] }] };
    const card = { id: 'pal', role: 'dwelling.row', bodies: [{ outline: box(0, 0, 10, 8), floors: 1 }], entrance: { x: 1, y: 0 }, neighbours: [] };
    const design = readDesign(JSON.stringify(fromPlan(card, plan, 'Pal')));
    const [floor] = design.levels;
    expect(floor.parts).toHaveLength(1);
    expect(floor.parts[0].holes).toHaveLength(1);
    expect(area(floor.parts[0])).toBeCloseTo(72, 7);
    expect(floor.fixed!.rooms).toEqual(rooms);
  });
  it('opens a triangular row house without a millimetre slit at an oblique T-junction', () => {
    const point = (x: number, y: number) => ({ x: 875.7312 + x, y: 529.3721 + y });
    const a = point(0, 0),
      b = point(13, 0),
      c = point(0, 10),
      d = point(5.59, 5.7);
    const m = point(5.59 * 0.33, 5.7 * 0.33);
    const n = point(5.59 * 0.67, 5.7 * 0.67);
    const rooms = [
      [a, d, c],
      [a, b, m],
      [m, b, n],
      [n, b, d],
    ].map(outline => ({ body: 0, kind: 'chamber' as const, area: area({ outer: outline, holes: [] }), outline }));
    const gridRooms = rooms.map(r => ({ outer: r.outline.map(p => ({ x: p.x - a.x, y: p.y - a.y })), holes: [] }));
    expect(() => combine(gridRooms, [], 'union')).toThrow('Boolean result is invalid on the millimetre grid');
    const floor = { rooms, doors: [], windows: [{ at: point(2.5, 0), along: { x: 1, y: 0 }, width: 1, room: 1 }], stairs: [], hearths: [] };
    const plan: InteriorPlan = { recipe: 'house', attic: false, fallback: 0, faults: [], storeys: [floor, floor] };
    const design = fromPlan({ id: 'row', role: 'dwelling.row', culture: 'european-organic', bodies: [{ outline: [a, b, c], floors: 2 }], entrance: b, neighbours: [] }, plan, 'Row');
    for (const l of readDesign(JSON.stringify(design)).levels) {
      expect(l.parts).toHaveLength(1);
      expect(l.parts[0].holes).toEqual([]);
      expect(area(l.parts[0])).toBeCloseTo(65, 7);
      expect(l.fixed!.rooms).toHaveLength(4);
      expect(l.fixed!.rooms[1].outline[2].x).toBeCloseTo(1.8447, 8);
      expect(l.fixed!.windows[0].at.x).toBeCloseTo(2.5, 8);
    }
  });
  it('lets the last import supersede earlier candidates without cancelling the visible plan', async () => {
    const journal = new Journal({ design: example(true), level: 0 });
    const result = { warnings: [], reduced: [], plan: {} as InteriorPlan };
    const plan = journal.compute(async () => result);
    const first = journal.beginReplacement();
    const last = journal.beginReplacement();
    expect(first.aborted).toBe(true);
    expect(last.aborted).toBe(false);
    expect(await plan).toBe(result);
    journal.cancelReplacement();
    expect(last.aborted).toBe(true);
    expect(journal.undoable).toBe(false);
  });
  it('never revives a cancelled candidate when undo and redo restore the same snapshot', () => {
    const journal = new Journal({ design: example(true), level: 0 });
    const first = journal.beginReplacement();
    const later = { design: example(true, true), level: 0 };
    journal.commit(later);
    expect(first.aborted).toBe(true);
    const second = journal.beginReplacement();
    journal.travel(true);
    const third = journal.beginReplacement();
    journal.travel(false);
    expect(journal.now).toBe(later);
    expect(second.aborted).toBe(true);
    expect(third.aborted).toBe(true);
  });
  it('ignores a stale solver result even when the new gesture is undone', async () => {
    const doc = example(true),
      history = new Journal({ design: doc, level: 0 });
    let finish!: (p: Proposal) => void;
    const pending = history.compute(() => new Promise(resolve => (finish = resolve)));
    history.commit({ design: example(true, true), level: 0 });
    history.travel(true);
    finish({ warnings: [], reduced: [], plan: {} as InteriorPlan });
    expect(await pending).toBeUndefined();
    expect(history.now.design).toBe(doc);
    expect(history.redoable).toBe(true);
    history.travel(false);
    expect(history.now.design.levels[0].parts).toEqual([]);
  });
  it('keeps the existing interior in local coordinates including openings and their tangent', () => {
    const x = 120000,
      y = 110000,
      outline = [
        { x, y },
        { x: x + 7, y },
        { x: x + 7, y: y + 4 },
        { x, y: y + 4 },
      ];
    const plan: InteriorPlan = { recipe: 'house', attic: false, fallback: 0, faults: [], storeys: [{ rooms: [{ outline, kind: 'hall', area: 28, body: 0 }], doors: [], windows: [{ at: { x: x + 3, y }, along: { x: 1, y: 0 }, room: 0, width: 1 }], stairs: [], hearths: [] }] };
    const result = fromPlan({ id: 'town', role: 'dwelling.house', bodies: [{ outline, floors: 1 }], entrance: { x, y }, neighbours: [] }, plan, 'House');
    expect(result.levels[0].fixed!.windows[0]).toMatchObject({ at: { x: 3, y: 0 }, along: { x: 1, y: 0 } });
    expect(outline[0].x).toEqual(x);
    expect(readDesign(JSON.stringify(result))).toEqual(result);
  });
  it('keeps successive massing heights and roof types from the free plot', () => {
    const p = example(false).levels[0].parts[0];
    const levels = storeysOf({ pack: 'town', function: 'domestic', floors: 2, height: 9, parts: [{ label: 'main', shape: p, massing: { floors: 2, eave_m: 7, rise_m: 2, roof: 'hip', ridges: [], wall: 'stone', cover: 'tile' } }] });
    expect(levels.map(l => l.height)).toEqual([3.5, 3.5]);
    expect(levels.map(l => area(l.parts[0]))).toEqual([160, 160]);
    expect(levels[1].parts[0].roof).toBe('hip');
  });
});
