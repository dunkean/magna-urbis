import { add, bbox, norm, perp, polygonContains, scale } from '../../gen/core/geom';
import { convexHull } from '../../gen/geo/poly';
import { disk, ribbon } from '../../gen/geo/offset';
import type { PlanDoor, PlanStorey, Point } from '../interiors/contract';
import { has } from './geometry';
import { clip, shape } from './planFootprint';

const radius = 0.35; // A pedestrian needs 70 cm between walls.
const capRadius = radius / Math.cos(Math.PI / 16) + 0.001; // Overlap the strips by at least 1 mm.

/** The opening axis can run either way. Find the outside using the owning room. */
function threshold(s: PlanStorey, { rooms: [index, other], at, along }: PlanDoor): Point | undefined {
  const room = s.rooms[index];
  if (!room || other !== null) return;
  const normal = perp(norm(along));
  const probe = (d: number) => add(at, scale(normal, d));
  const sign = polygonContains(room.outline, probe(-0.01)) ? 1 : -1;
  if (!polygonContains(room.outline, probe(-sign * 0.01))) return;
  const outside = probe(sign * 0.01);
  if (s.rooms.some(r => polygonContains(r.outline, outside))) return;
  return probe(sign * (radius + 0.01));
}

/** Index 0 is the street. Other components require a real, accessible
 * passage with a door into that court. A pinched threshold gets no index. */
export type Outdoor = (door: PlanDoor) => number;
export function outdoorAreas(s: PlanStorey): (door: PlanDoor, layout?: PlanStorey) => number {
  const blocked = () => -1;
  if (!s.rooms.length) return blocked;
  try {
    const { minX, minY, maxX, maxY } = bbox(s.rooms.flatMap(r => r.outline));
    const frame = shape([
      { x: minX - 2, y: minY - 2 },
      { x: maxX + 2, y: minY - 2 },
      { x: maxX + 2, y: maxY + 2 },
      { x: minX - 2, y: maxY + 2 },
    ]);
    // Rust can return -2 and -1.9999999999999991 for the same seam.
    // Keep sub-millimetre intersections where a diagonal meets a facade.
    const round = (v: number) => Math.round(v * 1e6) / 1e6;
    const free = clip(
      [frame],
      s.rooms.map(r => shape(r.outline.map(p => ({ x: round(p.x), y: round(p.y) })))),
      'difference',
    );
    // Erode the free space by the pedestrian radius. Circumscribed caps seal
    // diagonal pinches at corners, including those of islands inside the court.
    const margins = free.flatMap(p => [p.outer, ...p.holes].flatMap(ring => ring.flatMap((p, i) => [shape(ribbon([p, ring[(i + 1) % ring.length]], 2 * radius)), shape(disk(p, capRadius, 16))])));
    let areas;
    try {
      areas = clip(free, margins, 'difference');
    } catch {
      // Tangencies between round huts can leave coincident sweep events.
      // Snap only the clearance masks, preserving the actual wall edges.
      const snap = margins.map(m => shape(m.outer.map(p => ({ x: round(p.x), y: round(p.y) }))));
      try {
        areas = clip(free, snap, 'difference');
      } catch {
        // Partition cuts on curved façades can leave nearly coincident
        // strips. A single convex capsule per segment removes those seams.
        // Circumscribed end caps keep at least the requested clearance.
        const capsules = free.flatMap(p =>
          [p.outer, ...p.holes].flatMap(ring => {
            const caps = ring.map(v => disk(v, capRadius, 16));
            return caps.map((cap, i) => shape(convexHull([...cap, ...caps[(i + 1) % caps.length]])));
          }),
        );
        areas = clip(free, capsules, 'difference');
      }
    }
    const street = areas.findIndex(a => has(a, { x: minX - 1, y: minY - 1 }));
    if (street < 0) return blocked;
    [areas[0], areas[street]] = [areas[street], areas[0]];
    return (door, layout = s) => {
      const point = threshold(layout, door);
      return point ? areas.findIndex(p => has(p, point)) : -1;
    };
  } catch {
    // A failed polygon operation cannot establish public access.
    return blocked;
  }
}
