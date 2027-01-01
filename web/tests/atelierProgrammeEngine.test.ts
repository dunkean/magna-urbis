import { describe, expect, it, vi } from 'vitest';
import { rectangle } from '../src/v2/atelier/geometry';
import { allocateProgramme } from '../src/v2/atelier/programmeEngine';
import { propose } from '../src/v2/atelier/propose';
import type { Design, Part } from '../src/v2/atelier/types';
import type { PlanStorey } from '../src/v2/interiors/contract';

vi.mock('../src/v2/interiors/plans', () => ({ interiorPlan: vi.fn().mockResolvedValue({ storeys: [], attic: false, fallback: 2, faults: [], recipe: 'church' }) }));

const box = (x: number) => rectangle({ x, y: 0 }, { x: x + 7, y: 6 });
const floor = (count: number): PlanStorey => ({ rooms: Array.from({ length: count }, (_, i) => ({ kind: 'cell', outline: box(7 * i).outer, body: i, area: 36 })), stairs: [], windows: [], doors: [], hearths: [] });
const uses = (storeys: PlanStorey[]) => storeys.flatMap(s => s.rooms.map(r => r.purpose ?? r.kind));

describe('Atelier building-wide programme', () => {
  it('reserves the school, board and lodging across floors before drawing additional rooms', () => {
    const draw = (seed: number) => {
      const storeys = [floor(5), floor(7)];
      storeys[0].doors.push({ front: true, rooms: [0, null], width: 1, along: { x: 1, y: 0 }, at: { x: 3, y: 0 } });
      allocateProgramme('civic.academy', storeys, seed, [0, 0], [0, 0]);
      const programme = uses(storeys);
      expect(storeys[0].rooms[0].purpose).toBe('classroom');
      expect(uses([storeys[0]])).toContain('kitchen');
      expect(uses([storeys[1]])).toContain('dormitory');
      for (const use of ['kitchen', 'refectory', 'library']) expect(programme.filter(x => x === use)).toHaveLength(1);
      expect(storeys[1].furniture?.some(x => x.kind === 'bed')).toBe(true);
      return programme;
    };
    expect(draw(5)).toEqual(draw(5));
    expect(draw(5)).not.toEqual(draw(28));
  });

  it('limits specialist rooms in large repeated wings and reserves a great hall', () => {
    for (const role of ['civic.academy', 'defence.fort', 'elite.palace']) {
      const floors = [floor(16), floor(16)];
      for (const s of floors) for (const r of s.rooms) r.kind = role === 'defence.fort' ? 'store' : 'hall';
      const great = floors[0].rooms[15];
      great.outline = rectangle({ x: 105, y: 0 }, { x: 120, y: 20 }).outer;
      great.area = 270;
      allocateProgramme(role, floors, 1, [], []);
      const roles = uses(floors);
      for (const key of ['infirmary', 'armoury', 'library', 'kitchen']) expect(roles.filter(r => r === key).length).toBeLessThanOrEqual(1);
      if (role === 'civic.academy') expect(great.purpose).toBe('refectory');
    }
  });

  it('counts protected rooms on the same level as an addition without touching them', () => {
    const s = floor(6);
    s.rooms[0].kind = 'kitchen';
    s.rooms[1].kind = 'parlour';
    s.rooms[1].purpose = 'library';
    s.furniture = [{ kind: 'shelf', outline: rectangle({ x: 8, y: 1 }, { x: 9, y: 2 }).outer }];
    const before = structuredClone(s);
    allocateProgramme('civic.university', [s], 99, [2], [4]);
    expect(s.rooms.slice(0, 2)).toEqual(before.rooms.slice(0, 2));
    expect(s.furniture).toContainEqual(before.furniture![0]);
    const added = uses([s]).slice(2);
    expect(added).toEqual(expect.arrayContaining(['refectory', 'classroom', 'dormitory']));
    expect(added).not.toContain('kitchen');
    expect(added).not.toContain('library');
  });

  it('keeps the sanctuary unique when a residential wing adjoins the nave', async () => {
    const part = (x: number, program?: Part['program']): Part => ({ ...box(x), program, id: String(x), roof: 'auto', turn: 0, pitch: 30 });
    const d: Design = { version: 1, name: 'Paroisse', role: 'worship.parish', culture: 'european-organic', seed: 3, levels: [{ id: 'ground', height: 4, windows: 'auto', seed: 0, parts: [part(0, 'nave'), part(7, 'choir'), part(14), part(21)] }] };
    const { plan } = await propose(d);
    const programme = uses(plan.storeys);
    expect(programme.filter(x => x === 'sanctuary')).toHaveLength(1);
    expect(programme).toEqual(expect.arrayContaining(['nave', 'kitchen', 'chamber']));
    expect(plan.storeys[0].rooms.slice(2).every(r => r.zone === undefined)).toBe(true);
  });

  it('explains which priorities cannot fit and keeps corridors clear', () => {
    const s = floor(3);
    s.rooms[1].kind = 'passage';
    s.rooms[2].area = 1;
    const warnings = allocateProgramme('civic.academy', [s], 3, [], []);
    expect(uses([s])).toEqual(['classroom', 'passage', 'cell']);
    expect(warnings.join(' ')).toMatch(/dormitory.*kitchen.*refectory.*library/);
  });

  it('retains a complete classroom grid while furnishing the empty dormitory', () => {
    const s = floor(2);
    s.rooms[0].kind = 'hall';
    s.rooms[1].kind = 'dormitory';
    s.furniture = Array.from({ length: 32 }, (_, i) => {
      const x = 1 + (i % 8) * 0.6,
        y = 1 + Math.floor(i / 8) * 0.7;
      return { kind: 'desk', outline: rectangle({ x, y }, { x: x + 0.4, y: y + 0.4 }).outer };
    });
    const desks = structuredClone(s.furniture);
    allocateProgramme('civic.school', [s], 21, [], [], 'campus.dormitories');
    expect(uses([s])).toEqual(['classroom', 'dormitory']);
    expect(s.furniture.filter(f => f.kind === 'desk')).toEqual(desks);
    expect(s.furniture.map(f => f.kind)).toEqual(expect.arrayContaining(['desk', 'bed']));
  });
});
