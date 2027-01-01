import { describe, expect, it } from 'vitest';
import { example } from '../../src/v2/atelier/document';
import { validateDesign } from '../../src/v2/atelier/geometry';
import { siteFamily, yardServices } from '../../src/v2/atelier/siteFamily';
import { habitat } from '../../src/v2/atelier/habitat';
import { allocateProgramme } from '../../src/v2/atelier/programmeEngine';
import type { PlanStorey } from '../../src/v2/atelier/types';

describe('Seeded workshop sites', () => {
  const base = example(true);
  it('only adds service buildings when there is space beyond all storeys', () => {
    const tight = example(true);
    yardServices(tight.levels, 16, 10, 'civic.academy', 'medina', 0.6, 4);
    expect(tight.levels[0].parts).toHaveLength(1);
    yardServices(tight.levels, 32, 28, 'civic.academy', 'medina', 0.6, 4);
    const annex = tight.levels[0].parts[1];
    expect(annex.annexUse).toBe('privy');
    expect(annex.roof).toBe('flat');
    expect(annex.outer.every(p => Math.abs(p.x) > 9.5 || Math.abs(p.y) > 6.5)).toBe(true);
    expect(tight.levels[1].parts).toHaveLength(1);
  });
  it('gives pitched roofs a real rise, including annexes, while retaining flat terraces', () => {
    for (const culture of ['medina', 'european-organic', 'chinese']) {
      const site = siteFamily({ ...base, culture, role: 'commerce.caravanserai' }, 25, 33, 0.55, 3)!;
      for (const p of site.levels.flatMap(l => l.parts)) {
        if (culture === 'medina') expect([p.roof, p.pitch]).toEqual(['flat', 0]);
        else expect(p.pitch).toBeGreaterThan(0);
      }
    }
  });
  it('respects the lot and repeats the same outlines independently of ephemeral ids', () => {
    for (const role of ['dwelling', 'dwelling.farm', 'commerce.inn', 'civic.academy', 'commerce.caravanserai']) {
      const types = new Set<string>();
      for (let seed = 1; seed < 25; seed++) {
        const input = { ...base, role, culture: 'medina' };
        const make = () => siteFamily(input, 24, 32, 0.75, seed);
        const site = make();
        if (!site) continue;
        validateDesign({ ...input, ...site });
        const shapes = (s: typeof site) => s.levels.map(l => l.parts.map(p => p.outer));
        expect(shapes(site)).toEqual(shapes(make()!));
        for (const p of shapes(site).flat(2)) expect(Math.abs(p.x) <= 12 && Math.abs(p.y) <= 16).toBe(true);
        types.add(site.levels.map(l => l.parts.map(p => p.annexUse ?? 'range').join(',')).join('|'));
      }
      expect(types.size, role).toBeGreaterThan(1);
    }
  });
  it('changes the actual volume with both culture and wealth', () => {
    const walls = (culture: string, wealth: number) => Array.from({ length: 10 }, (_, i) => siteFamily({ ...base, culture, role: 'dwelling' }, 20, 28, wealth, i)?.levels.map(l => l.parts.map(p => p.outer)));
    expect(walls('medina', 0.2)).not.toEqual(walls('medina', 0.9));
    expect(walls('medina', 0.9)).not.toEqual(walls('hanseatic', 0.9));
    expect(siteFamily({ ...base, role: 'worship.cathedral' }, 40, 60, 1, 1)).toBeUndefined();
  });
  it('lets a standalone stable receive horses at its main door without turning the entrance of an inn into stalls', () => {
    const edge = { width: 1.8, at: { x: 0, y: 0 }, along: { x: 1, y: 0 } };
    const make = (role: string) => {
      const s: PlanStorey = {
        stairs: [],
        windows: [],
        hearths: [],
        checkedAccess: true,
        doors: [
          { ...edge, front: true, rooms: [0, null] },
          { ...edge, front: false, rooms: [0, 1] },
        ],
        rooms: [60, 9].map(area => ({ area, body: 0, kind: 'hall', outline: [] })),
      };
      allocateProgramme(role, [s], 631, [], [], undefined, 'realistic', habitat('medina', 0.55), []);
      return s.rooms.map(r => r.kind);
    };
    expect(make('commerce.stable')).toEqual(['stable', 'tack']);
    expect(make('commerce.caravanserai')[0]).toBe('hall');
  });
  it('reserves circulation before beds, credits service buildings and leaves the plan bare', () => {
    const s: PlanStorey = { stairs: [], windows: [], hearths: [], doors: [], rooms: [30, 9, 12, 8, 7].map(area => ({ area, body: 0, kind: 'hall', outline: [] })) };
    const edge = { width: 1, at: { x: 0, y: 0 }, along: { x: 1, y: 0 } };
    s.doors.push({ ...edge, front: true, rooms: [0, null] });
    for (let i = 1; i < 5; i++) s.doors.push({ ...edge, front: false, rooms: [0, i] });
    allocateProgramme('commerce.caravanserai', [s], 1, [], [], undefined, 'realistic', habitat('medina', 0.8), ['privy', 'stable']);
    expect(s.rooms[0].kind).toBe('hall');
    expect(s.rooms.map(r => r.kind)).toEqual(expect.arrayContaining(['chamber', 'kitchen']));
    expect(s.rooms.some(r => r.kind === 'stable' || r.kind === 'privy')).toBe(false);
    expect(s.furniture).toBeUndefined();
  });
});
