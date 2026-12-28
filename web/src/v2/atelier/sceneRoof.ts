import { dist, dot, lerp as interpolate, perp, polygonArea, sub } from '../../gen/core/geom';
import { cleanRing, distToRing, orientPos, perimeter } from '../../gen/geo/poly';
import { isConvex } from '../../gen/geo/split';
import { insetRing, orientedBox } from '../../render/city3d/roofGeometry';
import { loftRidges, volumeRoof, type MassingRoof } from '../../render/cityMassing';
import { newellNormal } from '../../render/faceNormal';
import { surfaceTriangles } from '../../render/urbanBuildingGeometry';
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { has } from './geometry';
import type { RoofSurface } from './roofLayer';
import type { Part, Point } from './types';

interface RoofPatch {
  points: Vertex3[];
  /** A normal in plan x/y and height z coordinates. */
  normal: readonly [number, number, number];
  kind: 'cover' | 'edge' | 'gable';
}
export interface RoofTradition {
  roof: MassingRoof;
  pitch: number;
  wall: string;
  cover: string;
}

const FASCIA = 0.1;
const at = (p: Point, z: number): Vertex3 => ({ x: p.x, y: p.y, z });

function roofAxis(part: Part): Point {
  const axis = orientedBox(part.outer)?.axis ?? { x: 1, y: 0 };
  const turn = ((part.turn % 360) * Math.PI) / 180;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return { x: axis.x * cos - axis.y * sin, y: axis.x * sin + axis.y * cos };
}

/** Split a convex plan triangle on a roof ridge. Subsequent height interpolation stays in a single plane. */
function halfPlane(ring: readonly Point[], side: (p: Point) => number): Point[] {
  return ring.flatMap((p, i) => {
    const q = ring[(i + 1) % ring.length],
      a = side(p),
      b = side(q);
    if (a * b < -1e-14) return [...(a >= 0 ? [p] : []), interpolate(p, q, a / (a - b))];
    return a >= -1e-7 ? [p] : [];
  });
}

/** Distance to an eave segment in metres. The snapped plan, including inner eaves, supplies its own reference radius. */
function nearestEave(p: Point, rings: Point[][]): number {
  return Math.min(...rings.map(ring => distToRing(ring, p)));
}

/** Inset the eaves until the narrowest wing meets its ridge. A wider main
 * block continues to rise from that line, at the same pitch. Only accept
 * simple collapses that tile the whole outline without reversed faces. */
function wingPans(ring: Point[], cap: number, slope: number): Vertex3[][] | undefined {
  if (![4, 6, 8].includes(ring.length)) return;
  const step = insetRing(ring, 1, true);
  let half = Infinity;
  for (const [i, a] of ring.entries()) {
    const j = (i + 1) % ring.length,
      edge = sub(ring[j], a),
      length = dist(a, ring[j]);
    const shrink = length - dot(edge, sub(step[j], step[i])) / length;
    if (shrink > 1e-7) half = Math.min(half, length / shrink);
  }
  if (!Number.isFinite(half) || half < 1e-7) return;
  const ridge = insetRing(ring, half, true);
  const top = cap + half * slope;
  const pans: Vertex3[][] = [];
  for (const [i, a] of ring.entries()) {
    const j = (i + 1) % ring.length;
    const b = ring[j],
      c = ridge[j],
      d = ridge[i];
    // At a reentrant corner the nearest point can be the end of the
    // original eave, farther away than the offset of its supporting line.
    if (dot(sub(b, a), sub(c, d)) < -1e-7 || distToRing(ring, d) < half - 1e-6) return;
    const pan = [at(a, cap), at(b, cap), at(c, top)];
    if (dist(c, d) > 1e-7) pan.push(at(d, top));
    if (polygonArea(pan) <= 0) return;
    pans.push(pan);
  }
  if (Math.abs(polygonArea(ridge)) > 1e-6) {
    const core = cleanRing(ridge, 1e-6, 1e-5, Infinity, false);
    if (core.length >= ring.length || polygonArea(core) <= 0) return;
    const crown = wingPans(core, top, slope);
    if (!crown) return;
    pans.push(...crown);
  }
  if (Math.abs(pans.reduce((sum, pan) => sum + polygonArea(pan), 0) - polygonArea(ring)) > 1e-5) return;
  return pans;
}

