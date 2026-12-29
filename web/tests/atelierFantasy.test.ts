import { describe, expect, it } from 'vitest';
import { rectangle } from '../src/v2/atelier/geometry';
import { allocateProgramme, purposeKinds } from '../src/v2/atelier/programmeEngine';
import { furnishRoom, refinements } from '../src/v2/atelier/roomFurnish';
import { specialRooms } from '../src/v2/atelier/roomLabels';
import type { PlanStorey } from '../src/v2/interiors/contract';

function floor(n: number): PlanStorey {
  const rooms = Array.from({ length: n }, (_, i) => ({
    kind: 'cell' as const,
    outline: rectangle({ x: i * 6, y: 0 }, { x: i * 6 + 6, y: 6 }).outer,
    body: 0,
    area: 30,
  }));
  return { rooms, stairs: [], windows: [], doors: [], hearths: [] };
}
const uses = (s: PlanStorey) => s.rooms.map(r => r.purpose ?? r.kind);
function draw(role: string, n: number, setting?: 'realistic' | 'fantasy') {
  const s = floor(n);
  allocateProgramme(role, [s], 41, [], [], undefined, setting);
  return uses(s);
}

describe('Atelier specialities', () => {
  it('keeps boarding school priorities and scales magical teaching to usable rooms', () => {
    const role = 'civic.academy';
    const required = ['classroom', 'dormitory', 'kitchen', 'refectory', 'library'];
    const small = draw(role, 5, 'fantasy');
    expect(small).toEqual(expect.arrayContaining(required));
    expect(small).toEqual(draw(role, 5));
    const large = draw(role, 16, 'fantasy');
    expect(large).toEqual(expect.arrayContaining([...required, 'office', 'laboratory', 'infirmary', 'runes', 'grimoire']));
    expect(large).toEqual(draw(role, 16, 'fantasy'));
    expect(draw(role, 16, 'realistic')).toEqual(draw(role, 16));
    expect(draw(role, 16)).not.toContain('runes');
  });

  it('chooses a speciality for the role and retains the underlying trade', () => {
    expect(draw('craft.alchemist', 6, 'fantasy')).toEqual(expect.arrayContaining(['laboratory', 'store', 'reagents']));
    expect(draw('craft.smithy', 6, 'fantasy')).toEqual(expect.arrayContaining(['workshop', 'store', 'runes']));
    expect(draw('civic.hospital', 7)).toEqual(expect.arrayContaining(['infirmary', 'kitchen', 'dispensary']));
    expect(draw('defence.fort', 12, 'fantasy')).toEqual(expect.arrayContaining(['armoury', 'guardroom', 'council', 'wards', 'scrying']));
  });

  it('prefers a direct door to the saved laboratory without touching its contents or circulation', () => {
    const s = floor(7);
    Object.assign(s.rooms[0], { kind: 'workshop', purpose: 'laboratory' });
    s.rooms[1].kind = 'store';
    s.rooms[6].kind = 'passage';
    s.doors.push({ rooms: [0, 1], front: false, at: { x: 6, y: 3 }, along: { x: 0, y: 1 }, width: 1 });
    // The adjacent extension starts immediately to the left of the laboratory.
    s.rooms[2].outline = rectangle({ x: -6, y: 0 }, { x: 0, y: 6 }).outer;
    s.doors.push({ rooms: [0, 2], front: false, at: { x: 0, y: 3 }, along: { x: 0, y: 1 }, width: 1 });
    s.furniture = [{ kind: 'desk', pinned: true, outline: rectangle({ x: 1, y: 1 }, { x: 2, y: 2 }).outer }];
    const original = structuredClone(s);
    allocateProgramme('craft.alchemist', [s], 41, [2], [], undefined, 'fantasy');
    expect(s.rooms[2].purpose).toBe('reagents');
    expect(s.rooms.slice(0, 2)).toEqual(original.rooms.slice(0, 2));
    expect(s.rooms[6]).toEqual(original.rooms[6]);
    expect(s.furniture).toContainEqual(original.furniture![0]);
    expect(s.doors).toEqual(original.doors);
  });

  it('leaves dedicated recipes, outdoor sites and very small plans alone', () => {
    for (const role of ['open.garden', 'civic.theatre', 'civic.thermae']) {
      const s = floor(8);
      expect(allocateProgramme(role, [s], 41, [], [], undefined, 'fantasy')).toEqual([]);
      expect(s).toEqual(floor(8));
    }
    expect(draw('dwelling.house', 4, 'fantasy')).toEqual(draw('dwelling.house', 4));
  });

  it('can return to a realistic trade while keeping a manually furnished room', () => {
    const s = floor(8);
    s.furniture = [{ kind: 'bed', pinned: true, outline: rectangle({ x: 1, y: 1 }, { x: 2, y: 3 }).outer }];
    const before = structuredClone(s);
    allocateProgramme('craft.smithy', [s], 41, [], [], undefined, 'fantasy');
    expect(uses(s)).toContain('runes');
    allocateProgramme('craft.smithy', [s], 42, [], [], undefined, 'realistic');
    expect(uses(s)).not.toContain('runes');
    expect(s.rooms[0]).toEqual(before.rooms[0]);
    expect(s.furniture).toContainEqual(before.furniture![0]);
  });

  it('exposes bilingual functions and delegates refits to the same MU recipe without losing the purpose', () => {
    for (const id of Object.keys(refinements)) expect(specialRooms[id]).toHaveLength(2);
    const s = floor(1);
    Object.assign(s.rooms[0], { kind: purposeKinds.runes, purpose: 'runes' });
    const ordinary = structuredClone(s);
    ordinary.rooms[0].purpose = 'laboratory';
    for (const plan of [s, ordinary]) furnishRoom(plan, 0, 61);
    expect(s.rooms[0].purpose).toBe('runes');
    expect(s.furniture?.some(f => f.kind === 'workbench')).toBe(true);
    expect(s.furniture).toEqual(ordinary.furniture);
  });
});
