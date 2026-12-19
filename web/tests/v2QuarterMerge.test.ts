import { describe, expect, it } from 'vitest';
import { mergeQuarters, planQuarterMerge, pruneQuarterMerges, quarterMergeOf, quartersAdjacent, renameQuarterMerge, syncQuarterMerge, unmergeQuarters, type QuarterCandidate } from '../src/v2/quarterMerge';
import type { V2Settings } from '../src/v2/contracts';

const square = (x0: number, x1: number, y0 = 0, y1 = 100) => ({
  outer: [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ],
});
const candidate = (id: string, x0: number, x1: number, values: QuarterCandidate['values'] = {}): QuarterCandidate => ({ id, shape: square(x0, x1), name: `Q${id}`, values });
const settings = (quarters: Record<string, object> = {}): V2Settings =>
  ({ options: { seed: 's' }, urban: { backend: 'rust', local: { town: { layout: { overrides: { quarters } }, parcels: { overrides: { blocks: { b1: { density: 2 } }, parcels: { p1: { role: 'shop' } } } } } }, buildings: { 'town/r1': { seed: 'x' } } } }) as unknown as V2Settings;
const quarters = (s: V2Settings) => s.urban!.local!.town.layout!.overrides!.quarters!;

describe('quarter merge', () => {
  it('treats quarters across a street as adjacent, not distant ones', () => {
    expect(quartersAdjacent(square(0, 100), square(108, 200))).toBe(true);
    expect(quartersAdjacent(square(0, 100), square(300, 400))).toBe(false);
  });

  it('refuses a single quarter, a split part and a detached quarter', () => {
    expect(planQuarterMerge(settings(), 'town', [candidate('1', 0, 100)]).refusal).toBeDefined();
    expect(planQuarterMerge(settings(), 'town', [candidate('1', 0, 100), candidate('1/1', 100, 200)]).refusal).toMatch(/split/);
    const far = planQuarterMerge(settings(), 'town', [candidate('1', 0, 100), candidate('2', 500, 600)]);
    expect(far.refusal).toMatch(/do not touch/);
    expect(far.detached).toEqual(['2']);
    // Picking order does not matter: 3 links 1 and 2.
    expect(planQuarterMerge(settings(), 'town', [candidate('1', 0, 100), candidate('2', 200, 300), candidate('3', 100, 200)]).refusal).toBeUndefined();
  });

  it('writes the chosen function to every member, keeps descendants, and unmerges back', () => {
    const s = settings({ '1': { role: 'residential', salt: 2 }, '2': { role: 'market', density: 3, shape: square(100, 190) } });
    const candidates = [candidate('1', 0, 100, { role: 'residential', tissue: 'grid' }), candidate('2', 100, 200, { role: 'market', tissue: 'organic' })];
    const plan = planQuarterMerge(s, 'town', candidates);
    expect(plan.conflicts).toEqual({ role: ['residential', 'market'], tissue: ['grid', 'organic'] });
    // An invalid choice writes nothing.
    expect(mergeQuarters(s, 'town', candidates, { name: 'X', descendants: 'keep', choices: { role: 'castle' } })).toBeUndefined();
    expect(quarters(s)['1'].role).toBe('residential');
    const record = mergeQuarters(s, 'town', candidates, { name: 'Market quarter', descendants: 'keep', choices: { role: 'market' } }, { blocks: ['b1'], parcels: ['p1'], requests: ['r1'] })!;
    expect(record.members).toEqual(['1', '2']);
    expect(quarters(s)['1']).toEqual({ role: 'market', tissue: 'grid', density: 3, salt: 2 });
    expect(quarters(s)['2']).toEqual({ role: 'market', tissue: 'grid', density: 3, shape: square(100, 190) });
    expect(s.urban!.local!.town.parcels!.overrides!.parcels!.p1).toEqual({ role: 'shop' });
    expect(quarterMergeOf(s, 'town', '2')?.name).toBe('Market quarter');
    // Persistence: the record survives a JSON round trip.
    expect(quarterMergeOf(JSON.parse(JSON.stringify(s)), 'town', '1')?.members).toEqual(['1', '2']);
    expect(unmergeQuarters(s, 'town', '2')).toEqual(['1', '2']);
    expect(quarters(s)['1']).toEqual({ role: 'residential', salt: 2 });
    expect(quarters(s)['2']).toEqual({ role: 'market', density: 3, shape: square(100, 190) });
    expect(quarterMergeOf(s, 'town', '1')).toBeUndefined();
  });

  it('resets the descendants when they inherit the merged quarter', () => {
    const s = settings();
    mergeQuarters(s, 'town', [candidate('1', 0, 100), candidate('2', 100, 200)], { name: '', descendants: 'inherit' }, { blocks: ['b1'], parcels: ['p1'], requests: ['r1'] });
    expect(s.urban!.local!.town.parcels!.overrides!.blocks!.b1).toBeUndefined();
    expect(s.urban!.local!.town.parcels!.overrides!.parcels!.p1).toBeUndefined();
    expect(s.urban!.buildings!['town/r1']).toBeUndefined();
    expect(quarterMergeOf(s, 'town', '1')?.name).toBe('Q1');
  });

  it('propagates an edit of one part, extends a group, renames and prunes', () => {
    const s = settings();
    mergeQuarters(s, 'town', [candidate('1', 0, 100), candidate('2', 100, 200)], { name: 'A', descendants: 'keep' });
    quarters(s)['2'] = { culture: 'elven', wealth: 0.8 };
    expect(syncQuarterMerge(s, 'town', '2')).toEqual(['1']);
    expect(quarters(s)['1']).toEqual({ culture: 'elven', wealth: 0.8 });
    mergeQuarters(s, 'town', [candidate('3', 200, 300), candidate('2', 100, 200)], { name: 'B', descendants: 'keep' });
    const record = quarterMergeOf(s, 'town', '1')!;
    expect(record.members.sort()).toEqual(['1', '2', '3']);
    expect(record.before['1']).toBeNull();
    expect(quarters(s)['3']).toEqual({ culture: 'elven', wealth: 0.8 });
    expect(renameQuarterMerge(s, 'town', '3', '  C  ')).toBe(true);
    expect(quarterMergeOf(s, 'town', '1')?.name).toBe('C');
    quarters(s)['3'] = { ...quarters(s)['3'], deleted: true };
    pruneQuarterMerges(s, 'town', () => true);
    expect(quarterMergeOf(s, 'town', '1')?.members.sort()).toEqual(['1', '2']);
    pruneQuarterMerges(s, 'town', id => id !== '2');
    expect(quarterMergeOf(s, 'town', '1')).toBeUndefined();
  });
});
