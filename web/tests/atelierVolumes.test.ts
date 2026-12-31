import { describe, expect, it } from 'vitest';
import { example, level, part } from '../src/v2/atelier/document';
import { area, rectangle } from '../src/v2/atelier/geometry';
import { prepareLayouts } from '../src/v2/atelier/preserve';
import { drawSurface } from '../src/v2/atelier/surfaces';
import { raiseVolume, repeatFloors, volumeLift } from '../src/v2/atelier/volumes';
import type { Part, PlanStorey } from '../src/v2/atelier/types';

const rect = (x: number, y: number, w: number, h: number) => rectangle({ x, y }, { x: x + w, y: y + h });
const layout = (body: Part): PlanStorey => ({ rooms: [{ outline: body.outer, kind: 'hall', area: area(body), body: 0 }], doors: [], windows: [], stairs: [], hearths: [] });

describe('atelier volumes and levels', () => {
  it('cuts only the new footprint into independent bodies and rejects full coverage', () => {
    const existing = part(rect(4, 0, 2, 8));
    const result = drawSurface([existing], rect(2, 2, 6, 4), 'add')!;
    expect(result.parts[0]).toBe(existing);
    expect(result.parts.slice(1).map(area)).toEqual([8, 8]);
    expect(result.selected).toBe(result.parts[1].id);
    expect(drawSurface([existing], rect(4.5, 2, 1, 4), 'add')).toBeUndefined();
  });

  it('keeps the identity and roof of the largest remaining piece of a moved body', () => {
    const moving: Part = { ...part(rect(0, 0, 4, 4)), roof: 'hip', extra: 2 };
    const neighbour = part(rect(5, 0, 4, 4));
    const result = drawSurface([moving, neighbour], rect(3, 0, 4, 4), 'add', moving.id, moving)!;
    expect(result.selected).toBe(moving.id);
    expect(result.parts[0]).toMatchObject({ id: moving.id, roof: 'hip', extra: 2 });
    expect(area(result.parts[0])).toBe(8);
    expect(result.parts[1]).toBe(neighbour);
  });

  it('raises into the existing next floor and retains layouts and floor heights', () => {
    const source = part(rect(0, 0, 4, 4));
    const wing = part(rect(4, 0, 4, 4));
    const before = example(false, true);
    before.levels = [level([source], 3.6), { ...level([wing], 2.8), fixed: layout(wing) }, level([wing], 4)];
    const next = structuredClone(before);
    const raised = raiseVolume(next, 0, source.id);
    prepareLayouts(before, next);

    expect(next.levels.map(l => l.id)).toEqual(before.levels.map(l => l.id));
    expect(next.levels.map(l => l.height)).toEqual([3.6, 2.8, 4]);
    expect(next.levels[0].parts[0]).toEqual(source);
    expect(next.levels[1].parts).toEqual([wing, raised]);
    expect(next.levels[1].fixed).toEqual(before.levels[1].fixed);
    expect(next.levels[1].extend).toHaveLength(1);
    expect(() => raiseVolume(next, 0, source.id)).toThrow('overlaps');
  });

  it('repeats a chosen floor range above existing floors and copies editable layouts', () => {
    const source = part(rect(0, 0, 4, 4));
    const d = example(false, true);
    d.levels = [{ ...level([source], 3.5), fixed: layout(source) }, level([source], 2.8), level([source], 4)];
    const original = [...d.levels];
    expect(repeatFloors(d, 0, 1, 2)).toBe(3);
    expect(d.levels.slice(0, 3)).toEqual(original);
    expect(d.levels.slice(3).map(l => l.height)).toEqual([3.5, 2.8, 3.5, 2.8]);
    expect(d.levels[3].layout).toEqual(original[0].fixed);
    expect(d.levels[3].parts[0].id).not.toBe(source.id);
    expect(() => repeatFloors(d, 0, 1, 20)).toThrow('floor limit');
    expect(d.levels).toHaveLength(7);
  });

  it('targets only the selected exposed body when several share a floor', () => {
    const left = part(rect(0, 0, 4, 4));
    const right = part(rect(4, 0, 4, 4));
    const d = example(false, true);
    d.levels = [level([left, right]), level([part(left)])];
    expect(volumeLift(d, 0, left.id)).toBeUndefined();
    expect(volumeLift(d, 0)).toBeUndefined();
    expect(volumeLift(d, 0, right.id)?.part).toBe(right.id);
    expect(volumeLift(d, 1)).toMatchObject({ part: undefined });
  });
});

it('keeps the selected wing finishes, including when drawing a new body on an empty floor', async () => {
  const { upperFloor, inheritRoof } = await import('../src/v2/atelier/volumes');
  const d = example(false);
  const hall = part(rect(0, 0, 12, 10)),
    tower = part(rect(12, 0, 6, 6));
  const face = { roof: 'cone', pitch: 42, turn: 32, coverMaterial: 'slate' };
  const finishes = { height: 4, wallThickness: 0.5, partitionThickness: 0.23, windows: 'none', wallMaterial: 'stone', innerMaterial: 'wood', coverMaterial: 'tile' };
  Object.assign(tower, face);
  d.levels = [Object.assign(level([hall, tower]), finishes)];
  const raised = raiseVolume(d, 0, tower.id);
  expect(raised).toMatchObject(face);
  expect(d.levels[1]).toMatchObject(finishes);
  expect(d.levels[1].layout).toBeUndefined();
  const free = upperFloor(d.levels[0]);
  const overlap = part(rect(11, 0, 7, 6));
  inheritRoof(overlap, d.levels[0]);
  expect(free).toMatchObject(finishes);
  expect(overlap).toMatchObject(face);
});
