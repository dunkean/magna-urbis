import { cross, dist, dot, lerp as interpolate, perp, polygonArea, sub } from '../../gen/core/geom';
import { disk } from '../../gen/geo/offset';
import { cleanRing, distToRing, orientPos, perimeter } from '../../gen/geo/poly';
import { isConvex } from '../../gen/geo/split';
import { insetRing, orientedBox } from '../../render/city3d/roofGeometry';
import { loftRidges, volumeRoof, type MassingRoof } from '../../render/cityMassing';
import { newellNormal } from '../../render/faceNormal';
import { surfaceTriangles } from '../../render/urbanBuildingGeometry';
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { area, has } from './geometry';
import { clip } from './planFootprint';
import type { RoofSurface } from './roofLayer';
import type { Part, Point, Shape } from './types';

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
  const outline = { outer: ring, holes: [] };
  // Opposite edges can collapse to the same ridge a few ulps apart.
  // Canonicalise the coverage test only, so a nearly zero-width sliver
  // cannot form a cycle in polygon-clipping's ring containment graph.
  const projected = (outer: Point[]) => ({
    outer: outer.map(({ x, y }) => ({ x: Math.round(x * 1e8) / 1e8, y: Math.round(y * 1e8) / 1e8 })),
    holes: [],
  });
  const covered = clip(
    [projected(ring)],
    pans.map(projected),
    'intersection',
  );
  const panArea = pans.reduce((sum, pan) => sum + polygonArea(pan), 0);
  if (Math.abs(panArea - area(outline)) > 1e-5 || Math.abs(covered.reduce((sum, shape) => sum + area(shape), 0) - panArea) > 1e-5) return;
  return pans;
}

/** Cut MU's roof pans against the exposed plan. The same cut points close the
 * walls where the profile meets a recess, a courtyard or an upper-floor wall. */
function clippedPans(part: Shape, pans: Vertex3[][], addCover: (points: Vertex3[]) => void): (ring: number, edge: number) => Vertex3[] {
  const rings = [part.outer, ...part.holes];
  const edges = rings.map(ring => ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length], points: [] as Vertex3[] })));
  const segments = edges.flat().filter(({ a, b }) => dist(a, b) > 1e-7);
  for (const pan of pans) {
    const normal = newellNormal(pan);
    if (!normal || normal[2] < 1e-8) continue;
    const [nx, ny, nz] = normal;
    const [origin] = pan;
    const lift = (p: Point): Vertex3 => at(p, origin.z - (nx * (p.x - origin.x) + ny * (p.y - origin.y)) / nz);
    for (const piece of clip([part], [{ outer: pan, holes: [] }], 'intersection')) for (const triangle of surfaceTriangles([piece])) addCover(triangle.map(lift));
    const outline = orientPos(pan);
    for (const { a, b, points } of segments) {
      let start = 0;
      let end = 1;
      // Intersect the eave segment with the convex pan in plan. Keeping the
      // original endpoints also preserves collinear vertices cleaned by clipping.
      for (const [i, p] of outline.entries()) {
        const direction = sub(outline[(i + 1) % outline.length], p);
        const da = cross(direction, sub(a, p)),
          db = cross(direction, sub(b, p));
        if (da < -1e-8 && db < -1e-8) {
          end = -1;
          break;
        }
        if (da < -1e-8) start = Math.max(start, da / (da - db));
        else if (db < -1e-8) end = Math.min(end, da / (da - db));
        if (start >= end) break;
      }
      if (end > start) points.push(lift(interpolate(a, b, start)), lift(interpolate(a, b, end)));
    }
  }
  return (ring, edge) => {
    const { a, points } = edges[ring][edge];
    return points.sort((p, q) => dist(a, p) - dist(a, q)).filter((p, i) => !i || dist(p, points[i - 1]) > 1e-7);
  };
}

/** A ring has a crown between its continuous perimeter slopes. Split each MU
 * pan at that height before levelling the crown so its plan stays watertight. */
