import { describe, expect, it } from 'vitest';
import { accessGraph } from '../src/v2/atelier/accessGraph';
import { validateDesign } from '../src/v2/atelier/geometry';
import { footprint, fits, size } from '../src/v2/atelier/planFootprint';
import { sameFlight } from '../src/v2/atelier/planStairs';
import { atelierModel } from '../src/v2/atelier/scene';
import { treeHabitat, treeStoreys } from '../src/v2/atelier/treeHabitat';
import type { Design, InteriorPlan } from '../src/v2/atelier/types';

function home(role: string, seed: number, width = 12, depth = 18) {
  const built = treeHabitat(role, 'elven', width, depth, 0.55, seed)!;
  return validateDesign({ version: 1, name: 'Living hall', role, culture: 'elven', seed, ...built });
}

describe('Inhabited elven crowns', () => {
  it('joins real chambers to the trunk with one return flight per floor', () => {
    const d = home('dwelling', 7919);
    const floors = treeStoreys(d)!;
    const ground = footprint(d.levels[0]);
    expect(ground.bodies[0].length).toBeGreaterThanOrEqual(8);
    expect(floors[0].doors.find(p => p.front)?.at).toEqual(d.entrance);
    expect(floors.some((s, i) => i > 0 && size(footprint(d.levels[i]).land) > size(ground.land))).toBe(true);
    for (const [i, s] of floors.entries()) {
      const map = footprint(d.levels[i]);
      expect(map.land).toHaveLength(1);
      expect(fits(s, map.land)).toBe(true);
      expect(s.rooms).toHaveLength(d.levels[i].parts.length);
      if (i) {
        expect(s.stairs.filter(f => floors[i - 1].stairs.some(t => sameFlight(f, t)))).toHaveLength(1);
        for (let j = 1; j < s.rooms.length; j++) {
          expect(s.doors.some(g => g.rooms[0] === 0 && g.rooms[1] === j && g.width >= 1)).toBe(true);
        }
      }
    }
    expect(
      accessGraph(floors)
        .flat()
        .every(n => n.reachable),
    ).toBe(true);
  });

  it('varies the stack with the seed and keeps every projection within the plot', () => {
    const a = home('dwelling', 631),
      b = home('dwelling', 7919);
    expect(a.levels.length).not.toEqual(b.levels.length);
    for (const d of [a, b])
      for (const level of d.levels) {
        expect(level.parts.every(p => p.outer.every(v => Math.abs(v.x) <= 6 && Math.abs(v.y) <= 9))).toBe(true);
      }
    expect(treeHabitat('open.common', 'elven', 14, 14, 0.55, 631)).toBeUndefined();
    expect(treeHabitat('dwelling', 'dwarven', 14, 14, 0.55, 631)).toBeUndefined();
  });

  it('admits horses at street level and keeps the stair hall separate from baths', () => {
    const stable = treeStoreys(home('commerce.stable', 631, 18, 24))![0];
    const bay = stable.rooms.findIndex(r => r.kind === 'stable');
    expect(bay).toBeGreaterThan(0);
    expect(stable.doors.some(g => g.rooms[0] === bay && g.rooms[1] === null)).toBe(true);
    const baths = treeStoreys(home('civic.bathhouse', 631, 18, 24))!;
    expect(baths.some(s => s.rooms.some(r => r.purpose === 'bath'))).toBe(true);
    expect(baths.every(s => ['hall', 'landing'].includes(s.rooms[0].kind))).toBe(true);
  });

  it('frames the exterior below the canopy and leaves the plan exposed on a cut', () => {
    const d: Design = home('dwelling', 631);
    const plan: InteriorPlan = { recipe: 'house', storeys: treeStoreys(d)!, attic: false, fallback: 0, faults: [] };
    const whole = atelierModel(d, plan, -1),
      open = atelierModel(d, plan, 0);
    expect(whole.pitch).toBeLessThan(0.7);
    // A cut looks down onto the rooms, clear of the low exterior viewpoint.
    expect(open.pitch).toBeGreaterThan(0.9);
    expect(whole.data.every(Number.isFinite)).toBe(true);
    expect(whole.bounds![1]).toBeGreaterThan(d.levels.reduce((sum, l) => sum + l.height, 0));
    expect(open.bounds![1]).toBeLessThan(d.levels[0].height);
  });
});
