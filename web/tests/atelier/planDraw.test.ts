import { beforeEach, describe, expect, it, vi } from 'vitest';
import { level, part } from '../../src/v2/atelier/document';
import { rectangle, validateDesign } from '../../src/v2/atelier/geometry';
import { drawPlans, streetPlan } from '../../src/v2/atelier/planDraw';
import { contained, shape } from '../../src/v2/atelier/planFootprint';
import type { Design, PlanStorey } from '../../src/v2/atelier/types';
import { interiorPlan } from '../../src/v2/interiors/plans';

vi.mock('../../src/v2/interiors/plans', () => ({ interiorPlan: vi.fn() }));

const box = (x: number, y: number, right: number, bottom: number) => rectangle({ x, y }, { x: right, y: bottom });
const flight = (x: number) => ({ foot: { x, y: 3 }, head: { x, y: 7 }, outline: box(x - 0.5, 3.5, x + 0.5, 6.5).outer });
function hall(ground: boolean, width = 8): PlanStorey {
  return {
    rooms: [{ kind: 'hall', body: 0, outline: box(0, 0, width, 10).outer, area: 10 * width }],
    doors: ground ? [{ at: { x: 3, y: 0 }, along: { x: 1, y: 0 }, width: 1, rooms: [0, null], front: true }] : [],
    windows: [{ at: { x: 5, y: 10 }, along: { x: 1, y: 0 }, width: 1, room: 0 }],
    stairs: [flight(2)],
    hearths: [],
    checkedAccess: true,
  };
}
function house(): Design {
  const levels = [-1, 0, 1].map(floor => {
    const l = level([part(box(0, 0, 8, 10))], floor ? 3 : 3.6);
    l.windows = 'none';
    l.wallMaterial = 'brick';
    l.parts[0].coverMaterial = 'slate';
    l.layout = hall(!floor);
    return l;
  });
  return { version: 1, name: 'Aux trois arches', culture: 'european-organic', role: 'dwelling', seed: 2, entrance: { x: 3, y: -1 }, basements: 1, levels };
}
function fakePlanner() {
  return { street_plan_json: vi.fn((_card: string, _draw: string) => JSON.stringify({ storeys: [hall(true), hall(false)] })) };
}

describe('drawing the plans of a building', () => {
  beforeEach(() => {
    vi.mocked(interiorPlan).mockImplementation(async card => {
      const store = card.role === 'storage';
      const storeys = store ? [{ ...hall(false), stairs: [] }] : [hall(true), hall(false)];
      return { storeys, attic: false, fallback: 0, faults: [], recipe: store ? 'store' : 'house' };
    });
  });

  it('only shortcuts containment in a solid rectangle, including its boundary', () => {
    const shell = box(0, 0, 8, 10);
    const item = box(0, 3, 8, 6).outer;
    expect(contained(item, [shell])).toBe(true);
    expect(contained(item, [{ outer: [...shell.outer].reverse(), holes: [] }])).toBe(true);
    expect(contained(item, [{ ...shell, holes: [box(2, 4, 3, 5).outer] }])).toBe(false);
    expect(
      contained(item, [
        shape([
          { x: 4, y: 0 },
          { x: 8, y: 5 },
          { x: 4, y: 10 },
          { x: 0, y: 5 },
        ]),
      ]),
    ).toBe(false);
    expect(contained(box(0, 3, 8.1, 6).outer, [shell])).toBe(false);
  });

  it('replaces stale programme warnings on a fast draw and refuses a missing storey', async () => {
    const d = house();
    delete d.basements;
    d.levels.shift();
    d.levels.forEach(l => (l.windows = 'auto'));
    d.generationNote = 'Programme réduit, ancien tirage.';
    const wasm = fakePlanner();
    const next = await drawPlans(12, d, wasm);
    expect(next.generationNote).toBeUndefined();
    expect(d.generationNote).toContain('ancien tirage');
    expect(wasm.street_plan_json).toHaveBeenCalledOnce();
    wasm.street_plan_json.mockReturnValue(JSON.stringify({ storeys: [hall(true)] }));
    expect(streetPlan(d, wasm)).toBeUndefined();
  });

  it('checks actual edited thicknesses and rejects a blocked reroll before it replaces the previous plan', async () => {
    const d = house();
    d.levels[1].wallThickness = 0.9;
    d.levels[1].partitionThickness = 0.5;
    const snapshot = structuredClone(d);
    const wasm = { ...fakePlanner(), walk_plan_json: vi.fn((_floors: string, _ground: number, _widths?: Float64Array | null) => '[[2,0]]') };
    const roll = () => drawPlans(11, d, wasm);
    await expect(roll()).rejects.toThrow(/étroit|blocked/);
    const [json, ground, widths] = wasm.walk_plan_json.mock.calls[0];
    expect(ground).toBe(1);
    expect(JSON.parse(json)[ground].wall).toBe(0.9);
    expect(widths![ground]).toBe(0.5);
    expect(d).toEqual(snapshot);
    wasm.walk_plan_json.mockReturnValue('[]');
    expect((await roll()).seed).toBe(11);
  });

  it('keeps a locked floor and rejects a lost secondary stair', async () => {
    const d = house();
    const upper = d.levels[2];
    upper.fixed = hall(false);
    delete upper.layout;
    const wasm = fakePlanner();
    const reroll = () => drawPlans(7, d, wasm);
    const result = await reroll();
    expect(result.levels[2]).toEqual(validateDesign(d).levels[2]);
    d.levels[1].layout!.stairs.push(flight(6));
    upper.fixed.stairs.push(flight(6));
    const snapshot = structuredClone(d);
    await expect(reroll()).rejects.toThrow(/escalier|stair/i);
    expect(d).toEqual(snapshot);
  });
});
