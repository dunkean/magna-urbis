import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import samples from '../../../rust/crates/interiors/src/pilot/cases.json';
import { level, part } from '../../src/v2/atelier/document';
import { rectangle, validateDesign } from '../../src/v2/atelier/geometry';
import { pilotDesign, streetPlan } from '../../src/v2/atelier/pilot';
import { pilotEnvelope } from '../../src/v2/atelier/pilotEnvelope';
import { contained, fits, footprint, shape, size } from '../../src/v2/atelier/planFootprint';
import { drawSurface } from '../../src/v2/atelier/surfaces';
import type { Design, PlanStorey } from '../../src/v2/atelier/types';

const box = (x: number, y: number, right: number, bottom: number) => rectangle({ x, y }, { x: right, y: bottom });
const flight = (x: number) => ({ foot: { x, y: 3 }, head: { x, y: 7 }, outline: box(x - 0.5, 3.5, x + 0.5, 6.5).outer });
function hall(ground: boolean, width = 8): PlanStorey {
  return {
    rooms: [{ kind: 'hall', body: 0, outline: box(0, 0, width, 10).outer, area: 10 * width }],
    doors: ground ? [{ at: { x: 3, y: 0 }, along: { x: 1, y: 0 }, width: 1, rooms: [0, null], front: true }] : [],
    windows: [{ at: { x: 5, y: 10 }, along: { x: 1, y: 0 }, width: 1, room: 0 }],
    stairs: [flight(2)],
    hearths: [],
    pilotAccess: true,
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
function fakePilot() {
  const draw = () => JSON.stringify({ storeys: [hall(true), hall(false)] });
  return {
    default: async () => {},
    pilot_plan_json: vi.fn((_card: string, _draw: string) => draw()),
    pilot_reroll_json: vi.fn((_card: string, _draw: string, _core: string, _fixed: string) => draw()),
    pilot_extension_json: vi.fn(() => JSON.stringify({ ...hall(false), windows: [] })),
  };
}

describe('rerolling a larger pilot envelope', () => {
  beforeEach(() => vi.stubEnv('VITE_ATELIER_PILOT', '1'));
  afterEach(() => vi.unstubAllEnvs());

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
    const wasm = fakePilot();
    const next = await pilotDesign('catalogue', 12, 'pilot', d, 12, async () => wasm);
    expect(next.generationNote).toBeUndefined();
    expect(d.generationNote).toContain('ancien tirage');
    expect(wasm.pilot_plan_json).toHaveBeenCalledOnce();
    wasm.pilot_plan_json.mockReturnValue(JSON.stringify({ storeys: [hall(true)] }));
    expect(streetPlan(d, wasm)).toBeUndefined();
  });

  it.each(['union', 'add'] as const)('solves only new space after %s and preserves user settings', async op => {
    const d = house();
    const ground = d.levels[1];
    ground.parts = drawSurface(ground.parts, box(7, 2, 11, 7), op)!.parts;
    const snapshot = structuredClone(d);
    const wasm = fakePilot();
    const next = await pilotDesign('houseCellar', 9, 'pilot', d, 9, async () => wasm);
    expect(d).toEqual(snapshot);
    const [json, seed] = wasm.pilot_plan_json.mock.calls[0];
    expect(seed).toBe('9');
    expect(JSON.parse(json)).toMatchObject({ bodies: [{ ...samples.storey.card.bodies[0], eave: 6.6 }], entrance: d.entrance });
    expect(next).toMatchObject({ seed: 9, name: d.name, basements: 1, entrance: d.entrance });
    for (const [i, l] of next.levels.entries()) {
      const { layout, ...settings } = l;
      const { layout: old, ...original } = snapshot.levels[i];
      expect(settings).toEqual(original);
      expect(fits(layout!, footprint(l).land)).toBe(true);
      expect(layout!.stairs).toEqual(old!.stairs);
      expect(layout!.windows).toEqual([]);
    }
    const joined = next.levels[1].layout!;
    expect(joined.rooms).toHaveLength(2);
    expect(joined.doors.some(d => d.rooms[1] !== null)).toBe(true);
    expect(joined.doors.some(d => d.front && d.at.x === 3)).toBe(true);
  });

  it('checks actual edited thicknesses and rejects a blocked reroll before it replaces the previous plan', async () => {
    const d = house();
    d.levels[1].wallThickness = 0.9;
    d.levels[1].partitionThickness = 0.5;
    const snapshot = structuredClone(d);
    const wasm = { ...fakePilot(), pilot_walk_json: vi.fn((_floors: string, _ground: number, _widths?: Float64Array) => '[[2,0]]') };
    const roll = () => pilotDesign('houseCellar', 11, 'pilot', d, 11, async () => wasm);
    await expect(roll()).rejects.toThrow(/étroit|blocked/);
    const [json, ground, widths] = wasm.pilot_walk_json.mock.calls[0];
    expect(ground).toBe(1);
    expect(JSON.parse(json)[ground].wall).toBe(0.9);
    expect(widths![ground]).toBe(0.5);
    expect(d).toEqual(snapshot);
    wasm.pilot_walk_json.mockReturnValue('[]');
    expect((await roll()).seed).toBe(11);
  });

  it('keeps a locked enlarged floor out of the Rust card and rejects a lost secondary stair', async () => {
    const d = house();
    const upper = d.levels[2];
    upper.parts = [part(box(0, 0, 10, 10))];
    upper.fixed = hall(false, 10);
    delete upper.layout;
    const wasm = fakePilot();
    const reroll = () => pilotDesign('storey', 7, 'pilot', d, 2, async () => wasm);
    const result = await reroll();
    expect(wasm.pilot_reroll_json.mock.calls[0].slice(1)).toEqual(['7', '2', '[null,null]']);
    expect(result.levels[2]).toEqual(validateDesign(d).levels[2]);
    d.levels[1].layout!.stairs.push(flight(6));
    upper.fixed.stairs.push(flight(6));
    const snapshot = structuredClone(d);
    await expect(reroll()).rejects.toThrow(/escalier|stair/i);
    expect(d).toEqual(snapshot);
  });

  it('finds the original khan wings across a cellar, a repeated floor and enlarged towers', () => {
    const card = samples.khan.card;
    const wings = (k: number) => level(card.bodies.filter(b => b.floors > k).map(b => part(shape(b.outline))));
    const levels = [wings(0), wings(0), wings(1), wings(1), wings(2)];
    levels[1].parts = drawSurface(levels[1].parts, box(-8, -3, -4, 3), 'union')!.parts;
    levels[4].parts = drawSurface(levels[4].parts, box(-3, -3, 3, 1), 'add')!.parts;
    const result = pilotEnvelope(card, levels.map(footprint), 1)!;
    expect(result.slots).toEqual([1, 2, 4]);
    expect(result.bases.map(b => b.bodies.length)).toEqual([5, 5, 5, 5, 2]);
    expect(result.additions.map(size)).toEqual([0, 12.5, 0, 0, 18]);
    levels[1].parts = drawSurface(levels[1].parts, box(1, -6, 2, -5), 'difference')!.parts;
    expect(pilotEnvelope(card, levels.map(footprint), 1)).toBeUndefined();
  });
});
