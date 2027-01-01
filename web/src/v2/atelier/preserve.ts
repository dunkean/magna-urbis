/** Reconcile the accepted floor plan with one editor gesture. Only land which
 * has no rooms yet needs to go back to MU. */
import { t } from './catalogue';
import { levelNote } from './levelNotes';
import { add, bbox, dist, lerp, sub } from '../../gen/core/geom';
import { distToRing, inscribed, perimeter, segSegT } from '../../gen/geo/poly';
import { localStorey } from './document';
import { recalculate, withoutOpenings } from './editGeometry';
import { area, combine, has, valid } from './geometry';
import { clip, contained, fits, footprint, ranges, shape, size } from './planFootprint';
import { entrance, incoming, openings, rehang, reviseWindows } from './planOpenings';
import { repairCut } from './joinAccess';
import { link, sameFlight } from './planStairs';
import type { Design, Level, PlanStorey, Point, Shape } from './types';

const saved = (l?: Level) => l?.fixed ?? l?.layout;
const geometry = (l: Level) => JSON.stringify(l.parts.map(({ outer, holes }) => [outer, holes]));
const same = (a?: Point, b?: Point) => (a && b ? dist(a, b) < 1e-8 : a === b);

/** Match complete translations, including detached wings, by their persistent
 * part IDs. Partial overlaps and vertex edits are handled as cuts/additions. */
function translation(a: Shape, b: Shape): Point | undefined {
  const by = sub(b.outer[0], a.outer[0]);
  const follows = (r: Point[], s: Point[]) => r.length === s.length && r.every((p, i) => same(add(p, by), s[i]));
  if (follows(a.outer, b.outer) && a.holes.length === b.holes.length && a.holes.every((h, i) => follows(h, b.holes[i]))) return by;
}

function movePlan(old: Level, level: Level, plan: PlanStorey, next: Design, ground: boolean): PlanStorey | undefined {
  if (!old.parts.length || old.parts.length !== level.parts.length) return;
  const shifts = old.parts.map(p => {
    const target = level.parts.find(q => q.id === p.id);
    return target && translation(p, target);
  });
  if (shifts.some(by => !by)) return;
  const by = shifts[0]!;
  const together = shifts.every(d => same(d, by));
  // Only an isolated component can move independently. Moving the vertices
  // of a room spanning two parts would stretch all its fittings as well.
  const components = together ? [] : footprint(old).land;
  if (!together && components.length !== old.parts.length) return;
  const move = (p: Point) => {
    if (together) return add(p, by);
    const i = old.parts.findIndex(s => has(s, p) || [s.outer, ...s.holes].some(r => distToRing(r, p) < 1e-6));
    return i < 0 ? p : add(p, shifts[i]!);
  };
  if (ground && next.entrance) next.entrance = move(next.entrance);
  if (level.extend) level.extend = level.extend.map(s => ({ outer: s.outer.map(move), holes: s.holes.map(h => h.map(move)) }));
  if (level.looseWalls) level.looseWalls = level.looseWalls.map(w => ({ ...w, a: move(w.a), b: move(w.b) }));
  return localStorey(plan, move);
}

/** A small resize on all sides is not a ring of new, unusably thin
 * rooms. Extend only the perimeter, keeping stairs and contents in place. */
function growRectangle(old: Level, level: Level, plan: PlanStorey) {
  const [a] = old.parts,
    [b] = level.parts;
  if (old.extend || old.parts.length !== 1 || level.parts.length !== 1 || a.id !== b.id) return;
  if (
    ![a, b].every(
      p =>
        !p.holes.length &&
        p.outer.length === 4 &&
        p.outer.every((v, i) => {
          const w = p.outer[(i + 1) % 4];
          return v.x === w.x || v.y === w.y;
        }),
    )
  )
    return;
  const left = bbox(a.outer),
    right = bbox(b.outer);
  const offsets = [left.minX - right.minX, right.maxX - left.maxX, left.minY - right.minY, right.maxY - left.maxY];
  if (offsets.some(d => d < 0.001 || d > 1.5)) return;
  const edge = (v: number, min: number, max: number, lo: number, hi: number) => (Math.abs(v - min) < 1e-6 ? lo : Math.abs(v - max) < 1e-6 ? hi : v);
  const move = (p: Point) => ({ x: edge(p.x, left.minX, left.maxX, right.minX, right.maxX), y: edge(p.y, left.minY, left.maxY, right.minY, right.maxY) });
  const grown = structuredClone(plan);
  for (const room of grown.rooms) room.outline = room.outline.map(move);
  if (!fits(grown, [b])) return;
  for (const o of [...grown.doors, ...grown.windows]) o.at = move(o.at);
  rehang(grown);
  if (grown.doors.length !== plan.doors.length) return;
  if (level.looseWalls) level.looseWalls = level.looseWalls.map(w => ({ a: move(w.a), b: move(w.b) }));
  grown.rooms = recalculate(grown, withoutOpenings(grown));
  return grown;
}

