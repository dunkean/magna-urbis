/** Raises the boundaries of the yards: one run on its stations, what stands on its wall, and its gates. Called by city3d/yards.ts for
 * the houses in view and by craftedBoundaries.ts, with every pale and strand, for those next to the camera. */
import type { YardWall } from '../boundaryWalls';
import { FENCES, type Paint } from './fenceForms';
import { buildGate } from './gates';
import type { Base, FenceMake } from './fences';
import { HEDGES } from './hedgeForms';
import { legOf, lightLeg, type LegEnd, type PutFace } from './leg';
import { slabs, TOPS, wallDress } from './wallForms';

/** The make of a boundary that names none: drawn by hand, imported, or fixed by the engine. */
const PLAIN: Record<Base, string> = { wall: 'wall', hedge: 'hedge', fence: 'boards' };
export const plainMake = (material: Base, woven = false): string => (woven ? 'wattle' : PLAIN[material]);

export interface RaisedRun {
  make: FenceMake;
  points: readonly LegEnd[];
  closed: boolean;
  /** A gate stands at its first or last point, with its own posts. */
  gated: readonly [boolean, boolean];
  height: number;
  paint: Paint;
  wall?: YardWall;
  /** The wall top under what it carries: level stretches, `z` absolute. */
  tops?: readonly (readonly LegEnd[])[];
  coping: number;
}
export interface RaisedGate {
  make: FenceMake;
  a: LegEnd;
  b: LegEnd;
  height: number;
  paint: Paint;
  /** What a masonry gate is built of, and its roof. */
  wall: string;
  cover: string;
  piers: boolean;
}

export function raiseRun(run: RaisedRun, fine: boolean, put: PutFace): void {
  const { make, points, closed, gated, height, paint, wall } = run;
  if (make.form === 'wall') {
    if (!wall || !(make.top || make.piers || make.pierced)) return;
    for (const top of run.tops ?? [])
      for (let j = 1; j < top.length; j++) {
        const whole = legOf(top[j - 1], top[j], put),
          leg = whole && !fine ? lightLeg(whole) : whole,
          starts = j === 1,
          ends = j === top.length - 1;
        if (!leg) continue;
        if (make.top) TOPS[make.top]({ leg, wall, make, paint, coping: run.coping, fine, starts, ends });
        const foot = (p: LegEnd): LegEnd => ({ ...p, z: p.z! - height });
        const face = fine || make.piers ? legOf(foot(top[j - 1]), foot(top[j]), put) : undefined;
        if (face) wallDress(face, wall, fine ? make : { ...make, pierced: undefined }, paint, height);
      }
    return;
  }
  for (let j = 1; j < points.length; j++) {
    const a = points[j - 1],
      b = points[j],
      whole = legOf(a, b, put),
      leg = whole && !fine ? lightLeg(whole) : whole;
    if (!leg) continue;
    if (make.form === 'slabs') {
      slabs(leg, make, height, paint, fine);
      continue;
    }
    const work = { leg, make, height, paint, fine, starts: j === 1 && !closed && !gated[0], ends: j === points.length - 1 && !closed && !gated[1], gated: j === 1 && !closed && gated[0] };
    const fence = FENCES[make.form];
    if (fence) fence(work);
    else HEDGES[make.form](work, { x: a.x, y: a.y, dx: (b.x - a.x) / leg.len, dy: (b.y - a.y) / leg.len });
  }
}
export function raiseGate(gate: RaisedGate, fine: boolean, put: PutFace): void {
  const { a, b } = gate,
    u = Math.sin(a.x * 12.9898 + a.y * 78.233 + b.x * 3.17) * 43758.5453;
  buildGate({ ...gate, fine, put, roll: u - Math.floor(u) });
}
