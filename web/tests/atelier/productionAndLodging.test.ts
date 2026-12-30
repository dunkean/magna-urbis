import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditRoutes } from '../../src/v2/atelier/accessGraph';
import { example, level, part } from '../../src/v2/atelier/document';
import { rectangle } from '../../src/v2/atelier/geometry';
import { habitat } from '../../src/v2/atelier/habitat';
import { sleepingService } from '../../src/v2/atelier/lodgingServices';
import { fits, footprint } from '../../src/v2/atelier/planFootprint';
import { allocateProgramme } from '../../src/v2/atelier/programmeEngine';
import { propose } from '../../src/v2/atelier/propose';
import type { PlanStorey } from '../../src/v2/atelier/types';
import * as plans from '../../src/v2/interiors/plans';

const box = (x: number, y: number, right: number, bottom: number) => rectangle({ x, y }, { x: right, y: bottom });

describe('Working space and shared sanitation in the catalogue', () => {
  beforeEach(() => vi.stubEnv('VITE_ATELIER_PILOT', '1'));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each(['craft.smithy', 'craft.weaver', 'civic.great-forge'])('gives production the largest usable bay in %s', async role => {
    const ground = level([part(box(0, 0, 15, 9))]);
    const { plan } = await propose({
      ...example(true), role, seed: 631, levels: [ground], entrance: { x: 7.5, y: 9 },
    }, true, true);
    const s = plan.storeys[0];
    const work = s.rooms.find(r => r.kind === 'workshop')!;
    const support = s.rooms.filter(r => r.kind === 'shop' || r.kind === 'store');
    expect(s.rooms.some(r => r.kind === 'store')).toBe(true);
    expect(work.area).toBeGreaterThan(45);
    expect(work.area).toBeGreaterThan(support.reduce((sum, r) => sum + r.area, 0));
    expect(fits(s, footprint(ground).land)).toBe(true);
    expect(auditRoutes(plan, 0).review.size).toBe(0);
  });

  it('does not count a detached work shed as the principal forge', () => {
    const floor: PlanStorey = {
      rooms: [
        { kind: 'passage', outline: box(0, 0, 16, 2).outer, body: 0, area: 28 },
        { kind: 'shop', outline: box(0, 2, 8, 12).outer, body: 0, area: 80 },
        { kind: 'store', outline: box(8, 2, 13, 12).outer, body: 0, area: 50 },
        { kind: 'workshop', outline: box(13, 2, 16, 4).outer, body: 0, area: 5 },
      ],
      doors: [
        { rooms: [0, null], at: { x: 8, y: 0 }, along: { x: 1, y: 0 }, width: 1, front: true },
        { rooms: [0, 1], at: { x: 4, y: 2 }, along: { x: 1, y: 0 }, width: 1, front: false },
        { rooms: [0, 2], at: { x: 10, y: 2 }, along: { x: 1, y: 0 }, width: 1, front: false },
        { rooms: [0, 3], at: { x: 14, y: 2 }, along: { x: 1, y: 0 }, width: 1, front: false },
      ],
      stairs: [], windows: [], hearths: [], pilotAccess: true,
    };
    allocateProgramme('craft.smithy', [floor], 631, [], [], undefined, 'realistic', habitat('dwarven', 0.6), ['workshop']);
    expect(floor.rooms[1].kind).toBe('workshop');
    expect(floor.rooms[3].kind).not.toBe('workshop');
  });

  it.each([
    [1763, -3.2, 4.8, -1.7, 3.3],
    [3251, -2.95, 4.55, -0.45, 4.55],
  ])('opens the compact smithy onto the street and keeps the stair usable, seed %i', async (seed, left, right, backLeft, backRight) => {
    const floor = () => level([part(box(left, 1, right, 8)), part(box(backLeft, -4, backRight, 1))]);
    const ground = floor();
    const { plan } = await propose({
      ...example(true), role: 'craft.smithy', seed, levels: [ground, floor()], entrance: { x: 0.8, y: 8 },
    }, true, true, ['privy']);
    const s = plan.storeys[0], entry = s.doors.find(d => d.front)!;
    const forge = s.rooms[entry.rooms[0]];
    expect(forge.kind).toBe('workshop');
    expect(forge.area).toBeGreaterThan(40);
    expect(s.rooms.map(r => r.kind)).toEqual(['workshop', 'store']);
    expect(s.stairs).toHaveLength(1);
    expect(fits(s, footprint(ground).land)).toBe(true);
    expect(auditRoutes(plan, 0).review.size).toBe(0);
  });

  function temple(): PlanStorey {
    return {
      rooms: [
        { kind: 'hall', outline: box(0, 0, 10, 10).outer, body: 0, area: 90 },
        { kind: 'gallery', outline: box(10, 0, 13, 10).outer, body: 0, area: 26 },
        { kind: 'chamber', outline: box(13, 0, 21, 5).outer, body: 0, area: 36 },
        { kind: 'chamber', outline: box(13, 5, 21, 10).outer, body: 0, area: 36 },
      ],
      doors: [
        { rooms: [1, null], at: { x: 11.5, y: 10 }, along: { x: 1, y: 0 }, width: 1, front: true },
        { rooms: [1, 0], at: { x: 10, y: 5 }, along: { x: 0, y: 1 }, width: 1, front: false },
        { rooms: [1, 2], at: { x: 13, y: 2.5 }, along: { x: 0, y: 1 }, width: 1, front: false },
        { rooms: [1, 3], at: { x: 13, y: 7.5 }, along: { x: 0, y: 1 }, width: 1, front: false },
      ],
      pilotAccess: true, stairs: [], windows: [], hearths: [],
    };
  }

  it('serves the temple sleeping wing directly from the gallery and preserves the sanctuary', async () => {
    const ground = level([part(box(0, 0, 21, 10))]);
    const native = temple();
    vi.spyOn(plans, 'interiorPlan').mockResolvedValueOnce({
      storeys: [native], recipe: 'temple', attic: false, fallback: 0, faults: [],
    });
    const { plan } = await propose({
      ...example(true), role: 'worship.temple', seed: 631, levels: [ground], entrance: { x: 11.5, y: 10 },
      lot: { width: 24, depth: 14, wealth: 1 },
    }, true, true);
    const s = plan.storeys[0];
    expect(s.rooms[0].purpose).toBe('sanctuary');
    expect(s.rooms[0].outline).toEqual(native.rooms[0].outline);
    expect(s.rooms.some(r => r.kind === 'chamber')).toBe(true);
    const wc = s.rooms.findIndex(r => r.kind === 'privy');
    expect(wc).toBeGreaterThan(0);
    expect(s.doors.filter(d => d.rooms.includes(wc)).map(d => d.rooms.includes(1))).toEqual([true]);
    expect(fits(s, footprint(ground).land)).toBe(true);
    expect(auditRoutes(plan, 0).review.size).toBe(0);
  });

  it('leaves protected residential wings intact', async () => {
    const fixed = temple();
    const before = structuredClone(fixed);
    const floors = [fixed];
    expect(await sleepingService(floors, 0, [fixed])).toBeUndefined();
    expect(floors).toEqual([before]);
  });
});