function cutWalls(level: Level, land: Shape[]) {
  if (!level.looseWalls) return;
  const rings = land.flatMap(s => [s.outer, ...s.holes]);
  level.looseWalls = level.looseWalls.flatMap(({ a, b }) => {
    const cuts = [0, 1];
    for (const ring of rings)
      ring.forEach((p, j) => {
        const hit = segSegT(a, b, p, ring[(j + 1) % ring.length]);
        if (hit) cuts.push(hit.t);
      });
    cuts.sort((x, y) => x - y);
    return cuts.slice(1).flatMap((t, j) => {
      const u = cuts[j];
      if ((t - u) * dist(a, b) < 0.05 || !land.some(s => has(s, lerp(a, b, (t + u) / 2)))) return [];
      return [{ a: lerp(a, b, u), b: lerp(a, b, t) }];
    });
  });
}

/** Keep the old room's use, finish and open zone. The MU contract has one
 * ring per room, so the ranges around a new courtyard share an open zone. */
function crop(plan: PlanStorey, land: Shape[]): number[] {
  const pieces = (outline: Point[]) => clip([shape(outline)], land, 'intersection').filter(p => area(p) > 1e-8);
  let zone = Math.max(0, ...plan.rooms.map(r => r.zone ?? 0));
  const sources: number[] = [];
  plan.rooms = plan.rooms.flatMap((room, i) => {
    if (contained(room.outline, land)) {
      sources.push(i);
      return [room];
    }
    return pieces(room.outline).flatMap(p => {
      const parts = ranges(p);
      for (const _ of parts) sources.push(i);
      const shared = parts.length > 1 ? { zone: room.zone ?? ++zone } : {};
      return parts.map(part => ({ ...room, ...shared, outline: part.outer }));
    });
  });
  if (plan.grounds)
    plan.grounds = plan.grounds.flatMap(g =>
      pieces(g.outline)
        .flatMap(ranges)
        .map(p => ({ ...g, outline: p.outer })),
    );
  const keep = ({ outline }: { outline: Point[] }) => contained(outline, land);
  if (plan.furniture) plan.furniture = plan.furniture.filter(keep);
  plan.hearths = plan.hearths.filter(keep);
  plan.stairs = plan.stairs.filter(f => keep(f) && land.some(s => has(s, f.foot) && has(s, f.head)));
  rehang(plan);
  plan.rooms = recalculate(plan, withoutOpenings(plan));
  return sources;
}

/** A shallow bay or the strip swept by dragging an exterior wall belongs
 * to the room with the longest shared edge. Avoid a chain of tiny closets. */
export function extension(plan: PlanStorey, missing: Shape[]): Shape[] {
  return missing.filter(piece => {
    if (area(piece) < 1e-8) return false;
    if (piece.holes.length || (area(piece) > 4 && inscribed(piece.outer, [], 0.1, 1).r > 0.85)) return true;
    // A small infill over two different courtyard doors can still fit
    // a vestibule. Giving it all to the longest wall seals its neighbour.
    if (plan.checkedAccess && area(piece) >= 2.5) {
      const covered = plan.doors.filter(d => d.rooms[1] === null && distToRing(piece.outer, d.at) < 0.02);
      if (new Set(covered.map(d => d.rooms[0])).size >= 2 && inscribed(piece.outer, [], 0.05, 1).r >= 0.62) return true;
    }
    let best = 0;
    let winner: (() => void) | undefined;
    for (const room of plan.rooms) {
      const union = clip([shape(room.outline)], [piece], 'union');
      if (union.length !== 1 || union[0].holes.length || !valid(union[0])) continue;
      const shared = perimeter(room.outline) + perimeter(piece.outer) - perimeter(union[0].outer);
      if (shared > best) {
        best = shared;
        winner = () => {
          room.outline = union[0].outer;
        };
      }
    }
    winner?.();
    return !winner;
  });
}

