import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanDoor, PlanRoom, PlanStorey } from '../../src/v2/interiors/contract';
import { wallsOf } from '../../src/v2/interiors/walls';
import { accessGraph, accessIssues, displayRoutes } from '../../src/v2/atelier/accessGraph';
import { editPlan } from '../../src/v2/atelier/edit';
import { boardEditHints } from '../../src/v2/atelier/boardEditHints';
import { savedSelection, walkEdited } from '../../src/v2/atelier/pilot';
import { rehang, finishWindows, limitNewWindows } from '../../src/v2/atelier/planOpenings';
import { link } from '../../src/v2/atelier/planStairs';
import { journey, reviewJoin } from '../../src/v2/atelier/pilotReview';
import { explainBlocked, repairPartitions } from '../../src/v2/atelier/pilotInterfaces';
import { level, part } from '../../src/v2/atelier/document';
import { rectangle, validateDesign } from '../../src/v2/atelier/geometry';
import { fits, footprint } from '../../src/v2/atelier/planFootprint';
import { prepareLayouts } from '../../src/v2/atelier/preserve';
import { propose } from '../../src/v2/atelier/propose';
import { drawSurface } from '../../src/v2/atelier/surfaces';
import type { Design } from '../../src/v2/atelier/types';

const box = (x: number, y: number, right: number, bottom: number) => rectangle({ x, y }, { x: right, y: bottom });
function room(kind: PlanRoom['kind'], x: number, y: number, right: number, bottom: number): PlanRoom {
  return { kind, body: 0, outline: box(x, y, right, bottom).outer, area: (right - x) * (bottom - y) };
}
function door(a: number, b: number | null, x: number, y: number, vertical = false): PlanDoor {
  return { rooms: [a, b], at: { x, y }, along: vertical ? { x: 0, y: 1 } : { x: 1, y: 0 }, front: a === 0 && b === null, width: 1, ...(b === null && { pilotCourt: true as const }) };
}

function courtyard(): Design {
  const s: PlanStorey = {
    rooms: [room('passage', -8, 8, -1, 13), room('hall', -8, 0, -3, 8), room('passage', -3, -5, 2, 0), room('privy', 2, -5, 4, 0), room('store', -8, -5, -3, 0)],
    doors: [door(0, null, -2, 8), door(1, null, -3, 3, true), door(2, null, 0, 0), door(3, null, 3, 0), door(2, 4, -3, -2, true)],
    stairs: [],
    windows: [],
    hearths: [],
    pilotAccess: true,
  };
  const l = level([part(box(-8, -5, 4, 0)), part(box(-8, 0, -3, 8)), part(box(-8, 8, -1, 13))]);
  l.layout = s;
  return { name: 'Relais', version: 1, role: 'commerce.caravanserai', culture: 'european-organic', seed: 2, levels: [l], entrance: { x: 0, y: 14 } };
}

async function join(before: Design, rect = box(-4, -1, 4, 5), operation: 'union' | 'add' = 'union') {
  const draft = structuredClone(before);
  const l = draft.levels[0];
  l.parts = drawSurface(l.parts, rect, operation)!.parts;
  const design = validateDesign(draft);
  prepareLayouts(before, design);
  expect(design.levels[0].extend).toBeTruthy();
  const result = await propose(design, true);
  const s = result.plan.storeys[0];
  expect(fits(s, footprint(design.levels[0]).land)).toBe(true);
  const walls = wallsOf(s);
  for (const d of s.doors) {
    expect(walls.filter(w => w.openings.some(o => o.door === d))).toHaveLength(1);
    if (d.rooms[1] !== null) expect(d.front || d.pilotCourt).toBeFalsy();
  }
  design.levels[0][design.levels[0].fixed ? 'fixed' : 'layout'] = s;
  delete design.levels[0].extend;
  return { s, warnings: result.warnings, design: validateDesign(design) };
}

