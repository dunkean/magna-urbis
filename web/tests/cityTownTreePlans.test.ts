import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { satelliteTownTreeBrush, TOWN_PLANS } from '../src/render/city/live/townTreePlan';
import { barePlan, forestSpan, PLAN_CELLS } from '../src/render/vegetation/species';
import { TreeYards } from '../src/render/world/paintedTrees3d';

const summer = { key: 'summer', leaf: 1, autumn: 0, spring: 0, snow: 0 };
const winter = { ...summer, key: 'winter', leaf: 0, snow: 0.6 };

it('ships the crowns from above and the bare ones in one small WebP', () => {
  const file = readFileSync(new URL('../src/render/world/forest/town-plans.webp', import.meta.url));
  expect(file.toString('ascii', 8, 16)).toBe('WEBPVP8X');
  expect(file.readUIntLE(24, 3) + 1).toBe(TOWN_PLANS.cell * TOWN_PLANS.columns);
  expect(file.readUIntLE(27, 3) + 1).toBe(TOWN_PLANS.cell * TOWN_PLANS.rows);
  expect(TOWN_PLANS.columns * TOWN_PLANS.rows).toBeGreaterThanOrEqual(PLAN_CELLS.length);
});

it('matches planted 3D yard species, phase and footprint in the Satellite plan through winter', () => {
  const seen = new Set<number>();
  for (const [biome, culture] of [
    ['temperate', 'european-organic'],
    ['desert', 'medina'],
    ['tundra', 'siberian-camp'],
  ]) {
    const trees = Array.from({ length: 64 }, (_, seed) => ({ x: 8 + seed, y: 8, r: 2, h: 2, trunk: 0.16, seed, lobes: [], culture, site: 'yard' as const }));
    const standing = new TreeYards([{ trees, dwellings: [], walkways: [], stairs: [], altitude: 0 }], biome).modelled(0, 0);
    expect(standing).toHaveLength(trees.length);
    standing.forEach(({ species, tint, deciduous }, i) => {
      const crown = satelliteTownTreeBrush(trees[i], biome, summer),
        snow = satelliteTownTreeBrush(trees[i], biome, winter),
        second = species === 0 && (tint * 6.2831853 * 3.77) % 1 >= 0.5;
      expect(crown.brush).toBe(second ? barePlan(0) : species);
      expect(crown.turn).toBeCloseTo(tint * 6.2831853, 5);
      expect(crown.half).toBeCloseTo(forestSpan(crown.turn, species));
      expect(snow).toMatchObject({ brush: second || (deciduous && species > 0) ? barePlan(species) || species : species, turn: crown.turn, half: crown.half, snow: 0.6 });
      seen.add(species);
    });
  }
  expect(seen.size).toBeGreaterThan(4);
});

it('stands a crown carried by a home at the height the home asks for', () => {
  const tree = { x: 8, y: 8, r: 5, h: 9, trunk: 0.8, seed: 3, lobes: [], culture: 'elven', site: 'dwelling' as const, dwelling: true };
  const base = (crownOnly: boolean) => new TreeYards([{ trees: [{ ...tree, crownOnly }], dwellings: [], walkways: [], stairs: [], altitude: 0 }], 'temperate').modelled(0, 0)[0].base;
  expect([base(true), base(false)]).toEqual([9, undefined]);
  const grove = (crownOnly: boolean) => ({ trees: [{ ...tree, crownOnly }], dwellings: [], walkways: [], stairs: [], altitude: 0 });
  expect(new TreeYards([grove(true), grove(false)], 'temperate').homes.in(0, 0)).toHaveLength(1);
});
