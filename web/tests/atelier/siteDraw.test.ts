import { expect, it } from 'vitest';
import { accessGraph } from '../../src/v2/atelier/accessGraph';
import { arcaneTower } from '../../src/v2/atelier/arcane';
import { example } from '../../src/v2/atelier/document';
import { nextExterior } from '../../src/v2/atelier/exteriorDraw';
import { validateDesign } from '../../src/v2/atelier/geometry';
import { siteDetails } from '../../src/v2/atelier/planProgramme';
import { sheetRoles, sheetSeeds } from '../../src/v2/atelier/sheetReview';
import { treeStoreys } from '../../src/v2/atelier/treeHabitat';
import type { PlanStorey } from '../../src/v2/atelier/types';

it('connects each projecting laboratory to the round shaft', () => {
  const role = 'arcane_alchemy_tower';
  const culture = 'european-organic';
  for (const seed of sheetSeeds) {
    const tower = arcaneTower(role, culture, 18, 19, 0.55, seed)!;
    const d = validateDesign({ ...example(true), role, culture, seed, ...tower });
    expect(d.levels[0].parts[0].outer).toHaveLength(24);
    expect(d.levels.slice(1).some(l => l.parts.length > 1)).toBe(true);
    const floors = treeStoreys(d, true)!;
    expect(
      accessGraph(floors)
        .flat()
        .every(n => n.reachable),
    ).toBe(true);
  }
});

it('equips a bare open site without overwriting existing fittings', () => {
  const outline = [
    { x: 0, y: 0 },
    { x: 8, y: 0 },
    { x: 8, y: 8 },
    { x: 0, y: 8 },
  ];
  const s: PlanStorey = { wall: 0, rooms: [{ kind: 'hall', area: 64, body: 0, outline }], doors: [], windows: [], stairs: [], hearths: [] };
  siteDetails(s, 'shipyard');
  expect(s.furniture?.length).toBeGreaterThan(0);
  const fittings = structuredClone(s.furniture);
  siteDetails(s, 'shipyard');
  expect(s.furniture).toEqual(fittings);
});

it('keeps removed rows out of search and allows restoration', () => {
  const hidden = new Set(['well']);
  const list = (scope: string) => sheetRoles(['well'], { well: 'Puits' }, new Set(), 'puit', scope, new Map(), hidden);
  expect(list('all')).toEqual([]);
  expect(list('removed')).toEqual(['well']);
  hidden.clear();
  expect(list('all')).toEqual(['well']);
});

it('retries only unsuitable automatic draws when changing role', async () => {
  const build = async (seed: number) => ({ ...example(true), seed });
  const result = await nextExterior(undefined, 9, build, async d => {
    if (d.seed === 9) throw Object.assign(new Error('Blocked wing'), { name: 'UnsuitableDraw' });
    return d;
  });
  expect(result?.seed).toBe(10);
  await expect(
    nextExterior(undefined, 9, build, async () => {
      throw Error('engine');
    }),
  ).rejects.toThrow('engine');
});