/** The addition was generated on its own. Its room numbers and open zones
 * are local, its front door may now be a partition, and the original stair
 * is authoritative. Re-read all opening references from the joined walls. */
export function joinExtension(s: PlanStorey, wing?: PlanStorey): void {
  if (wing) {
    const offset = Math.max(0, ...s.rooms.map(r => r.zone ?? 0)) + 1;
    for (const room of wing.rooms) s.rooms.push(room.zone === undefined ? room : { ...room, zone: room.zone + offset });
    s.windows.push(...wing.windows);
    s.doors.push(...wing.doors.filter(d => d.rooms[1] !== null));
    if (wing.furniture?.length) (s.furniture ??= []).push(...wing.furniture);
    if (wing.grounds?.length) (s.grounds ??= []).push(...wing.grounds);
    s.hearths.push(...wing.hearths);
  }
  rehang(s);
  s.rooms = recalculate(s, withoutOpenings(s));
}

export function losses(before: PlanStorey, after: PlanStorey, i: number, warnings: string[]): void {
  const objects = (s: PlanStorey) => [...(s.furniture ?? []), ...s.hearths].map(item => JSON.stringify(item.outline));
  const kept = new Set(objects(after));
  if (objects(before).some(outline => !kept.has(outline))) warnings.push(levelNote(i, t('mobilier ou foyer retiré faute de place.', 'furniture or a hearth was removed for lack of space.')));
  if (before.rooms.length > after.rooms.length) warnings.push(levelNote(i, t('des pièces ont été supprimées par la découpe.', 'the cut removed rooms.')));
  if (before.stairs.length > after.stairs.length) warnings.push(levelNote(i, t('escalier retiré après modification du niveau.', 'a stair was removed after the floor changed.')));
  if (before.checkedAccess) {
    if (before.windows.length > after.windows.length) warnings.push(levelNote(i, t('fenêtres retirées sur la façade modifiée.', 'windows were removed from the edited facade.')));
    if (before.doors.length > after.doors.length) warnings.push(levelNote(i, t('portes supprimées avec leur mur.', 'doors were removed with their wall.')));
  } else if (before.windows.length > after.windows.length || before.doors.length > after.doors.length) warnings.push(levelNote(i, t('certaines ouvertures n’ont plus de mur compatible.', 'some openings no longer have a suitable wall.')));
}

/** Called on a validated draft, before committing to the journal. Nothing
 * in the previous snapshot, the worker cache or the displayed plan changes. */