describe('pilot union interfaces', () => {
  beforeEach(() => vi.stubEnv('VITE_ATELIER_PILOT', '1'));
  afterEach(() => vi.unstubAllEnvs());

  it('routes two detached outbuildings through the yard with their own outward doors', async () => {
    const before = courtyard();
    const first = await join(before, box(6, 0, 11, 5), 'add');
    const { s, design } = await join(first.design, box(1, 6, 3, 8), 'add');
    expect(s.rooms.slice(-2).map(r => r.kind)).toEqual(['workshop', 'privy']);
    const { plan } = await propose(design, true);
    const graph = displayRoutes(plan);
    expect(graph.review.size).toBe(0);
    const [shop, privy] = graph.floors[0].slice(-2);
    const route = journey(plan, privy, shop);
    expect(route.rooms).toEqual([shop, privy]);
    expect(route.doors.size).toBe(2);
    expect([...route.doors].every(d => d.pilotCourt && !d.front && d.rooms[1] === null)).toBe(true);
    expect(s.doors.filter(d => d.front)).toEqual(before.levels[0].layout!.doors.filter(d => d.front));
  });

  it('uses an inner court reached through a passage, never a sealed void', async () => {
    const before = courtyard(),
      l = before.levels[0],
      s = l.layout!;
    const frames: [number, number, number, number][] = [
      [0, 0, 14, 3],
      [0, 11, 14, 14],
      [0, 3, 3, 11],
      [11, 3, 14, 11],
    ];
    l.parts = frames.map(b => part(box(...b)));
    s.rooms = frames.map(b => room('passage', ...b));
    s.doors = [door(0, null, 7, 0), door(0, null, 7, 3), door(0, 2, 1.5, 3), door(0, 3, 12.5, 3), door(1, 2, 1.5, 11)];
    const annex = box(6, 5, 8, 7);
    const open = await join(before, annex, 'add');
    expect(accessGraph([open.s])[0].at(-1)?.depth).toBe(1);
    s.doors.splice(1, 1);
    const shut = await join(before, annex, 'add');
    expect(accessGraph([shut.s])[0].at(-1)?.depth).toBe(Infinity);
  });

  it('uses a kitchen for cellar access but never a bedroom, even at the same footprint', () => {
    const shape = box(0, 0, 6, 6);
    for (const kind of ['kitchen', 'workshop', 'chamber', 'host'] as const) {
      const levels = [level([part(shape)]), level([part(shape)])];
      const floors: PlanStorey[] = (['store', kind] as const).map(kind => ({ rooms: [room(kind, 0, 0, 6, 6)], stairs: [], windows: [], doors: [], hearths: [], pilotAccess: true }));
      floors[1].doors.push(door(0, null, 3, 0));
      levels[1].layout = floors[1];
      link(floors, levels, levels.map(footprint), [], new Set(), -1);
      const permitted = kind === 'kitchen' || kind === 'workshop';
      expect(floors[0].stairs.length).toBe(Number(permitted));
      expect(Number.isFinite(accessGraph(floors, 1)[0][0].depth)).toBe(permitted);
      if (permitted) {
        floors[1].rooms[0].kind = 'chamber';
        expect(accessGraph(floors, 1)[1][0].privateCellar).toBe(true);
      }
    }
  });

  it('flags a direct storage-to-guestroom door even when both also have public access', () => {
    const s = courtyard().levels[0].layout!;
    s.rooms[1].kind = 'chamber';
    s.doors.push(door(1, 4, -5, 0));
    const nodes = accessGraph([s])[0];
    expect(nodes[1].reachable && nodes[4].reachable).toBe(true);
    expect(nodes[1].incompatible && nodes[4].incompatible).toBe(true);
  });

  it('shares one automatic window across a corner bedroom, respecting deliberate overrides', () => {
    const l = level([part(box(0, 0, 5, 4))]);
    const s: PlanStorey = { rooms: [room('chamber', 0, 0, 5, 4)], doors: [], windows: [], stairs: [], hearths: [] };
    finishWindows(s, l, 0, true);
    expect(s.windows).toHaveLength(1);
    l.parts[0].windows = 'more';
    finishWindows(s, l, 0, true);
    limitNewWindows(s, l, 0);
    expect(s.windows.length).toBeGreaterThan(1);
    l.parts[0].windows = 'auto';
    const saved = structuredClone(s.windows);
    limitNewWindows(s, l, 1);
    expect(s.windows).toEqual(saved);
  });

  it('resumes the saved draw and locked shaft seed only on a matching profile', () => {
    const design = courtyard();
    const pick = { id: 'khan', draw: 2, core: 1, engine: 'pilot' };
    expect(savedSelection({ ...pick, unknown: 'ignored' }, design)).toEqual(pick);
    for (const invalid of [{ id: '__proto__' }, { id: 'small' }, { core: -1 }, { draw: 3 }, { engine: 'bad' }]) {
      expect(savedSelection({ ...pick, ...invalid }, design)).toBeUndefined();
    }
  });

  it('never counts a partially clipped opening as a full door on a new partition', () => {
    const s: PlanStorey = { rooms: [room('landing', 0, 0, 3, 3), room('passage', 0, 3, 1.85, 7), room('chamber', 1.85, 3, 6, 7)], stairs: [], windows: [], hearths: [], pilotAccess: true, doors: [{ ...door(0, 1, 1.416, 3), width: 0.9 }, door(0, null, 1.5, 0)] };
    rehang(s);
    expect(s.doors).toHaveLength(1);
    const fixed = repairPartitions(s, 0, []);
    expect(fixed.missed).toBe(0);
    for (const wall of wallsOf(fixed.storey))
      for (const slot of wall.openings) {
        if (slot.door) expect(slot.to - slot.from).toBeCloseTo(slot.door.width, 6);
      }
  });

  it('reports a blocked walk even when all symbolic links still exist', async () => {
    const before = courtyard();
    const { plan } = await propose(before, true);
    const next = structuredClone(plan);
    const levels = before.levels;
    levels[0].wallThickness = 0.56;
    levels[0].partitionThickness = 0.3;
    levels[0].looseWalls = [{ a: { x: -7, y: 3 }, b: { x: -3, y: 3 } }];
    const walk = walkEdited(
      next,
      {
        pilot_walk_json: (json, ground, partitions) => {
          expect(ground).toBe(0);
          expect(partitions?.[0]).toBe(0.3);
          const [s] = JSON.parse(json);
          expect(s.wall).toBe(0.56);
          expect(s.hearths).toHaveLength(1);
          return '[[0,1]]';
        },
      },
      levels,
    );
    displayRoutes(next, 0, walk);
    const report = reviewJoin(plan, next, 0, []);
    expect(report.walkBlocked).toBe(true);
    expect(report.blocked).toContain(1);
    expect(reviewJoin(next, next, 0, []).blocked).toHaveLength(0);
    expect(next.storeys[0].hearths).toHaveLength(0);
  });

  it('distinguishes a physical path through a store from a public path to the privy', () => {
    const s = courtyard().levels[0].layout!;
    s.doors = s.doors.filter(d => d.rooms[0] !== 3);
    s.doors.push(door(4, 3, 0, 0));
    const nodes = accessGraph([s])[0];
    expect(nodes[3].reachable).toBe(true);
    expect(nodes[3].depth).toBe(Infinity);
    expect(accessIssues(nodes).indirect).toContain(nodes[3]);
    s.rooms[4].kind = 'kitchen';
    expect(accessIssues(nodes).indirect).toContain(nodes[3]);
    s.rooms[3].kind = 'buttery';
    expect(accessIssues(nodes).indirect).toHaveLength(0);
  });

  it('replaces walk findings on the same display snapshot and retains unrelated route failures', async () => {
    const d = courtyard();
    const s = d.levels[0].layout!;
    s.doors = s.doors.filter(d => d.rooms[0] !== 3);
    const { plan } = await propose(d, true);
    const routes = displayRoutes(plan, 0, [
      [0, 0],
      [0, 0],
      [0, 3],
    ]);
    const [entrance, , , isolated] = routes.nodes;
    expect(displayRoutes(plan).review.has(entrance)).toBe(true);
    const updated = displayRoutes(plan, 0, []);
    expect(updated.review.has(entrance)).toBe(false);
    expect(updated.review.has(isolated)).toBe(true);
    expect(updated.nodes.some(n => n.walkBlocked)).toBe(false);
  });

  it.each(['union', 'add'] as const)('reserves an actual passage and preserves a room for %s', async operation => {
    const before = courtyard();
    const snapshot = structuredClone(before);
    const { s, design } = await join(before, undefined, operation);
    expect(before).toEqual(snapshot);
    expect(s.doors.find(d => d.front)).toEqual(before.levels[0].layout!.doors[0]);
    expect(s.rooms.slice(5).some(r => r.kind === 'passage')).toBe(true);
    expect(s.rooms.slice(5).some(r => r.kind !== 'passage')).toBe(true);
    const nodes = accessGraph([s])[0];
    expect(nodes.every(n => n.reachable && Number.isFinite(n.depth))).toBe(true);
    expect(nodes[3].parent?.room.kind).toBe('passage');
    expect(s.doors.filter(d => d.rooms.includes(3))).toHaveLength(1);
    expect(s.furniture?.length ?? 0).toBe(0);
    expect((await propose(design, true)).plan.storeys[0]).toEqual(design.levels[0].layout);
  });

  it('slides the old threshold to the exposed end, keeping the unchanged entrance', async () => {
    const before = courtyard();
    const { s } = await join(before, box(-4, 2, -1, 5));
    const entry = s.doors.find(d => d.front);
    expect(entry?.at).toEqual({ x: -2, y: 8 });
    const hall = s.doors.find(d => d.rooms[0] === 1 && d.rooms[1] === null);
    expect(hall?.at.x).toBe(-3);
    expect(hall!.at.y < 2 || hall!.at.y > 5).toBe(true);
    expect(s.doors.some(d => d.rooms.includes(1) && d.rooms.includes(5))).toBe(true);
  });

  it('keeps a locked plan, pinned furniture, and a valid second extension across reloads', async () => {
    const before = courtyard();
    const l = before.levels[0];
    l.fixed = l.layout!;
    delete l.layout;
    l.fixed.furniture = [{ kind: 'table', pinned: true, outline: box(-7, 1, -5, 3).outer }];
    l.fixed.rooms[1].furnishingSeed = 901;
    const first = await join(before);
    const second = await join(first.design, box(3, 2, 7, 5));
    for (const { s, design } of [first, second]) {
      expect(design.levels[0].fixed).toBeDefined();
      expect(s.furniture).toEqual(l.fixed.furniture);
      expect(s.rooms.slice(0, 5).map(r => r.outline)).toEqual(l.fixed.rooms.map(r => r.outline));
      expect(s.rooms[1].furnishingSeed).toBe(901);
      expect(accessGraph([s])[0].every(n => Number.isFinite(n.depth))).toBe(true);
    }
  });

  it('does not turn a sealed court into a street entrance until a public passage leads there', () => {
    const s: PlanStorey = { pilotAccess: true, stairs: [], hearths: [], windows: [], rooms: [room('passage', 0, 0, 10, 2), room('privy', 0, 8, 10, 10), room('store', 0, 2, 2, 8), room('store', 8, 2, 10, 8)], doors: [door(0, null, 5, 0), door(1, null, 5, 8)] };
    expect(accessGraph([s])[0][1].reachable).toBe(false);
    s.doors.push({ ...door(0, null, 5, 2), front: false });
    expect(accessGraph([s])[0][1].depth).toBe(1);
    s.rooms[0].kind = 'store';
    expect(accessGraph([s])[0][1].depth).toBe(Infinity);
  });

  it('grows a rectangular perimeter without filling it with slivers or moving pinned furniture', async () => {
    const before = courtyard();
    const l = before.levels[0];
    l.parts = [part(box(0, 0, 6, 8))];
    l.layout = { rooms: [room('hall', 0, 0, 3, 8), room('chamber', 3, 0, 6, 8)], doors: [door(0, null, 1.5, 0), door(0, 1, 3, 5, true)], hearths: [], windows: [], pilotAccess: true, stairs: [], furniture: [{ kind: 'bed', pinned: true, outline: box(4, 1, 5, 3).outer }] };
    const after = structuredClone(before);
    Object.assign(after.levels[0].parts[0], box(-0.3, -0.4, 6.3, 8.4));
    prepareLayouts(before, after);
    expect(after.levels[0].extend).toBeUndefined();
    const { plan } = await propose(after, true);
    expect(plan.storeys[0].rooms).toHaveLength(2);
    expect(plan.storeys[0].doors[0].at).toEqual({ x: 1.5, y: -0.4 });
    expect(plan.storeys[0].furniture).toEqual(l.layout.furniture);
    expect(fits(plan.storeys[0], footprint(after.levels[0]).land)).toBe(true);
  });

  it('traces the actual doors between the hall and the toilets, even when the yard is nearer', async () => {
    const { design } = await join(courtyard());
    const { plan } = await propose(design, true);
    const { nodes } = displayRoutes(plan);
    const path = journey(plan, nodes[3], nodes[1]);
    expect(path.rooms[0]).toBe(nodes[1]);
    expect(path.rooms.at(-1)).toBe(nodes[3]);
    expect(path.rooms.slice(1, -1).every(n => n.room.kind === 'passage')).toBe(true);
    expect(path.doors.size).toBe(path.rooms.length - 1);
    for (const d of path.doors) expect(d.rooms[1]).not.toBeNull();
    const alternate = structuredClone(plan);
    for (const r of alternate.storeys[0].rooms.slice(5)) r.kind = 'store';
    const revised = displayRoutes(alternate).nodes;
    expect(journey(alternate, revised[3], revised[1]).rooms).toHaveLength(0);
  });

  it('restores a missing threshold on demand without undoing a manual deletion on reload', async () => {
    const { design } = await join(courtyard());
    const s = design.levels[0].layout!;
    s.doors = s.doors.filter(d => !d.rooms.includes(3));
    const old = structuredClone(s);
    const proposal = await propose(design, true);
    expect(proposal.plan.storeys[0].doors).toEqual(old.doors);
    const result = repairPartitions(s, 0, []);
    expect(s).toEqual(old);
    expect(result.added).toBe(1);
    expect(result.missed).toBe(0);
    expect(result.storey.rooms).toEqual(old.rooms);
    const door = result.storey.doors.at(-1)!;
    expect(door.rooms).toContain(3);
    expect(door.rooms).not.toContain(null);
    expect(repairPartitions(result.storey, 0, []).added).toBe(0);
  });

  it('respects a door deliberately removed elsewhere on a locked plan', async () => {
    const d = courtyard();
    const l = d.levels[0];
    l.fixed = l.layout!;
    delete l.layout;
    l.fixed.doors = l.fixed.doors.filter(d => !d.rooms.includes(4));
    const { s } = await join(d, box(-4, 2, -1, 5));
    expect(s.doors.some(d => d.rooms.includes(4))).toBe(false);
    expect(s.doors.some(d => d.rooms.includes(5))).toBe(true);
    expect(repairPartitions(s, 0, []).missed).toBe(0);
  });

  it('keeps the existing street entrance when a cut is made on the opposite range', async () => {
    const before = courtyard();
    const next = structuredClone(before);
    const l = next.levels[0];
    l.parts = drawSurface(l.parts, box(-9, -6, -6, -3), 'difference')!.parts;
    const cuts = new Map();
    prepareLayouts(before, next, cuts);
    const { plan } = await propose(next, true);
    const original = (await propose(before, true)).plan;
    const visible = plan.storeys[0];
    expect(visible.doors.find(d => d.front)).toEqual(original.storeys[0].doors.find(d => d.front));
    const report = reviewJoin(original, plan, 0, [], cuts.get(0));
    expect(report.cut).toBe(true);
    expect(report.blocked).toEqual([]);
    expect(report.added).toHaveLength(1);
    expect(report.doors).toHaveLength(0);
    expect(fits(visible, footprint(l).land)).toBe(true);
  });

  it('recognises a manually replaced court door and distinguishes a rear exit', async () => {
    const { plan } = await propose(courtyard(), true);
    const s = plan.storeys[0];
    s.doors = s.doors.filter(d => !d.rooms.includes(1));
    const opts = { room: 'hall', furniture: 'bed', angle: 0, width: 1, french: false } as const;
    const at = { x: -3, y: 3 };
    const open = editPlan(plan, 0, 'door', at, at, opts);
    expect(open.storeys[0].doors.at(-1)?.pilotCourt).toBe(true);
    expect(displayRoutes(open).floors[0][1].depth).toBe(0);
    const moved = editPlan(open, 0, 'move', at, { x: -8, y: 3 }, opts);
    expect(moved.storeys[0].doors.at(-1)?.pilotCourt).toBeUndefined();
    expect(displayRoutes(moved).floors[0][1].depth).toBe(Infinity);
  });

  it('previews the actual door width and refuses a blocked threshold without moving the furniture', async () => {
    const { plan } = await propose(courtyard(), true);
    const s = plan.storeys[0];
    s.furniture = [{ kind: 'bench', pinned: true, outline: box(-6.8, 7.3, -4.2, 7.8).outer }];
    const options = { room: 'hall', furniture: 'bed', angle: 0, width: 1.2, french: false } as const;
    const cursor = { x: -5.5, y: 8 };
    const guides = boardEditHints(plan, 0);
    expect(guides.hover('door', cursor, 1.2)).toMatchObject({ threshold: false });
    expect(() => editPlan(plan, 0, 'door', cursor, cursor, options)).toThrow(/threshold/);
    const clear = { x: -5.5, y: 0 };
    const mark = guides.hover('door', clear, 1.2);
    expect(mark).toMatchObject({ threshold: true });
    const edited = editPlan(plan, 0, 'door', clear, clear, options);
    const added = edited.storeys[0].doors.at(-1)!;
    expect(added.at).toEqual(clear);
    expect(added.width).toBe(1.2);
    expect(edited.storeys[0].furniture).toEqual(s.furniture);
    expect(s.doors).not.toContain(added);
    const preview = mark && 'line' in mark && mark.line;
    if (!preview) throw Error('missing preview');
    expect(Math.abs(preview[0].x - preview[1].x)).toBeCloseTo(added.width);
    expect(boardEditHints(edited, 0).hover('door', clear, 1.2)).toMatchObject({ threshold: false });
  });

  it('checks upstairs when a ground-floor change blocks a stair, ignoring an existing fault', async () => {
    const { plan } = await propose(courtyard(), true);
    const flight = { foot: { x: -2, y: -2 }, head: { x: 1, y: -2 }, outline: box(-1.5, -2.5, 0.5, -1.5).outer };
    const ground = plan.storeys[0];
    ground.stairs.push(flight);
    plan.storeys.push({ rooms: [room('landing', -3, -5, 2, 0)], stairs: [flight], doors: [], hearths: [], windows: [], pilotAccess: true });
    ground.doors = ground.doors.filter(d => !d.rooms.includes(4));
    const next = structuredClone(plan);
    next.storeys[0].doors = ground.doors.filter(d => !d.rooms.includes(2));
    const report = reviewJoin(plan, next, 0, []);
    expect(report.affectedLevel).toBe(1);
    expect(report.blocked).toContain(2);
    expect(report.blocked).not.toContain(4);
  });

  it('distinguishes a stair blocking a threshold from a detached wing', async () => {
    const { plan } = await propose(courtyard(), true);
    plan.storeys[0].stairs.push({ foot: { x: -4, y: 5 }, head: { x: -4, y: 2 }, outline: box(-4.2, 2, -3.15, 5).outer });
    const next = structuredClone(plan);
    next.storeys[0].rooms.push(room('chamber', -3, 2, -1, 5));
    next.storeys[0].doors = next.storeys[0].doors.filter(d => !d.rooms.includes(1));
    const report = reviewJoin(plan, next, 0, [box(-3, 2, -1, 5)]);
    report.target = 5;
    expect(explainBlocked(plan, next, report).message).toMatch(/escalier|stairs/i);
    next.storeys[0].rooms[5] = room('chamber', 10, 10, 14, 14);
    expect(explainBlocked(plan, next, report).message).toMatch(/porte praticable vers l’extérieur|accessible outside door/i);
    expect(explainBlocked(plan, next, report).message).not.toMatch(/escalier|stairs/i);
  });
});
