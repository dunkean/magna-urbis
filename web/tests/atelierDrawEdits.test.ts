import { describe, expect, it } from 'vitest';
import { Journal, level, part, readDesign } from '../src/v2/atelier/document';
import { DrawConflict, keepBuildingEdits, keepRoomDraw, markDrawEdits, roomDrawInput } from '../src/v2/atelier/drawEdits';
import { rectangle, validateDesign } from '../src/v2/atelier/geometry';
import type { Design, PlanStorey } from '../src/v2/atelier/types';

const box = (x = 0) => rectangle({ x, y: 0 }, { x: x + 8, y: 8 });
const flight = {
  outline: rectangle({ x: 1, y: 1 }, { x: 3, y: 2 }).outer,
  foot: { x: 1, y: 1.5 },
  head: { x: 3, y: 1.5 },
};
const plan = (): PlanStorey => ({
  rooms: [{ kind: 'hall', area: 64, outline: box().outer, body: 0 }],
  doors: [],
  windows: [],
  stairs: [structuredClone(flight)],
  hearths: [],
});

function building(): Design {
  const lower = level([part(box())]);
  const upper = level([part(box())]);
  lower.layout = plan();
  upper.layout = plan();
  lower.layout.doors.push({ rooms: [0, null], width: 1, front: true, at: { x: 4, y: 0 }, along: { x: 1, y: 0 } });
  return validateDesign({ version: 1, name: 'Inn', role: 'commerce.inn', culture: 'european-organic', seed: 3, levels: [lower, upper] });
}

describe('Atelier draw candidates', () => {
  it('reloads authored settings and reapplies them on the exact counterpart of an edited plan', () => {
    const original = building();
    const edited = structuredClone(original);
    edited.name = 'Bridge Inn';
    edited.levels[0].height = 4;
    edited.levels[0].parts[0].roof = 'none';
    edited.levels[0].fixed = { ...edited.levels[0].layout!, furniture: [{ pinned: true, kind: 'chest', outline: flight.outline }] };
    markDrawEdits(original, edited);
    const saved = readDesign(JSON.stringify(edited));
    const candidate = building();
    const accepted = keepBuildingEdits(saved, candidate);
    expect(accepted.name).toBe(edited.name);
    expect(accepted.levels[0]).toEqual(saved.levels[0]);
    expect(accepted.levels[1]).toEqual(candidate.levels[1]);
    expect(candidate.levels[0].fixed).toBeUndefined();
  });

  it('rejects a missing edited footprint before the journal or serialized document changes', () => {
    const original = building();
    const edited = structuredClone(original);
    edited.levels[0].parts.push(part(box(14)));
    markDrawEdits(original, edited);
    const journal = new Journal({ design: edited, level: 0 });
    const serialized = JSON.stringify(journal.now.design);
    expect(() => keepBuildingEdits(journal.now.design, building())).toThrow(DrawConflict);
    expect(journal.undoable).toBe(false);
    expect(JSON.stringify(journal.now.design)).toBe(serialized);
  });

  it('redraws an unlocked floor on a modified building, retaining other plans, stairs and undo', () => {
    const original = building();
    const edited = structuredClone(original);
    edited.levels[0].height = 4;
    edited.levels[0].wallMaterial = 'stone';
    markDrawEdits(original, edited);
    const journal = new Journal({ design: edited, level: 1 });
    const planned = roomDrawInput(edited, 1);
    expect(planned.levels[0].fixed).toEqual(edited.levels[0].layout);
    planned.levels[1].layout!.rooms[0].kind = 'chamber';
    planned.seed = 8;
    const candidate = keepRoomDraw(edited, planned, 1);
    expect(candidate.seed).toBe(edited.seed);
    expect(candidate.levels[0]).toEqual(edited.levels[0]);
    expect(candidate.levels[1].seed).toBe(8);
    expect(candidate.levels[1].layout!.rooms[0].kind).toBe('chamber');
    expect(candidate.levels[1].layout!.stairs).toEqual(edited.levels[1].layout!.stairs);
    journal.commit({ design: candidate, level: 1 });
    expect(journal.travel(true)).toBe(true);
    expect(journal.now.design).toEqual(edited);
    expect(journal.travel(false)).toBe(true);
    expect(journal.now.design).toEqual(candidate);
  });

  it('refuses to break a shared stair serving a manually protected floor', () => {
    const edited = building();
    edited.levels[1].fixed = edited.levels[1].layout;
    delete edited.levels[1].layout;
    const planned = roomDrawInput(edited);
    planned.seed++;
    planned.levels[0].layout!.stairs = [];
    expect(() => keepRoomDraw(edited, planned)).toThrow(DrawConflict);
    expect(edited.levels[0].layout!.stairs).toEqual([flight]);
  });
});
