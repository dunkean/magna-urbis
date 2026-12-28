import { lerp, polygonArea } from '../../gen/core/geom';
import { distToSeg, segSegT } from '../../gen/geo/poly';
import { locate, lpoly, segCrossesRing, splitByChord } from '../../gen/geo/split';
import { PARTITION } from '../interiors/contract';
import { editPlan, redraw } from './edit';
import { delta, dot, items, normalOf, overlaps, shapeOf, span, step } from './editGeometry';
import { has, valid } from './geometry';
import type { InteriorPlan, Point } from './types';

type LooseWall = { a: Point; b: Point };
type Route = { points: Point[]; walls: LooseWall[] };

// Account for independent millimetre rounding of wall endpoints and room outlines on save.
const JOIN = 0.002;

function boundaryPoint(outline: Point[], at: Point): Point | undefined {
  const { edge, t, d } = locate(outline, at);
  if (edge < 0 || d > JOIN) return;
  return lerp(outline[edge], outline[(edge + 1) % outline.length], t);
}

function snapEndpoint(at: Point, outline: Point[], walls: LooseWall[]): Point {
  const boundary = boundaryPoint(outline, at);
  if (boundary) return boundary;
  for (const { a, b } of walls) {
    if (span(a, at) <= JOIN) return a;
    if (span(b, at) <= JOIN) return b;
    if (distToSeg(at, a, b) <= JOIN) {
      const axis = delta(b, a);
      return step(a, axis, dot(delta(at, a), axis) / dot(axis, axis));
    }
  }
  return at;
}

function conflicts({ a, b }: LooseWall, wall: LooseWall): boolean {
  const length = span(a, b);
  const hit = segSegT(a, b, wall.a, wall.b);
  if (hit && Math.min(hit.t, 1 - hit.t) * length > JOIN) return true;
  const axis = step({ x: 0, y: 0 }, delta(b, a), 1 / length);
  const from = delta(wall.a, a);
  const to = delta(wall.b, a);
  const normal = normalOf(axis);
  if (Math.max(Math.abs(dot(from, normal)), Math.abs(dot(to, normal))) > JOIN) return false;
  const s = dot(from, axis);
  const t = dot(to, axis);
  return Math.min(length, Math.max(s, t)) - Math.max(0, Math.min(s, t)) > JOIN;
}

function cutAt(wall: LooseWall, a: Point, b: Point): LooseWall[] {
  const joints = [a, b].filter(p => span(wall.a, p) > JOIN && span(wall.b, p) > JOIN && distToSeg(p, wall.a, wall.b) <= JOIN);
  if (!joints.length) return [wall];
  joints.sort((p, q) => span(wall.a, p) - span(wall.a, q));
  const points = [wall.a, ...joints, wall.b];
  return points.slice(1).map((p, i) => ({ a: points[i], b: p }));
}

const pointKey = ({ x, y }: Point): string => `${x},${y}`;

function completedRun(outline: Point[], walls: LooseWall[], a: Point, b: Point): Route | undefined {
  const neighbours = new Map<string, { at: Point; wall: LooseWall }[]>();
  const connect = (from: Point, to: Point, wall: LooseWall): void => {
    const key = pointKey(from);
    const links = neighbours.get(key);
    if (links) links.push({ at: to, wall });
    else neighbours.set(key, [{ at: to, wall }]);
  };
  const shape = shapeOf(outline);
  for (const wall of walls) {
    if (!has(shape, lerp(wall.a, wall.b, 0.5))) continue;
    connect(wall.a, wall.b, wall);
    connect(wall.b, wall.a, wall);
  }

  function toBoundary(start: Point, avoid: Point[]): Route | undefined {
    const seen = new Set(avoid.map(pointKey));
    seen.add(pointKey(start));
    const queue: Route[] = [{ points: [start], walls: [] }];
    for (let i = 0; i < queue.length; i++) {
      const route = queue[i];
      const end = route.points[route.points.length - 1];
      const boundary = boundaryPoint(outline, end);
      if (boundary) {
        route.points[route.points.length - 1] = boundary;
        return route;
      }
      for (const { at, wall } of neighbours.get(pointKey(end)) ?? []) {
        const key = pointKey(at);
        if (seen.has(key)) continue;
        seen.add(key);
        queue.push({ points: [...route.points, at], walls: [...route.walls, wall] });
      }
    }
  }

  const from = toBoundary(a, [b]);
  const to = from && toBoundary(b, from.points);
  if (from && to) return { points: [...from.points.reverse(), ...to.points], walls: [...from.walls, ...to.walls] };
  const opposite = toBoundary(b, [a]);
  const other = opposite && toBoundary(a, opposite.points);
  if (opposite && other) return { points: [...other.points.reverse(), ...opposite.points], walls: [...other.walls, ...opposite.walls] };
}

