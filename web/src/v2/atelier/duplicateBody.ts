import { bbox, dot } from '../../gen/core/geom';
import { BOOL_GRID } from '../../gen/geo/bool';
import { alongWall } from '../interiors/walls';
import { t } from './catalogue';
import { localStorey, part } from './document';
import { isDoor, nearestWall, openingAt, withoutOpenings } from './editGeometry';
import { combine, has, valid, validateDesign } from './geometry';
import { contained, fits, footprint, ranges } from './planFootprint';
import { joinExtension } from './preserve';
import type { Design, Level, Part, PlanStorey, Point } from './types';

type Side = 'left' | 'right' | 'up' | 'down';

function copiedPlan(l: Level, index: number, source: Part, copy: Part, move: (p: Point) => Point, direction: (p: Point) => Point): PlanStorey | undefined {
  const plan = l.fixed ?? l.layout;
  if (!plan) return;
  const keep = ({ outline }: { outline: Point[] }) => contained(outline, [source]);
  const rooms = plan.rooms.filter(keep);
  const grounds = plan.grounds?.filter(keep);
  const fitting = plan.furniture?.filter(item => keep(item) && !['tread', 'landingslab', 'upperstep', 'lowerstep'].includes(item.kind));
  const wing: PlanStorey = {
    rooms,
    grounds,
    furniture: fitting,
    hearths: plan.hearths.filter(keep),
    doors: plan.doors.filter(d => rooms.includes(plan.rooms[d.rooms[0]]) && (d.rooms[1] === null ? index === 0 : rooms.includes(plan.rooms[d.rooms[1]]))),
    windows: plan.windows.filter(w => rooms.includes(plan.rooms[w.room])),
    stairs: [],
  };
  if (!fits(wing, [source])) return;

  const placed = localStorey(wing, move);
  if (!fits(placed, [copy])) return;
  const bodyOffset = footprint(l).bodies.length;
  const components = ranges(copy);
  placed.rooms = placed.rooms.map(room => ({
    ...room,
    body:
      bodyOffset +
      Math.max(
        0,
        components.findIndex(component => contained(room.outline, [component])),
      ),
  }));
  const oldToNew = (i: number) => plan.rooms.length + rooms.indexOf(plan.rooms[i]);
  placed.doors = placed.doors.map(d => ({ ...d, along: direction(d.along), rooms: [oldToNew(d.rooms[0]), d.rooms[1] === null ? null : oldToNew(d.rooms[1])], front: false }));
  placed.windows = placed.windows.map(w => ({ ...w, along: direction(w.along), room: oldToNew(w.room) }));

  const joined = structuredClone(plan);
  joinExtension(joined, placed);
  const walls = withoutOpenings(joined);
  // An exterior door can be copied only onto a wall that still faces outdoors.
  // When the two bodies touch, a source doorway can instead become a passage.
  for (const door of placed.doors) {
    if (door.rooms[1] !== null) continue;
    const target = nearestWall(walls, door.at, w => w.outer && Math.abs(dot(door.along, w.along)) > 0.98, 0.08);
    if (!target || Math.min(target.along, target.wall.length - target.along) < door.width / 2 - 0.02) continue;
    const outside = alongWall(target.wall, target.along, -0.02);
    if (l.parts.some(p => has(p, outside)) || has(copy, outside)) continue;
    const opening = openingAt(door, joined.rooms, target.wall, target.along);
    if (opening && isDoor(opening) && opening.rooms[0] >= plan.rooms.length) joined.doors.push(opening);
  }
  return joined;
}

/** Add a parallel or mirrored body to an editable design draft. */
export function duplicateBody(d: Design, index: number, id: string, side: Side, gap: number, mirror: boolean): string {
  const l = d.levels[index];
  const source = l?.parts.find(p => p.id === id);
  if (!source) throw Error(t('Sélectionnez un corps à dupliquer.', 'Select a body to duplicate.'));
  if (!Number.isFinite(gap) || gap < 0) throw Error(t('Saisissez un écart positif ou nul.', 'Enter a nonnegative gap.'));
  const { minX, minY, maxX, maxY } = bbox(source.outer);
  const horizontal = side === 'left' || side === 'right';
  const sign = side === 'left' || side === 'up' ? -1 : 1;
  const offset = sign * ((horizontal ? maxX - minX : maxY - minY) + Math.round(gap * BOOL_GRID) / BOOL_GRID);
  const direction = ({ x, y }: Point): Point => ({ x: mirror && horizontal ? -x : x, y: mirror && !horizontal ? -y : y });
  const move = ({ x, y }: Point): Point => ({ x: (mirror && horizontal ? minX + maxX - x : x) + (horizontal ? offset : 0), y: (mirror && !horizontal ? minY + maxY - y : y) + (horizontal ? 0 : offset) });
  const mapRing = (ring: Point[]): Point[] => {
    const moved = ring.map(move);
    return mirror ? moved.reverse() : moved;
  };
  const copy = part({ outer: mapRing(source.outer), holes: source.holes.map(mapRing) }, source);
  delete copy.roofGroup;
  if (mirror) copy.turn = -copy.turn;
  if (!valid(copy)) throw Error(t('Le corps dupliqué dépasse les limites du plan.', 'The duplicate exceeds the plan limits.'));
  if (combine([copy], l.parts, 'intersection').length) {
    throw Error(t('Le corps dupliqué recouvre un volume existant.', 'The duplicate overlaps an existing body.'));
  }

  let plan: PlanStorey | undefined;
  try {
    plan = copiedPlan(l, index, source, copy, move, direction);
    if (plan) {
      const proposed = { ...l, parts: [...l.parts, copy], ...(l.fixed ? { fixed: plan } : { layout: plan }) };
      validateDesign({ ...d, levels: d.levels.map((level, i) => (i === index ? proposed : level)) });
    }
  } catch {
    // When the old plan cannot be copied safely, the usual footprint extension
    // will generate only the rooms of the new body.
    plan = undefined;
  }
  l.parts.push(copy);
  if (plan) {
    if (l.fixed) l.fixed = plan;
    else l.layout = plan;
  }
  return copy.id;
}
