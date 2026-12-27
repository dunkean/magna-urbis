/** Moving, turning and resizing a house by its handles: from the pulled footprint to the retained edit. Pure. */
import type { Vec2 } from '../gen/core/geom';
import type { UrbanBuilding } from '../gen/types';
import { composeTransforms, ringCentroid, STRETCH_LIMITS, type BuildingTransform } from './buildingPlacement';
import { shapeBox, type HandlePart } from './shapeHandles';

const degrees = (radians: number): number => (radians * 180) / Math.PI;
/** Direction of the walls of a generated footprint, in degrees. */
export const wallAxis = (poly: readonly Vec2[]): number => {
  const { u } = shapeBox(poly);
  return degrees(Math.atan2(u.y, u.x));
};
/** The same direction on the map, once the house was turned by `transform`. */
export const shownAxis = (source: readonly Vec2[], transform: BuildingTransform | undefined): number => transform?.stretch?.axis ?? wallAxis(source);

const extent = (points: readonly Vec2[], angle: number): number => {
  const x = Math.cos(angle),
    y = Math.sin(angle);
  let low = Infinity,
    high = -Infinity;
  for (const p of points) {
    const s = p.x * x + p.y * y;
    low = Math.min(low, s);
    high = Math.max(high, s);
  }
  return high - low;
};
/** Width and depth of a footprint along its walls and across them, in metres; `axis` in degrees on the map. */
export const houseSize = (poly: readonly Vec2[], axis: number): [number, number] => [extent(poly, (axis * Math.PI) / 180), extent(poly, (axis * Math.PI) / 180 + Math.PI / 2)];

/** The edit that takes `shown` (the house as displayed) to the pulled points; `axis`: walls of the generated footprint,
 * `turned`: the angle the house already carries. */
export function pulledHouse(shown: readonly Vec2[], pulled: readonly Vec2[], part: HandlePart, axis: number, turned: number): BuildingTransform {
  const from = ringCentroid(shown as Vec2[]),
    to = ringCentroid(pulled as Vec2[]),
    out: BuildingTransform = { dx: to.x - from.x, dy: to.y - from.y, angle: 0 };
  if (part === 'turn') {
    // The point farthest from the centre gives the angle best.
    let k = 0,
      far = 0;
    shown.forEach((p, i) => {
      const d = Math.hypot(p.x - from.x, p.y - from.y);
      if (d > far) [k, far] = [i, d];
    });
    out.angle = degrees(Math.atan2(pulled[k].y - to.y, pulled[k].x - to.x) - Math.atan2(shown[k].y - from.y, shown[k].x - from.x));
  } else if (part !== 'whole') {
    const before = houseSize(shown, axis + turned),
      after = houseSize(pulled, axis + turned);
    out.stretch = { along: after[0] / before[0], across: after[1] / before[1], axis };
  }
  return out;
}
/** The frame of a house on the map: its footprint, or the box of all its bodies along its walls (`axis`, degrees). */
export function houseFrame(bodies: readonly UrbanBuilding[], axis: number): Vec2[] {
  if (bodies.length < 2) return bodies[0].poly;
  const angle = (axis * Math.PI) / 180,
    u = { x: Math.cos(angle), y: Math.sin(angle) },
    points = bodies.flatMap(body => body.poly),
    along = points.map(p => p.x * u.x + p.y * u.y),
    across = points.map(p => p.y * u.x - p.x * u.y),
    [a, b, c, d] = [Math.min(...along), Math.max(...along), Math.min(...across), Math.max(...across)],
    corner = (s: number, t: number): Vec2 => ({ x: s * u.x - t * u.y, y: s * u.y + t * u.x });
  return [corner(a, c), corner(b, c), corner(b, d), corner(a, d)];
}
/** The transform kept within the sizes a retained edit accepts. */
export function limitedTransform(first: BuildingTransform | undefined, next: BuildingTransform): BuildingTransform {
  const out = composeTransforms(first, next);
  if (out.stretch) {
    const held = (v: number) => Math.max(STRETCH_LIMITS[0], Math.min(STRETCH_LIMITS[1], v));
    out.stretch = { ...out.stretch, along: held(out.stretch.along), across: held(out.stretch.across) };
  }
  return out;
}
export type NativeHouse = UrbanBuilding & { nativeId?: string; nativeRequestId?: string; nativeParcelId?: string };
