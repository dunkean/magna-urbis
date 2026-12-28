import { describe, expect, it, vi } from 'vitest';
import { urbanFreePlot } from '../../rust/bridge/urbanFreePlot';
import { distToRing } from '../src/gen/geo/poly';
import { example } from '../src/v2/atelier/document';
import { rectangle, validateDesign } from '../src/v2/atelier/geometry';
import { townDesign } from '../src/v2/atelier/massing';
import { footprint, size } from '../src/v2/atelier/planFootprint';
import { recommendedLot, variantsFor } from '../src/v2/atelier/variants';

vi.mock('../../rust/bridge/urbanFreePlot', () => ({ urbanFreePlot: vi.fn() }));

const base = example(true);
const choices = [
  ['civic.academy', 'campus.dormitories'],
  ['worship.parish', 'church.rectory'],
  ['elite.palace', 'palace.courts'],
  ['defence.fort', 'fort.bailey'],
  ['funerary.mausoleum', 'tomb.galleries'],
] as const;

describe('large Atelier plots', () => {
  // 1,000 draws on a fixed parcel. Check the actual union read by the room
  // planner, including courtyard holes, not just bounding boxes of parts.
  for (const [role, variant] of choices) {
    it(
      'keeps 200 ' + variant + ' designs connected, supported and inside their lot',
      async () => {
        const option = variantsFor(role, base.culture).find(v => v.id === variant);
        expect(option?.fr).toBeTruthy();
        expect(option?.en).toBeTruthy();
        const [w, d] = recommendedLot(role, base.culture, variant);
        expect(w).toBeGreaterThanOrEqual(32);
        expect(d).toBeGreaterThanOrEqual(36);
        const connections = new Set<string>();
        for (let seed = 0; seed < 200; seed++) {
          const design = validateDesign(await townDesign({ ...base, role, seed }, 52, 64, variant));
          const [ground] = design.levels;
          expect(design.role).toBe(role);
          expect(design.lot).toMatchObject({ width: 52, depth: 64 });
          expect(design.levels.every(l => l.parts.every(p => p.roof === 'auto' || p.roof === 'flat' || p.pitch > 0))).toBe(true);
          const { land, bodies } = footprint(ground);
          expect(land).toHaveLength(1);
          expect(size(land)).toBeCloseTo(size(ground.parts), 6);
          expect(bodies).toHaveLength(ground.parts.length);
          expect(distToRing(land[0].outer, design.entrance!)).toBeLessThan(0.002);
          expect(bodies.every(ring => ring.every(p => Math.abs(p.x) <= 26 && Math.abs(p.y) <= 32))).toBe(true);
          // Every upper part in these variants is the identical plan of a
          // lower part. Non-overlap and containment therefore hold by induction.
          for (let i = 1; i < design.levels.length; i++) {
            const lower = new Set(design.levels[i - 1].parts.map(p => JSON.stringify(p.outer)));
            expect(design.levels[i].parts.every(p => lower.delete(JSON.stringify(p.outer)))).toBe(true);
          }
          connections.add([bodies.length, land[0].holes.length, ground.parts.filter(p => p.program === 'tower').length].join('/'));
        }
        expect(connections.size).toBeGreaterThanOrEqual(3);
      },
      30000,
    );
  }

  it('distinguishes residential wings from the nave, choir and belfry and preserves seeded layouts', async () => {
    const church = { ...base, role: 'worship.parish' };
    const draw = async () => (await townDesign(church, 32, 36, 'church.rectory')).levels.map(l => l.parts.map(({ outer, program, roof }) => ({ outer, program, roof })));
    const parts = await draw();
    expect(parts[0].map(p => p.program)).toEqual(expect.arrayContaining(['nave', 'choir', 'tower', undefined]));
    expect(parts).toEqual(await draw());
    expect(variantsFor('civic.school', base.culture).map(v => v.id)).toContain('campus.dormitories');
  });

  it('keeps compact plots on the MU path and mixes MU with compounds on large automatic lots', async () => {
    const school = { ...base, role: 'civic.school' };
    vi.mocked(urbanFreePlot).mockResolvedValue({
      function: 'collective',
      pack: 'EUR-MED',
      floors: 1,
      height: 6,
      parts: [{ label: 'school', shape: rectangle({ x: -5, y: -5 }, { x: 5, y: 5 }), massing: { floors: 1, eave_m: 4, roof: 'gable', rise_m: 2, ridges: [], wall: 'stone', cover: 'slate' } }],
    });
    const compact = await townDesign(school, 18, 19, 'campus.dormitories');
    expect(compact.lot).toMatchObject({ width: 18, depth: 19 });
    expect(compact.levels[0].parts).toHaveLength(1);
    expect(compact.generationNote).toContain('Parcelle trop petite');
    const draws = new Set<boolean>();
    for (let seed = 1; seed <= 32; seed++) draws.add((await townDesign({ ...school, seed }, 52, 64)).levels[0].parts.length > 1);
    expect(draws.size).toBe(2);
  });
});
