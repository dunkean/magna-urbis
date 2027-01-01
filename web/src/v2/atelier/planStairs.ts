/** Connect storeys the MU card cannot describe together (setbacks, edits, rerolls). */
import { t } from './catalogue';
import { levelNote } from './levelNotes';
import { add, bbox, dist, dot, perp, polygonContains, scale, sub } from '../../gen/core/geom';
import { distToRing, inscribed, obb, segSegT } from '../../gen/geo/poly';
import { OUTER_WALL, PARTITION } from '../interiors/contract';
import { area, has } from './geometry';
import { cellarOrigin, serviceCellar, sleeping } from './roomRoles';
import { clip, contained, shape, type Footprint } from './planFootprint';
import type { Level, PlanStorey, Point, Shape } from './types';

type Flight = PlanStorey['stairs'][number];
export const sameFlight = (a: Flight, b: Flight): boolean => dist(a.foot, b.foot) < 0.002 && dist(a.head, b.head) < 0.002;
export const near = (ring: Point[], p: Point, margin: number): boolean => polygonContains(ring, p) || distToRing(ring, p) < margin;
function crosses(a: Point[], b: Point[]): boolean {
  return polygonContains(a, b[0]) || polygonContains(b, a[0]) || a.some((p, i) => b.some((q, j) => segSegT(p, a[(i + 1) % a.length], q, b[(j + 1) % b.length])));
}

function blocked(f: Flight, ring: Point[]): boolean {
  return crosses(f.outline, ring) || near(ring, f.foot, 0.35) || near(ring, f.head, 0.35);
}

function free(s: PlanStorey, f: Flight): boolean {
  return !s.hearths.some(h => blocked(f, h.outline)) && !s.stairs.some(t => blocked(f, t.outline) || blocked(t, f.outline)) && !s.doors.some(d => near(f.outline, d.at, 0.45 + d.width / 2));
}

const inside = (f: Flight, ring: Point[]): boolean => [f.foot, f.head, ...f.outline].every(p => polygonContains(ring, p)) && !ring.some((p, i) => f.outline.some((q, j) => segSegT(p, ring[(i + 1) % ring.length], q, f.outline[(j + 1) % f.outline.length])));

function overlaps(x: ReturnType<typeof bbox>, y: ReturnType<typeof bbox>): boolean {
  return x.minX < y.maxX && y.minX < x.maxX && x.minY < y.maxY && y.minY < x.maxY;
}

// A gallery can taper towards its facade. A flight placed against the
// straight partition instead may fit both landings yet cut the gallery in
// two. Identify the side serving adjoining rooms before placing any doors.
function gallerySide(outer: Point[], box: ReturnType<typeof obb>, storey: PlanStorey) {
  const across = (y: number) => add(box.c, scale(box.v, y));
  const sides = [-1, 1].filter(sign => {
    const inside = across(sign * (box.hv - 0.02));
    if (!polygonContains(outer, inside)) return false;
    const room = storey.rooms.find(r => polygonContains(r.outline, inside));
    if (!room || !['passage', 'landing', 'gallery'].includes(room.kind)) return false;
    const beyond = across(sign * (box.hv + 0.02));
    return storey.rooms.some(r => r !== room && polygonContains(r.outline, beyond));
  });
  return sides.length === 1 ? sides[0] : 0;
}

/** Fit one flight and both landings inside a room on each floor. Prefer normal
 * steps, then the steeper compact stairs used for a small tower in MU. */
