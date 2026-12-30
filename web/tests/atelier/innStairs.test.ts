import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessGraph, accessIssues } from '../../src/v2/atelier/accessGraph';
import { example, level, part } from '../../src/v2/atelier/document';
import { area, rectangle } from '../../src/v2/atelier/geometry';
import { fits, footprint, shape } from '../../src/v2/atelier/planFootprint';
import { link, sameFlight } from '../../src/v2/atelier/planStairs';
import { propose } from '../../src/v2/atelier/propose';
import type { PlanStorey, Shape } from '../../src/v2/atelier/types';
import { PARTITION, type PlanRoom } from '../../src/v2/interiors/contract';

const box = (x: number, y: number, right: number, bottom: number) => rectangle({ x, y }, { x: right, y: bottom });

describe('vertical access in separate ranges', () => {
  beforeEach(() => vi.stubEnv('VITE_ATELIER_PILOT', '1'));
  afterEach(() => vi.unstubAllEnvs());

  it('reserves an end bay for its own upper range before assigning private uses', async () => {
    const front = [box(-12.6, 8.76, -6.64, 14.6), box(-3.44, 8.76, 12.6, 14.6)];
    const wings = [box(-12.6, -9.6, -8.1, 8.76), box(8.1, -9.6, 12.6, 8.76), box(-12.6, -14.6, 12.6, -9.6)];
    const levels = [level([...front, ...wings].map(s => part(s))), level(front.map(s => part(s)))];
    const { plan } = await propose({
      ...example(true), culture: 'giant-hold', variant: 'mu.city', seed: 3251,
      entrance: { x: 0, y: 15 }, levels,
    }, true, true);
    const [ground, upper] = plan.storeys;
    expect(upper.stairs).toHaveLength(2);
    for (const f of upper.stairs) expect(ground.stairs.some(t => sameFlight(f, t))).toBe(true);
    for (const [i, s] of plan.storeys.entries()) expect(fits(s, footprint(levels[i]).land)).toBe(true);
    const nodes = accessGraph(plan.storeys).flat();
    expect(nodes.every(n => n.reachable)).toBe(true);
    expect(accessIssues(nodes)).toEqual({ privateStairs: [], disconnected: [], indirect: [] });
  });

  it('keeps the junctions open up a five-storey stack as the two side ranges end', async () => {
    const bodies = [
      box(-12.6, 8.76, -6.64, 14.6), box(-3.44, 8.76, 12.6, 14.6),
      box(-12.6, -9.6, -8.1, 8.76), box(8.1, -9.6, 12.6, 8.76), box(-12.6, -14.6, 12.6, -9.6),
    ];
    const levels = [5, 4, 4, 3, 2].map(n => level(bodies.slice(0, n).map(s => part(s))));
    const { plan } = await propose({
      ...example(true), variant: 'mu.city', seed: 3251, entrance: { x: 0, y: 15 }, levels,
    }, true, true);
    for (const [i, s] of plan.storeys.entries()) {
      expect(fits(s, footprint(levels[i]).land)).toBe(true);
      if (!i) continue;
      const flights = s.stairs.filter(f => plan.storeys[i - 1].stairs.some(t => sameFlight(f, t)));
      expect(flights).toHaveLength(2);
      expect(s.rooms.every(r => r.zone === undefined)).toBe(true);
    }
    const nodes = accessGraph(plan.storeys).flat();
    expect(nodes.every(n => n.reachable)).toBe(true);
    expect(accessIssues(nodes)).toEqual({ privateStairs: [], disconnected: [], indirect: [] });
    expect(plan.storeys[0].rooms.some(r => r.kind === 'privy')).toBe(true);
    expect(plan.storeys.slice(1).some(s => s.rooms.some(r => r.kind === 'privy'))).toBe(false);
  });

  function rounded(kind: 'hall' | 'chamber') {
    const arc = [[-2.8, 2.3], [-2.7, 1.8], [-2.06, 0.86], [-1.12, 0.22], [0, 0],
      [1.12, 0.22], [2.06, 0.86], [2.7, 1.8], [2.8, 2.3]].map(([x, y]) => ({ x, y }));
    const shell = shape([...arc, { x: 2.8, y: 6 }, { x: -2.8, y: 6 }]);
    const room = (kind: PlanRoom['kind'], s: Shape): PlanRoom => ({ body: 0, kind, outline: s.outer, area: area(s) });
    const floor = (...rooms: PlanRoom[]): PlanStorey => ({ rooms, hearths: [], windows: [], doors: [], stairs: [], pilotAccess: true });
    const ground = floor(room(kind, shell));
    const upper = floor(room('passage', shape(arc)), room('chamber', box(-2.8, 2.3, 2.8, 6)));
    const levels = [level([part(shell)]), level([part(shell)])];
    levels[0].layout = ground;
    link([ground, upper], levels, levels.map(footprint), []);
    return { ground, upper };
  }

  it('keeps a continuous aisle beside a stair in a tapered landing', () => {
    const { ground, upper } = rounded('hall');
    expect(upper.stairs).toHaveLength(1);
    expect(ground.stairs).toEqual(upper.stairs);
    const gap = 2.3 - PARTITION / 2 - Math.max(...upper.stairs[0].outline.map(p => p.y));
    expect(gap).toBeGreaterThanOrEqual(0.8 - 1e-6);
  });

  it('never turns an existing bedroom into a stair hall', () => {
    const { ground, upper } = rounded('chamber');
    expect(ground.rooms[0].kind).toBe('chamber');
    expect([...ground.stairs, ...upper.stairs]).toHaveLength(0);
  });

  it('rejects a suggested upper flight through an accepted bedroom', () => {
    const shell = box(0, 0, 6, 8);
    const ground: PlanStorey = {
      rooms: [{ body: 0, kind: 'chamber', area: 48, outline: shell.outer }],
      stairs: [], doors: [], windows: [], hearths: [], pilotAccess: true,
    };
    const upper = structuredClone(ground);
    upper.rooms[0].kind = 'landing';
    upper.stairs.push({ foot: { x: 2, y: 2 }, head: { x: 2, y: 6 }, outline: box(1.5, 2.5, 2.5, 5.5).outer });
    const levels = [level([part(shell)]), level([part(shell)])];
    levels[0].layout = ground;
    const warnings: string[] = [];
    link([ground, upper], levels, levels.map(footprint), warnings);
    expect([...ground.stairs, ...upper.stairs]).toHaveLength(0);
    expect(warnings).toHaveLength(1);
  });
});
