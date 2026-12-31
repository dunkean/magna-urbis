import { describe, expect, it } from 'vitest';
import { example } from '../../src/v2/atelier/document';
import { area, combine, validateDesign } from '../../src/v2/atelier/geometry';
import { accessGraph } from '../../src/v2/atelier/accessGraph';
import { fits, footprint } from '../../src/v2/atelier/planFootprint';
import { sameFlight } from '../../src/v2/atelier/planStairs';
import { serviceEstate, serviceFloors } from '../../src/v2/atelier/serviceEstates';
import { sheetSeeds } from '../../src/v2/atelier/sheetReview';

describe('Service estates', () => {
  it('only adapts the selected enclosed programmes and keeps undersized lots on the native path', () => {
    for (const role of ['dwelling.house', 'commerce.inn', 'elite.palace', 'craft.workshop', 'open.common', 'defence.tower']) {
      expect(serviceEstate(role, 'medina', 22, 38, 0.55, 34)).toBeUndefined();
    }
    expect(serviceEstate('tannery', 'medina', 8, 20, 0.55, 1)).toBeUndefined();
  });

  for (const [role, culture, w, d] of [
    ['fish_smokehouse', 'european-organic', 10, 16],
    ['civic.library', 'medina', 18, 23],
    ['civic.vault', 'elven', 13, 16],
    ['theatre', 'medina', 22, 28],
    ['waystation', 'medina', 25, 33],
  ] as const) {
    it(role + ' varies its actual wings and leaves a street threshold and supported floors', () => {
      const designs = new Set<string>();
      for (const seed of sheetSeeds) {
        const site = serviceEstate(role, culture, w, d, 0.55, seed)!;
        const { levels } = validateDesign({ ...example(true), ...site, role, culture, seed });
        designs.add(
          levels
            .map(l =>
              l.parts
                .map(p => p.outer.length)
                .sort()
                .join(','),
            )
            .join('|'),
        );
        const { x, y } = site.entrance;
        const ring = combine(levels[0].parts, [], 'union')[0].outer;
        expect(
          ring.some((a, i) => {
            const b = ring[(i + 1) % ring.length];
            return a.y === y && b.y === y && Math.min(a.x, b.x) + 0.85 <= x && Math.max(a.x, b.x) - 0.85 >= x;
          }),
        ).toBe(true);
        for (const [i, l] of levels.entries()) {
          const land = combine(l.parts, [], 'union');
          expect(land).toHaveLength(1);
          expect(area(land[0])).toBeCloseTo(
            l.parts.reduce((sum, p) => sum + area(p), 0),
            4,
          );
          expect(l.parts.every(p => p.outer.every(q => Math.abs(q.x) <= w / 2 && Math.abs(q.y) <= d / 2))).toBe(true);
          if (i) expect(combine(l.parts, levels[i - 1].parts, 'difference')).toHaveLength(0);
        }
      }
      expect(designs.size).toBeGreaterThanOrEqual(3);
    });
  }

  it('allows daylight into growing sheds and shades the mushroom rooms', () => {
    const glass = serviceEstate('cultivation', 'medina', 35, 45, 0.55, 631)!;
    const dark = serviceEstate('spore-farm', 'medina', 35, 45, 0.55, 631)!;
    expect(glass.levels[0].parts.every(p => p.coverMaterial === 'glass')).toBe(true);
    expect(dark.levels[0].parts.every(p => p.windows === 'none' && p.coverMaterial !== 'glass')).toBe(true);
  });
});

describe('Service circulation', () => {
  for (const [role, target] of [
    ['fish_smokehouse', 'workshop'],
    ['mechanical_sawmill', 'workshop'],
    ['rural.sawmill', 'workshop'],
    ['craft.sawmill', 'workshop'],
    ['wine_press_house', 'workshop'],
    ['woodcarver_workshop', 'workshop'],
    ['theatre', 'stage'],
    ['civic.theatre', 'stage'],
    ['manor', 'chamber'],
    ['military_barracks', 'dormitory'],
  ] as const) {
    it(role + ' keeps the principal room off the through-route in all seven layouts', () => {
      for (let seed = 1758; seed < 1765; seed++) {
        const site = serviceEstate(role, 'medina', 18, 24, 0.55, seed)!;
        const d = validateDesign({ ...example(true), ...site, role, culture: 'medina', seed });
        const floors = serviceFloors(d)!;
        expect(floors).toHaveLength(d.levels.length);
        const nodes = accessGraph(floors).flat();
        expect(nodes.every(n => n.reachable)).toBe(true);
        expect(nodes.some(n => n.room.kind === target)).toBe(true);
        expect(nodes.filter(n => n.edges.size > 1 || n.stairs).every(n => ['porch', 'hall', 'landing', 'gallery'].includes(n.room.kind))).toBe(true);
        expect(floors[0].doors.find(door => door.front)?.at).toEqual(site.entrance);
        for (const [i, floor] of floors.entries()) {
          expect(fits(floor, footprint(d.levels[i]).land)).toBe(true);
          if (i) expect(floor.stairs.some(a => floors[i - 1].stairs.some(b => sameFlight(a, b)))).toBe(true);
        }
      }
    });
  }

  it('leaves edited and unrelated designs to the general solver', () => {
    const d = { ...example(true), role: 'manor', ...serviceEstate('manor', 'medina', 21, 28, 0.55, 3251)! };
    expect(serviceFloors({ ...d, role: 'library' })).toBeUndefined();
    const floors = serviceFloors(d)!;
    d.levels[0].fixed = floors[0];
    expect(serviceFloors(d)).toBeUndefined();
  });
});
