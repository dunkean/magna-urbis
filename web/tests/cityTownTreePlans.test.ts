import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { satelliteTownTreeBrush, TOWN_PLANS } from '../src/render/city/live/townTreePlan';
import { TreeYards } from '../src/render/world/paintedTrees3d';

const summer = { key: 'summer', leaf: 1, autumn: 0, spring: 0, snow: 0 };
const winter = { ...summer, key: 'winter', leaf: 0, snow: 0.6 };

it('ships the overhead projections and the three bare crowns in one small WebP', () => {
  const file = readFileSync(new URL('../src/render/world/forest/town-plans.webp', import.meta.url));
  expect(file.toString('ascii', 8, 16)).toBe('WEBPVP8X');
  expect(file.readUIntLE(24, 3) + 1).toBe(TOWN_PLANS.cell * TOWN_PLANS.columns);
  expect(file.readUIntLE(27, 3) + 1).toBe(TOWN_PLANS.cell * TOWN_PLANS.rows);
  expect(TOWN_PLANS.columns * TOWN_PLANS.rows).toBe(12);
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
    standing.forEach(({ kind, tint, deciduous }, i) => {
      const crown = satelliteTownTreeBrush(trees[i], biome, summer);
      const snow = satelliteTownTreeBrush(trees[i], biome, winter);
      const variant = (tint * 6.2831853 * 3.77) % 1;
      const row = kind === 'palm' ? 7 + Number(variant >= 0.52) : kind === 'conifer' ? 4 + Number(variant >= 0.5) : Math.floor(variant * 3);
      expect(crown.brush).toBe(row);
      expect(crown.turn).toBeCloseTo(tint * 6.2831853, 5);
      expect(crown.heightPerRadius).toBe({ conifer: 4.2, palm: 3.4, broadleaf: 2.7, shrub: 1.2 }[kind]);
      expect(crown.half).toBeCloseTo(kind === 'conifer' ? 1.281 : row === 7 ? 1.258 : row === 8 ? 1.39 : 1.12);
      expect(snow).toMatchObject({ brush: deciduous ? row + 9 : row, turn: crown.turn, half: crown.half, snow: 0.6 });
      seen.add(crown.brush);
      seen.add(snow.brush);
    });
  }
  expect([...seen].sort((a, b) => a - b)).toEqual([0, 1, 2, 4, 5, 7, 8, 9, 10, 11]);
});