function between(low: PlanStorey, high: PlanStorey, component: Shape, protectLow: boolean, protectHigh: boolean, descending: boolean): Flight | undefined {
  const spaces: Shape[] = [];
  const priority = new Map<Shape, number>();
  const publicRoom = (kind: string) => ['passage', 'landing', 'gallery', 'porch', 'gateway'].includes(kind);
  const entry = high.doors.find(d => d.front);
  const checked = low.checkedAccess || high.checkedAccess;
  const bounds = bbox(component.outer);
  const upper = high.rooms.map(room => ({ room, box: bbox(room.outline) })).filter(({ room, box }) => overlaps(bounds, box) && (!checked || !descending || cellarOrigin(room)));
  for (const a of low.rooms) {
    if (checked && !descending && sleeping(a)) continue;
    const lower = bbox(a.outline);
    for (const { room: b, box } of upper) {
      if (!overlaps(lower, box)) continue;
      try {
        const common = clip([shape(a.outline)], [shape(b.outline)], 'intersection');
        for (const part of common) {
          if (area(part) <= 2 || !has(component, inscribed(part.outer, [], 0.1, 0.6).c)) continue;
          spaces.push(part);
          // Descend from the shared distribution, or the entry room of a
          // compact house. The new cellar below can still adapt to the stairs.
          const above = publicRoom(b.kind) ? 4 : entry && high.rooms[entry.rooms[0]] === b ? 2 : 0;
          if (low.checkedAccess || high.checkedAccess) {
            const shared = (r: typeof a) => (publicRoom(r.kind) ? 4 : ['shop', 'hall'].includes(r.kind) ? 3 : descending && serviceCellar(r) ? 2 : 0);
            // Choose the shared room on the already accepted floor first.
            // A new floor can still put the landing on either side of its partition.
            const origin = descending ? b : a,
              target = descending ? a : b;
            priority.set(part, shared(origin) * 5 + shared(target));
          } else priority.set(part, descending ? above + Number(publicRoom(a.kind)) : Number(publicRoom(a.kind) && publicRoom(b.kind)));
        }
      } catch {
        // A numerically ambiguous contact is not a suitable stairwell.
        continue;
      }
    }
  }
  const clearance = Math.max(low.wall ?? OUTER_WALL, high.wall ?? OUTER_WALL);
  const arrival = descending ? low : high;
  const aisle = (arrival.partition ?? PARTITION) / 2 + 0.8;
  const candidates = spaces
    .sort((a, b) => priority.get(b)! - priority.get(a)! || area(b) - area(a))
    .slice(0, 32)
    .map(s => {
      const box = obb(s.outer);
      const gallery = arrival.checkedAccess ? gallerySide(s.outer, box, arrival) : 0;
      return { outer: s.outer, rank: priority.get(s)!, box, gallery, pole: inscribed(s.outer, [], 0.1, 2.5).c };
    });
  let best: Flight | undefined;
  let cost = Infinity;
  for (const rank of new Set(candidates.map(c => c.rank))) {
    for (const [length, width] of [
      [3, 1],
      [2.3, 0.95],
      [1.5, 0.75],
      [1.25, 0.72],
      [0.85, 0.65],
    ]) {
      for (const { outer, box, gallery, pole } of candidates.filter(c => c.rank === rank))
        for (const u of [box.u, perp(box.u)]) {
          if (length === 1.25 && !gallery) continue;
          const v = perp(u);
          const side = (u === box.u ? box.hv : box.hu) - clearance - width / 2 - 0.03;
          // A 60 cm walker needs space to turn on both landings even
          // after snapping to the native walker's 15 cm grid.
          const margin = low.checkedAccess || high.checkedAccess ? 0.9 : 0.7;
          const end = (u === box.u ? box.hu : box.hv) - clearance - length / 2 - margin;
          if (side < 0 || end < 0) continue;
          // Keep the side against a wall and try either corner first, with
          // the full landing left clear. Compact hatches retain more freedom.
          const positions = length >= 1.5 && (low.checkedAccess || high.checkedAccess) ? [-end, end, 0] : [0, -end, end];
          // When one edge is a thick facade and the other a partition,
          // keep the free aisle on the partition side. The same shaft can
          // then be approached from both directions on a later cellar.
          const sides = [-side, side];
          if (low.checkedAccess || high.checkedAccess) {
            const facade = (y: number) => distToRing(component.outer, add(box.c, scale(v, y)));
            sides.sort((a, b) => facade(a) - facade(b));
          }
          const centers = [...sides, 0].flatMap(y => positions.map(x => add(box.c, add(scale(u, x), scale(v, y)))));
          // On a rounded return the two corners of the bounding box are
          // outside the room. Try the innermost admissible line, sliding
          // along it to accommodate an asymmetric end wall.
          if (gallery && u === box.u) {
            const y = gallery * (box.hv - width / 2 - aisle);
            for (const x of [0, -0.15, 0.15, -0.3, 0.3]) centers.push(add(box.c, add(scale(u, x), scale(v, y))));
          }
          for (const c of [...centers, pole]) {
            if (gallery && gallery * dot(sub(c, box.c), box.v) + (u === box.u ? width : length) / 2 + aisle > box.hv + 1e-6) continue;
            const at = (i: number, j: number): Point => add(c, add(scale(u, (i * length) / 2), scale(v, (j * width) / 2)));
            const f = { outline: [at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], foot: sub(c, scale(u, length / 2 + 0.42)), head: add(c, scale(u, length / 2 + 0.42)) };
            if (!inside(f, outer) || [...f.outline, f.foot, f.head].some(p => distToRing(outer, p) < clearance) || !free(low, f) || !free(high, f)) continue;
            if ((low.checkedAccess || high.checkedAccess) && [f.foot, f.head].some(p => distToRing(outer, p) < clearance + 0.38)) continue;
            if ((protectLow && low.furniture?.some(item => blocked(f, item.outline))) || (protectHigh && high.furniture?.some(item => blocked(f, item.outline)))) continue;
            const lost = [low, high].reduce((n, s) => n + (s.furniture?.filter(item => blocked(f, item.outline)).length ?? 0), 0);
            if (!lost) return f;
            if (lost < cost) [best, cost] = [f, lost];
          }
        }
    }
    if (best && descending) return best;
  }
  return best;
}