function segmentDistance(a: Point, b: Point, c: Point, d: Point): number {
  if (segSegT(a, b, c, d)) return 0;
  return Math.min(distToSeg(a, c, d), distToSeg(b, c, d), distToSeg(c, a, b), distToSeg(d, a, b));
}

/** Record an open wall or promote a completed wall run to a shared room boundary. */
export function drawWall(plan: InteriorPlan, level: number, existing: LooseWall[], from: Point, to: Point, french: boolean): { plan: InteriorPlan; walls: LooseWall[] } {
  const refuse = (en: string, fr: string): never => {
    throw new Error(french ? fr : en);
  };
  if (![from.x, from.y, to.x, to.y].every(value => Number.isFinite(value) && Math.abs(value) <= 10_000)) refuse('Use points on the plan.', 'Choisissez des points du plan.');
  const storey = plan.storeys[level];
  if (!storey || storey.wall === 0) return refuse('Generate an enclosed plan for this storey first.', 'Générez d’abord un plan fermé pour ce niveau.');
  const middle = lerp(from, to, 0.5);
  const target = storey.rooms.findIndex(room => has(shapeOf(room.outline), middle));
  if (target < 0) return refuse('Keep the wall inside one room.', 'Gardez le mur à l’intérieur d’une seule pièce.');
  const room = storey.rooms[target];
  const outline = room.outline;
  const a = snapEndpoint(from, outline, existing);
  const b = snapEndpoint(to, outline, existing);
  const length = span(a, b);
  if (length < 0.1) refuse('Draw a wall at least 0.1 m long.', 'Tracez un mur d’au moins 0,1 m.');
  const shape = shapeOf(outline);
  if (![a, b].every(p => has(shape, p) || boundaryPoint(outline, p)) || !has(shape, lerp(a, b, 0.5)) || segCrossesRing(outline, a, b, JOIN / length)) {
    refuse('Keep the wall inside one room.', 'Gardez le mur à l’intérieur d’une seule pièce.');
  }
  const segment = { a, b };
  if (existing.some(wall => conflicts(segment, wall))) refuse('End the new wall at the existing wall to join it.', 'Terminez le nouveau mur sur le mur existant pour les relier.');
  const halfWidth = PARTITION / 2;
  if (items(storey).some(item => segmentDistance(a, b, step(item.at, item.along, -item.width / 2), step(item.at, item.along, item.width / 2)) < halfWidth + 0.02)) {
    refuse('The partition meets an opening. Move the opening first.', 'La cloison rejoint une ouverture. Déplacez d’abord l’ouverture.');
  }
  const normal = normalOf(step({ x: 0, y: 0 }, delta(b, a), 1 / length));
  const wallArea = [step(a, normal, -halfWidth), step(b, normal, -halfWidth), step(b, normal, halfWidth), step(a, normal, halfWidth)];
  const fittings = [...storey.stairs, ...storey.hearths, ...(storey.furniture ?? [])];
  if (fittings.some(item => overlaps(wallArea, item.outline))) refuse('The partition crosses a stair or fitting. Move it first.', 'La cloison traverse un escalier ou du mobilier. Déplacez-le d’abord.');

  const pieces = existing.flatMap(wall => cutAt(wall, a, b));
  const run = completedRun(outline, pieces, a, b);
  if (!run) return { plan, walls: [...pieces, segment] };
  const walls = pieces.filter(wall => !run.walls.includes(wall));
  if (run.points.length === 2 && length >= 0.12) {
    // Both probes lie on the chord, strictly inside the intended room.
    return { plan: editPlan(plan, level, 'split', lerp(a, b, 0.01 / length), lerp(a, b, 1 - 0.01 / length), { french, room: room.kind, furniture: 'bench', angle: 0, width: 0 }), walls };
  }

  const positive = polygonArea(outline) >= 0 ? outline : outline.slice().reverse();
  const split = splitByChord(lpoly(positive, 0), run.points, 1, JOIN);
  if (!split || split.some(({ pts }) => polygonArea(pts) < 0.35 || !valid(shapeOf(pts)))) {
    return refuse('The partition must divide the room into two usable spaces.', 'La cloison doit diviser la pièce en deux espaces utilisables.');
  }
  const rooms = storey.rooms.slice();
  rooms[target] = { ...room, outline: split[0].pts };
  rooms.push({ ...room, outline: split[1].pts, zone: undefined });
  const storeys = plan.storeys.slice();
  storeys[level] = redraw(storey, rooms, refuse);
  return { plan: { ...plan, storeys }, walls };
}