/** Roof patches tile only this exposed part. A courtyard is also an eave, so its vertical sides are oriented inwards. */
export function roofPatches(part: RoofSurface, eave: number, tradition: RoofTradition): RoofPatch[] {
  if ((part.roof === 'none' && !part.extra) || part.outer.length < 3) return [];
  let roof = part.roof === 'auto' ? tradition.roof : part.roof;
  const pitch = Math.max(0, Math.min(80, part.roof === 'auto' && part.pitch === 0 ? tradition.pitch : part.pitch));
  const clearance = part.clearance ?? Infinity;
  const fascia = Math.min(FASCIA, clearance);
  const outline = orientPos(part.outer);
  const convex = !part.holes.length && isConvex(outline);
  if (pitch === 0 || clearance <= fascia) roof = 'flat';
  if (part.roof === 'auto' && (roof === 'gable' || roof === 'hip' || roof === 'pyramid')) {
    if (!convex) roof = 'ring';
    else if (outline.length >= 8 && 4 * Math.PI * polygonArea(outline) > 0.94 * perimeter(outline) ** 2) roof = 'cone';
  }

  const patches: RoofPatch[] = [],
    rings = [part.outer, ...part.holes],
    cap = eave + (part.extra ?? 0) + fascia,
    axis = roofAxis(part),
    across = perp(axis),
    coords = part.outer.map(p => dot(p, across)),
    lo = Math.min(...coords),
    hi = Math.max(...coords),
    // A shed rises across the entire span. All other pitched profiles peak
    // within half a span of their eaves. Keep them below an overhead slab.
    run = (hi - lo) / (roof === 'shed' ? 1 : 2),
    slope = Math.min(Math.tan((pitch * Math.PI) / 180), (clearance - fascia) / Math.max(run, 1e-7)),
    mid = (lo + hi) / 2,
    side = (p: Point): number => dot(p, across) - mid;
  const addCover = (points: Vertex3[]): void => {
    const normal = newellNormal(points);
    if (normal) patches.push({ points, normal, kind: 'cover' });
  };

  const wings = !convex && !part.holes.length && (roof === 'hip' || (part.roof === 'auto' && roof === 'ring')) ? wingPans(outline, cap, slope) : undefined;
  if (!wings && !part.holes.length && part.roof === 'auto' && roof === 'ring' && tradition.roof === 'gable') roof = 'gable';
  let lifted = (_: Point): number => cap;
  if (part.roof === 'none') {
    // Keep an open rim on raised, uncovered wings.
  } else if (wings) {
    wings.forEach(addCover);
  } else if (roof === 'flat') {
    for (const triangle of surfaceTriangles([part])) addCover(triangle.map(p => at(p, cap)));
  } else if (roof === 'shed') {
    lifted = p => cap + (dot(p, across) - lo) * slope;
    for (const triangle of surfaceTriangles([part])) addCover(triangle.map(p => at(p, lifted(p))));
  } else if (roof === 'barrel') {
    // Clip each planar strip separately so a court or a recess stays open.
    const r = (hi - lo) / 2;
    lifted = p => cap + slope * Math.sqrt(Math.max(0, r * r - side(p) ** 2));
    const slices = 16;
    for (const triangle of surfaceTriangles([part]))
      for (let i = 0; i < slices; i++) {
        const a = -r * Math.cos((Math.PI * i) / slices),
          b = -r * Math.cos((Math.PI * (i + 1)) / slices);
        const strip = halfPlane(
          halfPlane(triangle, p => side(p) - a),
          p => b - side(p),
        );
        if (strip.length >= 3 && Math.abs(polygonArea(strip)) > 1e-8) addCover(strip.map(p => at(p, lifted(p))));
      }
  } else if (roof === 'gable') {
    lifted = p => cap + Math.max(0, (hi - lo) / 2 - Math.abs(side(p))) * slope;
    const plans = surfaceTriangles([part]);
    for (const triangle of plans)
      for (const sign of [-1, 1]) {
        const half = halfPlane(triangle, p => sign * side(p));
        if (half.length >= 3 && Math.abs(polygonArea(half)) > 1e-8) addCover(half.map(p => at(p, lifted(p))));
      }
  } else {
    const us = part.outer.map(p => dot(p, axis)),
      u0 = Math.min(...us),
      u1 = Math.max(...us),
      u = (u0 + u1) / 2,
      centre = { x: u * axis.x + mid * across.x, y: u * axis.y + mid * across.y },
      reach = (u1 - u0) / 2,
      span = (hi - lo) / 2,
      length = reach >= span ? reach - span : reach * (1 - reach / span) * 0.45,
      r = roof === 'hip' ? length : 0,
      ridge: [Point, Point] = [
        { x: centre.x - r * axis.x, y: centre.y - r * axis.y },
        { x: centre.x + r * axis.x, y: centre.y + r * axis.y },
      ];
    const loft = convex && ridge.every(p => has(part, p)) && (roof === 'hip' || roof === 'cone' || roof === 'pyramid') && loftRidges(part.outer, [ridge], cap, cap + (r ? span : nearestEave(centre, rings)) * slope);
    if (loft) {
      for (const { points } of loft) addCover(points);
    } else {
      // MU's ring roof handles recesses, setbacks and courts. Its own eave planes
      // meet inside the outline wherever neighboring parts leave it exposed.
      const kind = convex && (roof === 'tent' || roof === 'dome') && has(part, centre) ? roof : 'ring';
      const faces = volumeRoof({ shape: part, floors: 1, eave_m: 0, rise_m: 1, roof: kind, ridges: [], wall: tradition.wall, cover: tradition.cover, tone: 0.5 }, 0, 0);
      const peaks = faces.flatMap(face => face.points);
      const crown = peaks.reduce((best, p) => (p.z > best.z ? p : best), at(centre, 0));
      const rise = nearestEave(crown, rings) * slope;
      for (const face of faces) {
        if (face.holes?.length) {
          for (const triangle of surfaceTriangles([{ outer: face.points, holes: face.holes }])) addCover(triangle.map(p => at(p, cap)));
        } else addCover(face.points.map(p => at(p, cap + p.z * rise)));
      }
    }
  }

  for (const [j, ring] of rings.entries()) {
    const winding = Math.sign(polygonArea(ring)) * (j ? -1 : 1);
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length],
        length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 1e-7) continue;
      const normal = [((b.y - a.y) * winding) / length, ((a.x - b.x) * winding) / length, 0] as const;
      const crossing =
        roof === 'barrel'
          ? [
              a,
              ...Array.from({ length: 15 }, (_, j) => ((-Math.cos(((j + 1) * Math.PI) / 16) * (hi - lo)) / 2 - side(a)) / (side(b) - side(a)))
                .filter(t => t > 0 && t < 1)
                .sort((a, b) => a - b)
                .map(t => interpolate(a, b, t)),
              b,
            ]
          : roof === 'gable' && side(a) * side(b) < -1e-14
            ? [a, interpolate(a, b, side(a) / (side(a) - side(b))), b]
            : [a, b];
      for (let k = 1; k < crossing.length; k++) {
        const [p, q] = [crossing[k - 1], crossing[k]],
          z0 = lifted(p),
          z1 = lifted(q);
        if (part.roof !== 'none') patches.push({ points: [at(p, z0 - fascia), at(q, z1 - fascia), at(q, z1), at(p, z0)], normal, kind: 'edge' });
        if (part.extra || z0 > cap + 1e-7 || z1 > cap + 1e-7) patches.push({ points: [at(p, eave), at(q, eave), at(q, z1 - fascia), at(p, z0 - fascia)], normal, kind: 'gable' });
      }
    }
  }
  return patches;
}
