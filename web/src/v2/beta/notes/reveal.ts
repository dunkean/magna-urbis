/** The explored country as geometry: what a session has shown, its torn edge, and the party's way along the roads. */
import type { Vec2 } from '../../../gen/types';
import type { PlayersMap, Reveal } from '../../gameNotes';

export const lastSession = (players: PlayersMap | undefined): number => Math.max(1, players?.session ?? 1, ...(players?.reveals ?? []).map(reveal => reveal.session));
export const revealsUpTo = (players: PlayersMap | undefined, session = Infinity): Reveal[] => (players?.reveals ?? []).filter(reveal => reveal.session <= session);
/** Where the party stands at the end of a session. */
export const partyAt = (players: PlayersMap | undefined, session = Infinity): Vec2 | undefined =>
  revealsUpTo(players, session)
    .filter(reveal => reveal.party)
    .at(-1)
    ?.path.at(-1);

function distanceTo(path: readonly Vec2[], p: Vec2): number {
  let best = Math.hypot(path[0].x - p.x, path[0].y - p.y);
  for (let i = 1; i < path.length; i++) best = Math.min(best, onSegment(p, path[i - 1], path[i]).distance);
  return best;
}
function onSegment(p: Vec2, a: Vec2, b: Vec2): { point: Vec2; distance: number } {
  const dx = b.x - a.x,
    dy = b.y - a.y,
    t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))),
    point = { x: a.x + t * dx, y: a.y + t * dy };
  return { point, distance: Math.hypot(point.x - p.x, point.y - p.y) };
}
export const isRevealed = (reveals: readonly Reveal[], p: Vec2): boolean => reveals.some(reveal => distanceTo(reveal.path, p) <= reveal.radius);

/** A drawn path without the points that add nothing at this radius. */
export function thinPath(path: readonly Vec2[], radius: number): Vec2[] {
  const step = radius * 0.12,
    out = path.slice(0, 1);
  for (const p of path.slice(1, -1)) if (Math.hypot(p.x - out.at(-1)!.x, p.y - out.at(-1)!.y) >= step) out.push(p);
  if (path.length > 1) out.push(path.at(-1)!);
  return out.map(p => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 }));
}

export interface Pen {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
}
const SIDES = 26,
  SPACING = 0.6;
/** Between 0 and 1, always the same for the same three numbers. */
const chance = (a: number, b: number, c: number): number => {
  const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return v - Math.floor(v);
};
/** One torn round of paper, never wider than its radius by more than a hair. */
function round(pen: Pen, at: Vec2, radius: number): void {
  for (let i = 0; i < SIDES; i++) {
    const angle = (2 * Math.PI * i) / SIDES,
      r = radius * (0.9 + 0.1 * chance(at.x, at.y, i));
    pen[i ? 'lineTo' : 'moveTo'](at.x + r * Math.cos(angle), at.y + r * Math.sin(angle));
  }
  pen.closePath();
}
/** Traces the ground a reveal shows, in map metres: torn rounds along its path, close enough to touch. */
export function traceReveal(pen: Pen, { path, radius }: Pick<Reveal, 'path' | 'radius'>): void {
  round(pen, path[0], radius);
  let left = radius * SPACING;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      length = Math.hypot(b.x - a.x, b.y - a.y);
    let at = left;
    for (; at <= length; at += radius * SPACING) round(pen, { x: a.x + ((b.x - a.x) * at) / length, y: a.y + ((b.y - a.y) * at) / length }, radius);
    left = at - length;
  }
  if (path.length > 1) round(pen, path.at(-1)!, radius);
}

/** A place on a road: which one, and how far along (segment index and the point on it). */
export interface OnRoad {
  road: number;
  segment: number;
  point: Vec2;
}
export function nearestRoad(roads: readonly { path: readonly Vec2[] }[], p: Vec2, reach: number): OnRoad | undefined {
  let best: OnRoad | undefined,
    distance = reach;
  roads.forEach(({ path }, road) => {
    for (let i = 1; i < path.length; i++) {
      const near = onSegment(p, path[i - 1], path[i]);
      if (near.distance < distance) [distance, best] = [near.distance, { road, segment: i, point: near.point }];
    }
  });
  return best;
}
/** The way from one place to the next: along the road when both stand on the same one, else straight. */
export function wayAlong(roads: readonly { path: readonly Vec2[] }[], from: OnRoad | undefined, to: OnRoad): Vec2[] {
  if (!from || from.road !== to.road || from.segment === to.segment) return [to.point];
  const { path } = roads[to.road],
    ahead = to.segment > from.segment,
    between = path.slice(Math.min(from.segment, to.segment), Math.max(from.segment, to.segment));
  return [...(ahead ? between : [...between].reverse()), to.point];
}

/** A first radius that reads at the size of the map. */
export const usualRadius = (mapSize: number): number => Math.max(30, Math.round(mapSize / 25 / 10) * 10);
export const radiusRange = (mapSize: number): [number, number] => [Math.max(10, mapSize / 400), mapSize / 4];
