import { describe, it, expect } from 'vitest';
import { example, Journal, fromPlan, readDesign } from '../src/v2/atelier/document';
import { storeysOf } from '../src/v2/atelier/massing';
import type { InteriorPlan, Proposal } from '../src/v2/atelier/types';
import { area } from '../src/v2/atelier/geometry';

describe('atelier documents', () => {
  it('lets the last import supersede earlier candidates without cancelling the visible plan', async () => {
    const journal = new Journal({ design: example(true), level: 0 });
    const result = { warnings: [], plan: {} as InteriorPlan };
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
    finish({ warnings: [], plan: {} as InteriorPlan });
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
