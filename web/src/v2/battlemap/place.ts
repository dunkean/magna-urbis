/**
 * What stands in the frame of a battlemap sent to an image model, in map metres: the coloured key (layer.ts) and the
 * sentences of the prompt (facts.ts) are both drawn from it, so they never disagree. Plain data, read by placeOf.ts.
 */
import type { Point, Shape } from '../../../../rust/bridge/urban';
import type { InteriorPlan } from '../interiors/contract';
import type { Frame } from './scene';

export interface PlacedWall {
  path: Point[];
  /** Unit vector from the wall to the country outside. */
  outside: Point;
  material: string;
  style: string;
  /** Crenellated, with a walk between its two parapets. */
  toothed: boolean;
  height: number;
  width: number;
}
export interface PlacedTower {
  shape: Shape;
  at: Point;
  round: boolean;
  /** Under a pointed roof; otherwise its platform is open to the sky. */
  roofed: boolean;
  height: number;
}
export interface PlacedGate {
  /** Its cover; none: an open platform behind a parapet, as city3d/walls.ts builds it. */
  roof?: 'wooden' | 'tiled';
  shape: Shape;
  at: Point;
  kind: string;
  height: number;
  passage: number;
}
export interface PlacedDitch {
  shapes: Shape[];
  wet: boolean;
  width?: number;
  depth?: number;
  outside: Point;
}
export interface PlacedWay {
  path: Point[];
  width: number;
  /** 0 and 1 are the main streets; a country road counts as a main one. */
  rank: number;
}
export interface PlacedHouse {
  id: string;
  shapes: Shape[];
  /** Its use in English: `Smithy`, `Inn`. */
  name: string;
  role: string;
  floors: number;
  eave: number;
  ridge: number;
  cover?: string;
  /** Its floor plan when the picture shows it without its roof; `shapes` then holds only the parts that keep theirs. */
  plan?: InteriorPlan;
}
export interface Place {
  frame: Frame;
  /** Family of the culture (services.json), for the furniture. */
  family: string;
  culture?: string;
  walls: PlacedWall[];
  towers: PlacedTower[];
  gates: PlacedGate[];
  ditches: PlacedDitch[];
  bridges: PlacedWay[];
  streets: PlacedWay[];
  rivers: PlacedWay[];
  /** Sea, lakes and canals. */
  waters: Shape[];
  houses: PlacedHouse[];
  crowns: [number, number, number][];
  fences: { points: Point[]; closed: boolean }[];
}

export const inside = ({ x0, y0, width, height }: Frame, { x, y }: Point): boolean => x >= x0 && x <= x0 + width && y >= y0 && y <= y0 + height;
export const centre = (ring: readonly Point[]): Point => ({ x: ring.reduce((s, p) => s + p.x, 0) / ring.length, y: ring.reduce((s, p) => s + p.y, 0) / ring.length });
export const lengthOf = (path: readonly Point[]): number => path.reduce((s, p, i) => (i ? s + Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y) : 0), 0);
/** The point at a share of the length of a line. */
export function along(path: readonly Point[], share: number): Point {
  let left = lengthOf(path) * share;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]],
      l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l >= left && l > 0) return { x: a.x + ((b.x - a.x) * left) / l, y: a.y + ((b.y - a.y) * left) / l };
    left -= l;
  }
  return path[path.length - 1];
}
/** Where a point is in the picture: percent of the width from the left, then of the height from the top. */
export const spot = (frame: Frame, p: Point): string => `(${Math.round(((p.x - frame.x0) / frame.width) * 100)}%, ${Math.round(((p.y - frame.y0) / frame.height) * 100)}%)`;