export interface CutReview {
  removed: Shape[];
  sources: number[];
}
export function prepareLayouts(before: Design, next: Design, cuts?: Map<number, CutReview>): string[] {
  const warnings: string[] = [];
  const previous = new Map(before.levels.map((l, i) => [l.id, i]));
  const changed = new Set<number>();
  const reroll = next.seed !== before.seed || next.role !== before.role;
  const ground = next.basements ?? 0;
  next.levels.forEach((level, i) => {
    const floor = i - ground;
    const index = previous.get(level.id);
    const old = index === undefined ? undefined : before.levels[index];
    if (!level.fixed && old && (reroll || level.seed !== old.seed || !old.parts.length)) {
      delete level.layout;
      delete level.extend;
      return;
    }
    // A manual edit wins over a prior proposal. Unlocking carries that exact
    // edit forward, even if a stale automatic proposal was also present.
    let plan = level.fixed ?? old?.fixed ?? level.layout ?? old?.layout;
    if (!plan) return;
    plan = structuredClone(plan);
    if (level.fixed) delete level.layout;
    const edited = old && geometry(old) !== geometry(level);
    const groundChanged = index === undefined || (index === (before.basements ?? 0)) !== (floor === 0);
    const entryChanged = floor === 0 && !same(before.entrance, next.entrance);
    if (edited) {
      const moved = movePlan(old, level, plan, next, floor === 0) ?? (plan.checkedAccess ? growRectangle(old, level, plan) : undefined);
      if (moved) {
        plan = moved;
        changed.add(i);
      } else {
        const { land, entrance: approach } = footprint(level);
        const prior = footprint(old).land;
        const removed = clip(prior, land, 'difference');
        const cut = size(removed) > 1e-8;
        // Difference the two footprints on the same grid. Adjacent MU rooms
        // can differ by a few ulps and leave a false sliver inside an old wing.
        const accepted = old.extend ? combine(prior, old.extend, 'difference') : prior;
        // A diagonal overlay can meet the old wall between two grid
        // points. Keep that exact intersection for the room seam.
        const addedLand = plan.checkedAccess ? clip(land, accepted, 'difference').filter(p => area(p) > 1e-8) : combine(land, accepted, 'difference');
        const added = addedLand.length > 0;
        // A copied wing may already have a complete copied layout. Rehang its openings
        // as for any geometry change, but never ask MU to plan the same floor twice.
        const copied = plan.rooms.length > (saved(old)?.rooms.length ?? 0);
        const covered = copied ? [...plan.rooms, ...(plan.grounds ?? [])].map(r => shape(r.outline)) : [];
        const additions = copied ? addedLand.filter(piece => size(clip([piece], covered, 'difference')) > 1e-7) : addedLand;
        if (cut || added) {
          changed.add(i);
          const was = structuredClone(plan);
          let sources: number[] | undefined;
          if (cut) {
            sources = crop(plan, land);
            cutWalls(level, land);
            if (plan.checkedAccess && land.length) cuts?.set(i, { removed, sources });
          }
          if (additions.length) level.extend = additions;
          else delete level.extend;
          if (!level.extend && land.length) {
            if (plan.checkedAccess && sources) {
              const floors = next.levels.map((l, k) => (k === i ? plan! : (saved(l) ?? { stairs: [] })));
              const missing = repairCut(plan, was, sources, level, floor, floor ? incoming(floors, i, ground) : []);
              if (missing) warnings.push(levelNote(floor, t('la découpe interrompt un accès.', 'the cut blocks an access.')));
            } else openings(plan, level, floor, next.entrance ?? approach!, !!next.entrance, false, warnings);
          }
          losses(was, plan, floor, warnings);
        }
      }
    }
    if (!level.parts.length) {
      delete level.fixed;
      delete level.layout;
      delete level.extend;
      return;
    }
    if (groundChanged && floor) plan.doors = plan.doors.filter(d => d.rooms[1] !== null);
    else if (groundChanged) openings(plan, level, floor, next.entrance ?? footprint(level).entrance!, !!next.entrance, false, warnings);
    else if (entryChanged && plan.wall !== 0) {
      const was = structuredClone(plan);
      entrance(plan, next.entrance ?? footprint(level).entrance!, true, true);
      losses(was, plan, floor, warnings);
    }
    if (floor < 0) plan.windows = [];
    else if (old) reviseWindows(plan, old, level);
    if (level.fixed) level.fixed = plan;
    else level.layout = plan;
  });

  // Keep the shared flight when one neighbour is awaiting a new proposal.
  // Discard only flights orphaned by a deletion, move or explicit cut.
  next.levels.forEach((level, i) => {
    const s = saved(level);
    if (!s) return;
    const index = previous.get(level.id);
    const adjacent = [next.levels[i - 1], next.levels[i + 1]];
    const prior = index === undefined ? [] : [before.levels[index - 1], before.levels[index + 1]];
    const stale = changed.has(i) || changed.has(i - 1) || changed.has(i + 1) || adjacent.some((l, j) => l?.id !== prior[j]?.id);
    if (!stale) return;
    const stairs = s.stairs;
    s.stairs = stairs.filter(f => adjacent.some(l => l?.parts.length && (!saved(l) || !previous.has(l.id) || saved(l)!.stairs.some(t => sameFlight(f, t)))));
    if (s.stairs.length < stairs.length) warnings.push(levelNote(i - ground, t('escalier sans palier retiré.', 'a stair without a landing was removed.')));
  });
  // A cut or deletion can bring two already-designed floors together. New
  // floors and pending additions get their links after the worker finishes.
  for (let i = 1; i < next.levels.length; i++) {
    const pair = next.levels.slice(i - 1, i + 1);
    if (!changed.has(i) && !changed.has(i - 1) && previous.get(pair[1].id) === (previous.get(pair[0].id) ?? -2) + 1) continue;
    if (pair.some(l => !saved(l) || l.extend)) continue;
    const plans = pair.map(l => saved(l)!);
    const was = plans.map(p => structuredClone(p));
    link(plans, pair, pair.map(footprint), warnings, new Set([1]), i - 1 - ground);
    plans.forEach((s, j) => losses(was[j], s, i - 1 + j - ground, warnings));
  }
  return warnings;
}