function ringCrown(points: Vertex3[], level: number): Vertex3[][] {
  if (points.every(p => p.z <= level + 1e-8)) return [points];
  const course = (keep: (p: Vertex3) => boolean, flatten: boolean): Vertex3[] =>
    points.flatMap((p, i) => {
      const q = points[(i + 1) % points.length];
      const kept = keep(p) ? [flatten ? at(p, level) : p] : [];
      if ((p.z - level) * (q.z - level) < -1e-14) kept.push(at(interpolate(p, q, (level - p.z) / (q.z - p.z)), level));
      return kept;
    });
  return [course(p => p.z <= level, false), course(p => p.z >= level, true)].filter(pan => pan.length >= 3 && Math.abs(polygonArea(pan)) > 1e-8);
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
    span = (hi - lo) / 2,
    mid = (lo + hi) / 2,
    side = (p: Point): number => dot(p, across) - mid,
    maxRise = clearance - fascia,
    pitchSlope = Math.tan((pitch * Math.PI) / 180),
    slope = Math.min(pitchSlope, maxRise / Math.max(roof === 'shed' ? 2 * span : span, 1e-7));
  const addCover = (points: Vertex3[]): void => {
    if (points.length < 3 || Math.abs(polygonArea(points)) <= 1e-9) return;
    const normal = newellNormal(points);
    if (normal) patches.push({ points, normal, kind: 'cover' });
  };
  const addPlan = (lift: (p: Point) => number): void => {
    for (const triangle of surfaceTriangles([part])) addCover(triangle.map(p => at(p, lift(p))));
  };

  const wings = !convex && !part.holes.length && (roof === 'hip' || (part.roof === 'auto' && roof === 'ring')) ? wingPans(outline, cap, slope) : undefined;
  if (!wings && !part.holes.length && part.roof === 'auto' && roof === 'ring' && tradition.roof === 'gable') roof = 'gable';
  let lifted = (_: Point): number => cap;
  let sections: number[] = [];
  let cutEdge: ((ring: number, edge: number) => Vertex3[]) | undefined;
  if (part.roof === 'none') {
    // Keep an open rim on raised, uncovered wings.
  } else if (wings) {
    const peak = Math.max(...wings.flatMap(pan => pan.map(p => p.z))) - cap;
    const scale = Math.min(1, maxRise / Math.max(peak, 1e-7));
    for (const pan of wings) addCover(pan.map(p => at(p, cap + (p.z - cap) * scale)));
  } else if (roof === 'flat') {
    addPlan(lifted);
  } else if (roof === 'shed') {
    lifted = p => cap + (dot(p, across) - lo) * slope;
    addPlan(lifted);
  } else if (roof === 'gable' || roof === 'barrel') {
    const slices = roof === 'gable' ? 2 : 16;
    sections = Array.from({ length: slices + 1 }, (_, i) => -span * Math.cos((Math.PI * i) / slices));
    // Each strip is planar, including where the plan or a courtyard cuts it.
    const heights = sections.map((x, i) => cap + slope * (roof === 'gable' ? span - Math.abs(x) : span * Math.sin((Math.PI * i) / slices)));
    const heightInStrip = (x: number, i: number): number => heights[i] + ((heights[i + 1] - heights[i]) * (x - sections[i])) / (sections[i + 1] - sections[i]);
    lifted = p => {
      const x = side(p);
      const end = sections.findIndex(s => s >= x);
      return heightInStrip(x, end < 0 ? slices - 1 : Math.max(0, end - 1));
    };
    for (const triangle of surfaceTriangles([part]))
      for (let i = 0; i < slices; i++) {
        const strip = halfPlane(
          halfPlane(triangle, p => side(p) - sections[i]),
          p => sections[i + 1] - side(p),
        );
        addCover(strip.map(p => at(p, heightInStrip(side(p), i))));
      }
  } else {
    const limits = outline.map(p => dot(p, axis)),
      u0 = Math.min(...limits),
      u1 = Math.max(...limits),
      reach = (u1 - u0) / 2,
      atPlan = (u: number, v: number): Point => ({ x: u * axis.x + v * across.x, y: u * axis.y + v * across.y }),
      centre = atPlan((u0 + u1) / 2, mid),
      box = [atPlan(u0, lo), atPlan(u1, lo), atPlan(u1, hi), atPlan(u0, hi)],
      round = outline.length >= 8 && 4 * Math.PI * polygonArea(outline) > 0.94 * perimeter(outline) ** 2;
    const unitRoof = (shape: Shape, kind: MassingRoof) => volumeRoof({ shape, floors: 1, eave_m: 0, rise_m: 1, roof: kind, ridges: [], wall: tradition.wall, cover: tradition.cover, tone: 0.5 }, 0, 0);
    if (roof === 'ring') {
      const faces = unitRoof(part, roof);
      const peaks = faces.flatMap(face => face.points).filter(p => p.z > 1 - 1e-6);
      const rise = Math.min(maxRise, Math.max(0, ...peaks.map(p => nearestEave(p, rings))) * pitchSlope);
      const band = part.roof === 'ring' ? cap + 0.74 * rise : cap + rise;
      for (const face of faces) {
        if (face.holes?.length) {
          for (const triangle of surfaceTriangles([{ outer: face.points, holes: face.holes }])) addCover(triangle.map(p => at(p, cap)));
        } else {
          for (const pan of ringCrown(
            face.points.map(p => at(p, cap + p.z * rise)),
            band,
          ))
            addCover(pan);
        }
      }
    } else {
      const radial = roof === 'cone' || roof === 'dome';
      const fullOutline = convex && ((radial && round) || roof === 'tent');
      // Four straight slopes define the pavilion. A circumscribed disk gives
      // the cone and dome their round courses even on rectangular walls.
      const panOutline = fullOutline ? outline : radial ? disk(centre, Math.max(...outline.map(p => dist(p, centre))) / Math.cos(Math.PI / 32), 32) : box;
      const rise = Math.min(maxRise, (fullOutline ? nearestEave(centre, rings) : Math.min(reach, span)) * pitchSlope);
      const ridgeCentre = (u0 + u1) / 2;
      const halfRidge = roof === 'hip' ? Math.max(reach - span, 0.18 * reach) : 0;
      const ridge: [Point, Point] = [atPlan(ridgeCentre - halfRidge, mid), atPlan(ridgeCentre + halfRidge, mid)];
      const directHip = roof === 'hip' && convex && ridge.every(p => has(part, p)) ? loftRidges(outline, [ridge], cap, cap + rise) : undefined;
      const pans = roof === 'tent' || roof === 'dome' ? unitRoof({ outer: panOutline, holes: [] }, roof).map(face => face.points.map(p => at(p, cap + rise * p.z))) : ((directHip ?? loftRidges(panOutline, [ridge], cap, cap + rise))?.map(face => face.points) ?? []);
      if (pans.length) {
        if (fullOutline || directHip) pans.forEach(addCover);
        else cutEdge = clippedPans(part, pans, addCover);
      } else addPlan(lifted);
    }
  }

  for (const [j, ring] of rings.entries()) {
    const winding = Math.sign(polygonArea(ring)) * (j ? -1 : 1);
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length],
        length = dist(a, b);
      if (length < 1e-7) continue;
      const normal = [((b.y - a.y) * winding) / length, ((a.x - b.x) * winding) / length, 0] as const;
      const crossings =
        cutEdge?.(j, i) ??
        [
          a,
          ...sections
            .slice(1, -1)
            .map(x => (x - side(a)) / (side(b) - side(a)))
            .filter(t => t > 1e-8 && t < 1 - 1e-8)
            .sort((a, b) => a - b)
            .map(t => interpolate(a, b, t)),
          b,
        ].map(p => at(p, lifted(p)));
      for (let k = 1; k < crossings.length; k++) {
        const [p, q] = [crossings[k - 1], crossings[k]];
        if (part.roof !== 'none') patches.push({ points: [at(p, p.z - fascia), at(q, q.z - fascia), q, p], normal, kind: 'edge' });
        if (part.extra || p.z > cap + 1e-7 || q.z > cap + 1e-7) patches.push({ points: [at(p, eave), at(q, eave), at(q, q.z - fascia), at(p, p.z - fascia)], normal, kind: 'gable' });
      }
    }
  }
  return patches;
}
