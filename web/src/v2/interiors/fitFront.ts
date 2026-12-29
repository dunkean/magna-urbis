import type { InteriorCard, InteriorPlan } from './contract';
import { alongWall, wallsOf } from './walls';

/** The planner samples a wall at intervals, leaving up to a decimetre between the chosen point and the leaf.
 * Keep the room, the wall and the free jambs. Only move a doorway into clear space on that same wall. */
export function fitFront(plan: InteriorPlan, { entrance, facadeWidth }: InteriorCard): InteriorPlan {
  const storey = plan.storeys[0];
  if (!facadeWidth || !storey) return plan;
  const wall = wallsOf(storey).find(w => w.outer && w.openings.some(o => o.door?.front));
  const opening = wall?.openings.find(o => o.door?.front);
  if (!wall || !opening?.door) return plan;
  const { along, inward, a } = wall,
    x = entrance.x - a.x,
    y = entrance.y - a.y;
  if (Math.abs(x * inward.x + y * inward.y) > 0.15) return plan;
  const centre = x * along.x + y * along.y;
  let left = 0.12,
    right = wall.length - 0.12;
  for (const other of wall.openings) {
    if (other === opening) continue;
    if (other.from < opening.from) left = Math.max(left, other.to + 0.1);
    else right = Math.min(right, other.from - 0.1);
  }
  // Preserve the clear approach to stairs and solid fittings.
  for (const item of [...storey.stairs, ...storey.hearths, ...(storey.furniture ?? [])]) {
    const points = item.outline.map(p => ({ s: (p.x - a.x) * along.x + (p.y - a.y) * along.y, depth: (p.x - a.x) * inward.x + (p.y - a.y) * inward.y }));
    if (points.every(p => p.depth > wall.thick + 0.6) || points.every(p => p.depth < 0)) continue;
    const min = Math.min(...points.map(p => p.s)),
      max = Math.max(...points.map(p => p.s));
    if (max <= opening.from + 0.1) left = Math.max(left, max);
    else if (min >= opening.to - 0.1) right = Math.min(right, min);
    else if (min < opening.to && max > opening.from) return plan;
  }
  const width = Math.min(facadeWidth, opening.door.width, right - left);
  if (width < 0.72) return plan;
  const at = Math.max(left + width / 2, Math.min(right - width / 2, centre));
  if (Math.abs(at - centre) > Math.abs((opening.from + opening.to) / 2 - centre)) return plan;
  opening.door.at = alongWall(wall, at);
  opening.door.width = width;
  return plan;
}