/** An edited neighbour or a reroll must keep the original stair. If a replacement
 * partition cuts it, open the affected rooms into one MU zone on this floor only. */
export function reserve(s: PlanStorey, f: Flight): void {
  if (s.stairs.some(t => sameFlight(f, t))) return;
  if (!s.rooms.some(r => inside(f, r.outline))) {
    const bounds = bbox(f.outline);
    const touched = s.rooms.filter(r => polygonContains(r.outline, f.foot) || polygonContains(r.outline, f.head) || (overlaps(bbox(r.outline), bounds) && crosses(r.outline, f.outline)));
    if (touched.length > 1) {
      const zones = new Set(touched.map(r => r.zone).filter(z => z !== undefined));
      const zone = 1 + Math.max(0, ...s.rooms.map(r => r.zone ?? 0));
      for (const r of s.rooms) if (touched.includes(r) || (r.zone !== undefined && zones.has(r.zone))) r.zone = zone;
      s.doors = s.doors.filter(({ rooms: [a, b] }) => b === null || s.rooms[a].zone !== zone || s.rooms[b].zone !== zone);
    }
  }
  // A new draw might put a door directly across an existing stair. The
  // openings pass will find another passage along an unobstructed partition.
  s.doors = s.doors.filter(d => !near(f.outline, d.at, 0.12 + d.width / 2));
  s.hearths = s.hearths.filter(h => !blocked(f, h.outline));
  if (s.furniture) s.furniture = s.furniture.filter(item => !blocked(f, item.outline));
  s.stairs.push(structuredClone(f));
}

