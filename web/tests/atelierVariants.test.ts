import { describe, expect, it, vi } from 'vitest';
import { CASTLE, castlePlan } from '../src/v2/standaloneCastle';
import { example, readDesign } from '../src/v2/atelier/document';
import { rectangle, valid } from '../src/v2/atelier/geometry';
import { footprint } from '../src/v2/atelier/planFootprint';
import { storeysOf, townDesign } from '../src/v2/atelier/massing';
import { recommendedLot, townForm, variantsFor } from '../src/v2/atelier/variants';
import { urbanFreePlot } from '../../rust/bridge/urbanFreePlot';

vi.mock('../../rust/bridge/urbanFreePlot', () => ({ urbanFreePlot: vi.fn() }));

const base = example(true);
const forms = (role: string) => variantsFor(role, base.culture).map(v => v.id);

describe('workshop generation', () => {
  it('uses the interior families and the MU culture catalogue for choices', () => {
    expect(forms('fort')[0]).toBe('auto');
    expect(forms('fort')).toContain(CASTLE);
    expect(forms('church')).toEqual(expect.arrayContaining(['worship.parish', 'worship.chapel', 'worship.cathedral']));
    expect(forms('rural.watchtower')).toContain('tower.round');
    expect(townForm('rural.watchtower', 'chinese')).toBe('defence.tower');
    expect(townForm('potter_workshop', 'medina')).toBe('craft.potter');
    expect(recommendedLot('fort', base.culture, CASTLE)).toEqual([52, 64]);
  });

  it('imports the actual standalone castle and leaves the gate clear', async () => {
    const d = await townDesign({ ...base, role: 'defence.fort' }, 52, 64, CASTLE);
    const original = castlePlan([52, 64], 'atelier-1/' + CASTLE + '/' + CASTLE);
    expect(d.entrance).toEqual(original.entrance);
    expect(d.role).toBe(CASTLE);
    expect(d.levels).toHaveLength(6);
    const [ground] = d.levels;
    expect(ground.parts.filter(p => p.program === 'tower')).toHaveLength(6);
    expect(ground.parts.filter(p => p.program === 'rampart')).toHaveLength(5);
    expect(footprint(ground).bodies.length).toBe(ground.parts.length);
    expect(ground.parts.every(valid)).toBe(true);
    expect(d.levels.at(-1)?.parts.map(p => p.program)).toEqual(['keep']);
    expect(readDesign(JSON.stringify(d)).levels[0].parts).toEqual(ground.parts);
  });

  it('passes the chosen church to MU and keeps a tall nave open under its roof', async () => {
    const piece = (label: string, a: number, b: number, floors: number, eave_m: number) => ({ label, shape: rectangle({ x: a, y: -5 }, { x: b, y: 5 }), massing: { floors, eave_m, roof: 'gable' as const, rise_m: 3, wall: 'stone', cover: 'slate', ridges: [] } });
    vi.mocked(urbanFreePlot).mockResolvedValueOnce({ function: 'collective', pack: 'EUR-MED', floors: 5, height: 23, parts: [piece('tower', -10, -5, 5, 20), piece('nave', -5, 5, 3, 12), piece('apse', 5, 8, 2, 8)] });
    const d = await townDesign({ ...base, role: 'worship.parish' }, 12, 16, 'worship.cathedral', 0.72);
    expect(urbanFreePlot).toHaveBeenCalledWith(expect.objectContaining({ role: 'worship.cathedral', culture: base.culture, wealth: 0.72 }));
    expect(d.role).toBe('worship.cathedral');
    expect(d.seed).toBe(1);
    expect(d.lot?.depth).toBeGreaterThan(16);
    const [ground, upstairs] = d.levels;
    expect(ground.parts.find(p => p.program === 'nave')?.extra).toBe(8);
    expect(ground.parts.some(p => p.program === 'choir')).toBe(true);
    expect(upstairs.parts.map(p => p.program)).toEqual(['tower']);
    expect(ground.coverMaterial).toBe('slate');
  });

  it('keeps setbacks on a stacked MU tower without counting roof ornaments as floors', () => {
    const shape = rectangle({ x: -5, y: -5 }, { x: 5, y: 5 });
    const first = { floors: 2, base_m: 0, eave_m: 6, rise_m: 0, roof: 'flat' as const, ridges: [], ring: shape.outer.map(p => [p.x, p.y] as [number, number]) };
    const last = { ...first, floors: 1, base_m: 6, eave_m: 9, rise_m: 3, roof: 'pyramid' as const, ring: first.ring.map(([x, y]) => [x * 0.6, y * 0.6] as [number, number]) };
    const levels = storeysOf({ pack: 'town', function: 'collective', height: 12, floors: 2, parts: [{ label: 'watch-tower', shape, massing: { ...last, wall: 'stone', cover: 'tile', volumes: [first, last, { ...last, minor: true }] } }] });
    expect(levels.map(l => l.parts[0].roof)).toEqual(['flat', 'flat', 'pyramid']);
    expect(Math.max(...levels[2].parts[0].outer.map(p => p.x))).toBe(3);
  });

  it('keeps unbuilt sites unroofed and the isolated role intact', async () => {
    const d = await townDesign({ ...base, role: 'sacred_grove' }, 20, 22, 'site.round');
    expect(d.role).toBe('sacred_grove');
    expect(d.levels).toHaveLength(1);
    expect(d.levels[0].parts[0].roof).toBe('none');
    expect(d.levels[0].parts[0].outer.length).toBeGreaterThan(4);
  });
});
