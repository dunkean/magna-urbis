import { describe, expect, it } from 'vitest';
import { example, part, readDesign } from '../src/v2/atelier/document';
import { rectangle, validateDesign } from '../src/v2/atelier/geometry';
import { mergeRoofs, roofSurfaces, splitRoofs } from '../src/v2/atelier/roofLayer';
import { clearRoom, refurnish, roomUse, turnItem } from '../src/v2/atelier/roomEdit';
import { editPlan } from '../src/v2/atelier/edit';
import { atelierModel } from '../src/v2/atelier/scene';
import { lightenRoom } from '../src/v2/atelier/roomFurnish';
import { pickVolume, type RoofRange } from '../src/v2/atelier/pickVolume';
import type { InteriorPlan, PlanStorey } from '../src/v2/atelier/types';

const box = (x: number, y: number, w: number, h: number) => rectangle({ x, y }, { x: x + w, y: y + h });
const sample = () => {
  const d = example(true, true);
  const a = part(box(-8, -5, 8, 10)),
    b = part(box(0, -5, 8, 10));
  a.coverMaterial = 'slate';
  b.coverMaterial = 'tile';
  a.roof = b.roof = 'flat';
  const s: PlanStorey = { rooms: [a, b].map(({ outer }, body) => ({ kind: 'chamber', body, outline: outer, area: 80 })), furniture: [{ kind: 'table', outline: box(3, 0, 1.5, 1).outer, pinned: true }], doors: [], windows: [], hearths: [], stairs: [] };
  d.levels[0].parts = [a, b];
  d.levels[0].fixed = s;
  const plan: InteriorPlan = { recipe: 'house', attic: false, storeys: [s], fallback: 0, faults: [] };
  return { d, s, a, b, plan };
};
describe('workshop editing across saving and rendering', () => {
  it('uses the workbench, preserves the adjacent object through a redraw and persists the new purpose', () => {
    const { d, s } = sample();
    const neighbour = structuredClone(s.furniture![0]);
    Object.assign(s.rooms[0], roomUse('laboratory'));
    expect(refurnish(s, 0, 82)).toEqual([]);
    const bench = s.furniture!.find(f => f.kind === 'workbench')!;
    bench.pinned = true;
    const before = structuredClone(bench);
    refurnish(s, 0, 82);
    clearRoom(s, 0);
    expect(s.furniture).toEqual([neighbour, before]);
    const back = readDesign(JSON.stringify(d));
    expect(back.levels[0].fixed!.rooms[0]).toMatchObject({ purpose: 'laboratory', furnishingSeed: s.rooms[0].furnishingSeed });
    expect(back.levels[0].fixed!.furniture).toEqual([neighbour, before]);
    expect(() => validateDesign({ ...d, levels: [{ ...d.levels[0], fixed: { ...s, furniture: [{ ...bench, pinned: 'yes' }] } }] })).toThrow();
  });
  it('removes optional furniture before touching the only bed or a pinned item', () => {
    const { s } = sample();
    s.furniture!.push({ kind: 'bed', outline: box(-7, 1, 1, 2).outer }, { kind: 'chest', outline: box(-4, 1, 1, 1).outer });
    expect(lightenRoom(s, 0, 9)).toBe(true);
    expect(lightenRoom(s, 0, 9)).toBe(false);
    expect(s.furniture!.map(f => f.kind)).toEqual(['table', 'bed']);
  });

  it('rotates an object in place, rejecting an overlapping manual placement', () => {
    const { s, plan } = sample();
    const table = s.furniture![0];
    turnItem(s, 1, table, Math.PI / 2);
    expect(table.outline[0].x).toBeCloseTo(table.outline[1].x);
    const p = { x: 3.75, y: 0.5 };
    expect(() => editPlan(plan, 0, 'furniture', p, p, { room: 'chamber', angle: 0, furniture: 'bed', width: 1, french: false })).toThrow(/other objects/);
  });
  it('keeps adjacent finishes independent and picks the roof nearest the camera', () => {
    const { d, a, b, plan } = sample();
    expect(roofSurfaces(readDesign(JSON.stringify(d)), 0).map(p => p.coverMaterial)).toEqual(['slate', 'tile']);
    const ranges: RoofRange[] = [];
    const model = atelierModel(d, plan, -1, undefined, ranges);
    const matrix = new Float32Array([0.1, 0, 0, 0, 0, 0, 0, -0.01, 0, 0.1, 0, 0, 0, 0, 0, 1]);
    expect(pickVolume(d, model, ranges, matrix, -0.4, 0.05, true)?.id).toBe(a.id);
    expect(pickVolume(d, model, ranges, matrix, 0.4, 0.05, true)?.id).toBe(b.id);
    expect(pickVolume(d, model, ranges, matrix, 0.95, 0.95, false)).toBeUndefined();
    mergeRoofs(d.levels[0], [b.id, a.id], 'pair');
    expect(roofSurfaces(d, 0).map(p => p.coverMaterial)).toEqual(['tile']);
    splitRoofs(d.levels[0], [a.id]);
    a.coverMaterial = 'thatch';
    expect(b.coverMaterial).toBe('tile');
  });
});