export function link(storeys: PlanStorey[], levels: Level[], footprints: Footprint[], warnings: string[], relink = new Set<number>(), offset = 0): void {
  const suggested = storeys.map(s => s.stairs);
  const saved = levels.map(l => !!(l.fixed || l.layout));
  // A stair serving only the implicit MU attic must not appear on the plan.
  storeys.forEach((s, i) => {
    if (!saved[i]) s.stairs = [];
  });
  // Connect the existing superstructure first, then reuse the stairwells
  // downwards from the street. Offset is the signed number of the first floor.
  const pairs = storeys.map((_, i) => i).slice(1);
  for (const i of [...pairs.filter(j => offset + j > 0), ...pairs.filter(j => offset + j <= 0).reverse()]) {
    // A cached pair is authoritative, even if a staircase was deliberately erased.
    if (saved[i - 1] && saved[i] && !relink.has(i)) continue;
    const a = storeys[i - 1],
      b = storeys[i];
    const descending = offset + i <= 0;
    if (a.wall === 0 || b.wall === 0 || !(descending ? a : b).rooms.length) continue;
    const fixedA = levels[i - 1].fixed,
      fixedB = levels[i].fixed;
    const common = (fixedB ? suggested[i] : suggested[i - 1]).filter(f => (fixedB ? suggested[i - 1] : suggested[i]).some(t => sameFlight(t, f)));
    const candidates = [...common];
    if (!fixedA && !fixedB) {
      if (descending) candidates.push(...b.stairs, ...a.stairs);
      else candidates.push(...a.stairs, ...b.stairs, ...suggested[i - 1], ...suggested[i]);
    } else if (!fixedA) candidates.push(...b.stairs);
    else if (!fixedB) candidates.push(...a.stairs);
    const [target, origin] = descending ? [i - 1, i] : [i, i - 1];
    for (const component of footprints[target].land) {
      let served = false;
      const connect = (f: Flight, native = false) => {
        for (const [s, fixed, protectedPlan] of [
          [a, fixedA, saved[i - 1]],
          [b, fixedB, saved[i]],
        ] as const) {
          if (fixed || s.stairs.some(t => sameFlight(t, f))) continue;
          if (native || protectedPlan) s.stairs.push(structuredClone(f));
          else reserve(s, f);
        }
        served = true;
      };
      for (const f of candidates) {
        const native = common.includes(f);
        if (descending && (a.checkedAccess || b.checkedAccess) && !b.rooms.some(r => cellarOrigin(r) && polygonContains(r.outline, f.head))) continue;
        // A suggested flight from upstairs must obey the same rule as a
        // newly fitted one. Preserve any existing shaft on the saved floor.
        if (!descending && saved[i - 1] && (a.checkedAccess || b.checkedAccess) && !a.stairs.some(t => sameFlight(f, t)) && a.rooms.some(r => sleeping(r) && polygonContains(r.outline, f.foot))) continue;
        // An inserted floor must carry both shafts of a multi-wing building
        // through to the next existing floor, even on a connected outline.
        const through = !descending && a.checkedAccess && !saved[i] && a.stairs.includes(f) && storeys[i + 1]?.stairs.some(t => sameFlight(f, t));
        if (served && !native && !through) continue;
        if (!has(component, f.head) || !has(component, f.foot) || !footprints[origin].land.some(s => has(s, f.foot) && has(s, f.head)) || !contained(f.outline, [component]) || !contained(f.outline, footprints[origin].land)) continue;
        if ([a, b].some(s => s.stairs.some(t => !sameFlight(f, t) && crosses(f.outline, t.outline)))) continue;
        // A shared native flight can belong to a discarded room or pass over
        // a terrace. Its matching position alone does not ensure a landing.
        if (native && (!a.rooms.some(r => polygonContains(r.outline, f.foot)) || !b.rooms.some(r => polygonContains(r.outline, f.head)))) continue;
        // A new draw adapts to the neighbour's existing flight. Never open
        // a partition or displace furniture in a saved room for a suggestion.
        const anchored = (saved[i - 1] && a.stairs.includes(f)) || (saved[i] && b.stairs.includes(f));
        if (!native && ![a, b].every((s, j) => s.stairs.some(t => sameFlight(t, f)) || (anchored && !saved[i - 1 + j]) || (free(s, f) && s.rooms.some(r => inside(f, r.outline)) && (!saved[i - 1 + j] || !s.furniture?.some(item => blocked(f, item.outline)))))) continue;
        connect(f, native);
      }
      if (!served && !fixedA && !fixedB) {
        const stairs = between(a, b, component, saved[i - 1], saved[i], descending);
        if (stairs) connect(stairs);
      }
      if (!served)
        warnings.push(
          levelNote(
            offset + i,
            fixedA || fixedB
              ? t('aucun escalier depuis le niveau inférieur ne convient au plan corrigé.', 'no stair from the floor below suits the edited plan.')
              : t('pas de place commune avec le niveau inférieur pour un escalier et ses paliers.', 'no room shared with the floor below for a stair and its landings.'),
          ),
        );
    }
  }
}

// Continue a turret's own shaft down through a storey which touches a
// gallery in plan but has no passable doorway to its main stair.
export function serveTurret(low: PlanStorey, high: PlanStorey, ring: Point[]) {
  const flight = high.stairs.find(f => inside(f, ring) && low.rooms.some(r => inside(f, r.outline)) && free(low, f)) ?? between(low, high, shape(ring), false, false, false);
  if (!flight) return false;
  reserve(low, flight);
  reserve(high, flight);
  return true;
}
