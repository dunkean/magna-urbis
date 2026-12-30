import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditRoutes } from '../../src/v2/atelier/accessGraph';
import { academicLayout } from '../../src/v2/atelier/academicLayout';
import { example, level, part } from '../../src/v2/atelier/document';
import { rectangle } from '../../src/v2/atelier/geometry';
import { habitat, reuseUpperServices } from '../../src/v2/atelier/habitat';
import { sleepingService } from '../../src/v2/atelier/lodgingServices';
import { fits, footprint } from '../../src/v2/atelier/planFootprint';
import { compactWorkshop, programme } from '../../src/v2/atelier/planProgramme';
import { allocateProgramme } from '../../src/v2/atelier/programmeEngine';
import { propose } from '../../src/v2/atelier/propose';
import { treeHabitat } from '../../src/v2/atelier/treeHabitat';
import type { PlanStorey } from '../../src/v2/atelier/types';
import { recommendedLot } from '../../src/v2/atelier/variants';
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

  it('reserves the actual street floor above a cellar and never cuts a protected floor', async () => {
    const cellar = temple(), ground = temple(), upper = temple();
    const floors = [cellar, ground, upper];
    const before = structuredClone(floors);
    expect(await sleepingService(floors, 1, [undefined, ground])).toBeUndefined();
    expect(floors).toEqual(before);
    expect(await sleepingService(floors, 1, [])).toBe(1);
    expect(floors[1].rooms.some(r => r.kind === 'privy')).toBe(true);
    expect([floors[0], floors[2]]).toEqual([before[0], before[2]]);
  });

  it('reuses new upper sanitary bays and preserves the manual part of an extension', () => {
    const s = temple();
    s.rooms[2].kind = s.rooms[3].kind = 'privy';
    const before = structuredClone(s);
    expect(reuseUpperServices(s, 3)).toEqual([3]);
    expect(s.rooms.slice(0, 3)).toEqual(before.rooms.slice(0, 3));
    expect(s.rooms[3]).toEqual({ ...before.rooms[3], kind: 'closet' });
    expect(s.doors).toEqual(before.doors);
  });

  it('allows upper services in modern buildings, elven canopies and protected rooms', () => {
    const draw = (culture: string, locked: boolean) => {
      const floors = [temple(), temple()];
      floors[1].rooms[2].kind = 'privy';
      allocateProgramme('commerce.inn', floors, 631, [0, locked ? 4 : 0], [], undefined, 'realistic', habitat(culture, 0.6));
      return floors[1].rooms.some(r => r.kind === 'privy');
    };
    expect(draw('european-organic', false)).toBe(false);
    expect(draw('european-organic', true)).toBe(true);
    expect(draw('cyberpunk', false)).toBe(true);
    expect(draw('elven', false)).toBe(true);
  });

  it('serves sleeping quarters in an elven temple above the hollow trunk', async () => {
    const role = 'worship.temple', culture = 'elven', seed = 631;
    const [width, depth] = recommendedLot(role, culture);
    const design = { ...example(true), role, culture, seed, variant: 'auto', lot: { width, depth, wealth: 0.55 },
      ...treeHabitat(role, culture, width, depth, 0.55, seed)! };
    const { plan } = await propose(design, true, true);
    const upper = plan.storeys.slice(1).flatMap(s => s.rooms);
    expect(upper.some(r => r.kind === 'chamber')).toBe(true);
    expect(upper.some(r => r.kind === 'privy')).toBe(true);
    expect(plan.storeys.every((s, i) => fits(s, footprint(design.levels[i]).land))).toBe(true);
    expect(auditRoutes(plan, 0).review.size).toBe(0);
  });

  it('varies the partitions on a fixed envelope and replays the same draw exactly', () => {
    const map = footprint(level([part(box(0, 0, 17, 9))]));
    const entrance = { x: 8.5, y: 9 };
    const draw = (seed: number) => [
      academicLayout(map, 1, entrance, seed)!,
      compactWorkshop(map, entrance, seed, false)!,
      programme(map, 'house', 0, seed, entrance),
    ];
    const first = draw(631), other = draw(632);
    expect(first).toEqual(draw(631));
    for (const [i, s] of first.entries()) {
      expect(fits(s, map.land) && fits(other[i], map.land)).toBe(true);
      expect(s.rooms.map(r => r.outline)).not.toEqual(other[i].rooms.map(r => r.outline));
    }
    expect(first[0].rooms[0].outline).toEqual(other[0].rooms[0].outline);
  });
});
