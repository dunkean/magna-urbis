import { describe, expect, it } from 'vitest';
import { bbox } from '../../src/gen/core/geom';
import { pointInRing } from '../../src/gen/geo/poly';
import { example, level, part } from '../../src/v2/atelier/document';
import { combine, polygon, validateDesign } from '../../src/v2/atelier/geometry';
import { townDesign } from '../../src/v2/atelier/massing';
import { sheetSeeds } from '../../src/v2/atelier/sheetReview';
import { siteFamily, yardServices } from '../../src/v2/atelier/siteFamily';

describe('Workshop site variations', () => {
  const cases = [
    ['commerce.caravanserai', 26, 34],
    ['commerce.inn', 26, 30],
    ['civic.academy', 46, 54],
    ['dwelling.farm', 32, 40],
    ['craft.workshop', 16, 23],
    ['dwelling', 12, 18],
  ] as const;
  for (const [role, width, depth] of cases) {
    it(role + ' varies its street plan and keeps connected, supported floors', () => {
      const outlines = new Set<string>();
      for (const culture of ['european-organic', 'medina', 'hanseatic']) {
        const types = new Set<string>();
        for (const seed of sheetSeeds) {
          const input = { ...example(true), role, culture, seed };
          const site = siteFamily(input, width, depth, 0.55, seed)!;
          const { levels } = validateDesign({ ...input, ...site });
          if (role === 'commerce.inn') expect(levels.length).toBe(2);
          const ground = levels[0].parts;
          const annexes = ground.filter(p => p.annexUse);
          if (role === 'commerce.caravanserai' || role === 'dwelling.farm') {
            expect(annexes.some(p => p.annexUse === 'stable')).toBe(true);
          }
          expect(combine(ground, [], 'union')).toHaveLength(1 + annexes.length);
          const facade = bbox(ground[0].outer);
          expect(site.entrance.y).toBe(facade.maxY);
          expect(site.entrance.x).toBeGreaterThan(facade.minX);
          expect(site.entrance.x).toBeLessThan(facade.maxX);
          const floors = levels.map(l => l.parts.filter(p => !p.annexUse));
          for (const [i, parts] of floors.entries()) {
            const land = combine(parts, [], 'union');
            expect(land).toHaveLength(1);
            if (i) expect(combine(parts, floors[i - 1], 'difference')).toHaveLength(0);
            else {
              // Count actual corners and voids, ignoring dimensions, roofs and UUIDs.
              const silhouette = [land[0].outer.length, land[0].holes.length].join('/');
              outlines.add(silhouette);
              types.add(silhouette + ':' + floors.map(storey => storey.length).join('/'));
            }
          }
        }
        if (role === 'commerce.inn' || role === 'commerce.caravanserai' || role === 'civic.academy') {
          expect(types.size, culture).toBeGreaterThan(1);
        }
      }
      expect(outlines.size).toBeGreaterThan(1);
    });
  }

  it('keeps detached services within the oblique walls of a ward', () => {
    const court = polygon([
      { x: -12, y: -21 },
      { x: 12, y: -21 },
      { x: 23, y: 21 },
      { x: -23, y: 21 },
    ]);
    // Split the ring so its bounding boxes leave enough space for services.
    const corners = [
      [-26, -24],
      [26, -24],
      [26, 24],
      [-26, 24],
    ].map(([x, y]) => ({ x, y }));
    const curtain = corners.map((a, i) => {
      const j = (i + 1) % 4;
      return part(polygon([a, corners[j], court.outer[j], court.outer[i]]));
    });
    const base = level(curtain);
    yardServices([base], 70, 70, 'defence.castle.european', 'medina', 0.6, 9);
    const annexes = base.parts.filter(p => p.annexUse);
    expect(annexes.length).toBeGreaterThan(0);
    for (const p of annexes) expect(p.outer.every(q => pointInRing(court.outer, q))).toBe(true);
  });

  it('draws different open sites on the same parcel without inheriting basement levels', async () => {
    const source = example(true);
    const d = { ...source, role: 'sacred_grove', basements: 1, levels: [level(), ...source.levels], setting: 'fantasy' as const };
    const first = await townDesign(d, 24, 22, 'site.round', 0.6, { varyOpenSite: true });
    const second = await townDesign({ ...d, seed: d.seed + 1 }, 24, 22, 'site.round', 0.6, { varyOpenSite: true });
    expect(first.lot).toEqual(second.lot);
    expect(first.setting).toBe('fantasy');
    expect(first.basements).toBeUndefined();
    expect(first.levels).toHaveLength(1);
    expect(first.levels[0].parts[0].outer).not.toEqual(second.levels[0].parts[0].outer);
  });
});
