import { distToRing } from '../../gen/geo/poly';
import { accessGraph } from './accessGraph';
import { near, serveTurret } from './planStairs';
import { polygonContains } from '../../gen/core/geom';
import { Rng } from '../../gen/core/rng';
import { alongWall, wallsOf } from '../interiors/walls';
import { redraw } from './edit';
import { roomSides } from './editGeometry';
import { area, valid } from './geometry';
import { indoorCubicle, sanitation } from './lodgingServices';
import { clip, shape } from './planFootprint';
import { incoming } from './planOpenings';
import { doorCandidates } from './pilotThreshold';
import { openWorkshop } from './pilotRoles';
import type { PlanStorey } from './types';

// A hall with multiple thresholds must still serve every tower. Cut bays
// from the facade, retaining the hall's index and every existing threshold.
// Reuse the editor's wall, stair and doorway checks for each candidate.
function bay(s: PlanStorey, service: boolean, rng: Rng, curved = false, compact = false): PlanStorey | undefined {
  const edges = wallsOf(s)
    .flatMap(w => {
      if (!w.outer || w.loose || w.length < (curved ? .7 : service ? 2.3 : 4.2)) return [];
      const host = s.rooms.findIndex(
        r =>
          (['hall', 'landing', 'gallery', 'tower', 'passage'].includes(r.kind) ||
            (service && openWorkshop(r) && r.area >= 32)) &&
          r.zone === undefined && (!curved || !r.purpose || r.kind === 'landing' || openWorkshop(r)) &&
          r.area >= (service ? 15 : 32) &&
          polygonContains(r.outline, alongWall(w, w.length / 2, 0.08)),
      );
      return host < 0 ? [] : [{ host, w, rank: s.rooms[host].area + rng.range(0, 8) }];
    })
    .sort((a, b) => b.rank - a.rank);
  for (const { host, w } of edges.slice(0, 12)) {
    const r = s.rooms[host];
    const width = compact ? 2.02 : service ? 1.95 : Math.min(w.length, Math.max(3.9, Math.min(w.length / 2, 5.8)));
    const depth = compact ? 1.37 : service ? 2.35 : Math.min(5, Math.max(3.8, Math.sqrt(r.area) * 0.38));
    const gap = w.length - width;
    const offsets = rng.chance(0.5) ? [0, gap] : [gap, 0];
    for (const start of curved ? [gap/2] : [...new Set([...offsets, gap * 0.5])]) {
      let cell = shape(
        [
          [start, 0],
          [start + width, 0],
          [start + width, depth],
          [start, depth],
        ].map(([x, y]) => alongWall(w, x, y)),
      );
      // In a round gallery a cubicle can straddle two short exterior
      // facets. Clip the outside edge, keeping a straight internal door.
      if (curved) {
        const cells = clip([shape(r.outline)], [cell], 'intersection');
        if (cells.length !== 1 || cells[0].holes.length || !valid(cells[0]) || area(cells[0]) < (compact ? 2.45 : 3.5)) continue;
        cell=cells[0];
      }
      if (s.stairs.some(f => [f.head, f.foot, ...f.outline].some(p => near(cell.outer, p, 1.05)))) continue;
      if (s.doors.some(d => near(cell.outer, d.at, d.width / 2 + 1.05))) continue;
      try {
        const rest = clip([shape(r.outline)], [cell], 'difference');
        if (
          rest.length !== 1 ||
          rest[0].holes.length ||
          !valid(rest[0]) ||
          area(rest[0]) < (service ? 11 : 21) ||
          Math.abs(area(shape(r.outline)) - area(rest[0]) - area(cell)) > 0.001
        )
          continue;
        const rooms = s.rooms.slice(),
          index = rooms.length;
        rooms[host] = { ...r, outline: rest[0].outer };
        rooms.push({ kind: service ? 'privy' : 'chamber', body: r.body, outline: cell.outer, area: area(cell) });
        const trial = redraw(s, rooms, () => {
          throw Error('occupied');
        });
        if (trial.doors.some(d => d.rooms.includes(index))) continue;
        const walls = wallsOf(trial);
        for (const wall of walls.filter(w => !w.outer).sort((a, b) => b.length - a.length)) {
          const sides = roomSides(trial.rooms, wall);
          if (!sides.includes(index) || !sides.includes(host)) continue;
          const door = doorCandidates(trial, wall, undefined, walls)[0];
          if (!door) continue;
          // Prefer the face opening on the hall, never the blind sliver
          // between a side jamb and the thick exterior of the donjon.
          const hall = trial.rooms[host].outline;
          if (
            ![-1, 1].some(sign => {
              const p = { x: door.at.x + sign * wall.inward.x * 1.25, y: door.at.y + sign * wall.inward.y * 1.25 };
              return polygonContains(hall, p) && distToRing(hall, p) > 0.75;
            })
          )
            continue;
          trial.doors.push(door);
          if (trial.rooms[host].kind === 'tower') trial.rooms[host].kind = 'gallery';
          return trial;
        }
      } catch {
        /* The partition would cut a threshold, hearth or stair. */
      }
    }
  }
}

export function sanitaryBay(s:PlanStorey) {
  const bare = {...s,windows:[]}, rng = new Rng('service/'+s.rooms.length);
  return bay(bare, true, rng, true) ?? bay(bare, true, rng, true, true);
}

export function reserveQuarters(storeys: PlanStorey[], ground: number, saved: (PlanStorey | undefined)[], seed: number, upperSanitation = false) {
  const rng = new Rng('quarters/' + seed);
  for (let i = ground; i < storeys.length; i++) {
    const s = storeys[i];
    if (saved[i] || s.furniture?.length) continue;
    s.windows = [];
    if (i > ground && !saved[i - 1]) {
      const graph = accessGraph(storeys, ground)[i];
      for (const [j, r] of s.rooms.entries()) {
        if (r.kind !== 'tower' || graph[j].reachable) continue;
        serveTurret(storeys[i - 1], s, r.outline);
      }
    }
    // A tower served from the keep can host a private apartment. A sentry
    // post with a vertical flight or a gate must remain a shared route.
    for (const [j, r] of s.rooms.entries()) {
      if (r.kind !== 'tower' || r.area < 10 || s.stairs.some(f => polygonContains(r.outline, f.foot) || polygonContains(r.outline, f.head)))
        continue;
      const doors = s.doors.filter(d => d.rooms.includes(j));
      if (doors.length === 1 && doors[0].rooms[1] !== null) r.kind = i === ground ? 'store' : 'chamber';
    }
    const largest = Math.max(0, ...s.rooms.map(r => r.area));
    const count = Math.min(i === ground ? 2 : 4, Math.floor(largest / (i === ground ? 95 : 41)));
    for (let n = 0; n < count; n++) {
      const split = bay(storeys[i], false, rng);
      if (!split) break;
      storeys[i] = split;
    }
  }
  // An additional facility upstairs depends on the habitat.
  let served = storeys.some(s => s.rooms.some(r => r.kind === 'privy'));
  for (let i = ground; i < storeys.length && (i === ground || upperSanitation); i++) {
    const s = storeys[i];
    if (saved[i] || s.furniture?.length || s.rooms.some(r => r.kind === 'privy')) continue;
    if (served && (i === ground || s.rooms.length < 5)) continue;
    const landings = incoming(storeys, i, ground);
    const split = bay(s, true, rng) ?? indoorCubicle(s, landings) ?? sanitation(s, i === ground ? undefined : landings, true);
    if (!split) continue;
    storeys[i] = split;
    if (served || i > ground) break;
    served = true;
  }
}
