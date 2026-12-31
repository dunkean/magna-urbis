/**
 * Pure geometry for isolated building edits (backlog E19, E28): move/rotate transforms, footprint collisions, lot
 * boundaries and group selection. No DOM, no page state: edits.ts applies the results and the house tools preview them.
 */
import type { Polygon, UrbanBuilding, UrbanLayer, Vec2 } from '../gen/types';
import { pointInRing } from '../gen/geo/poly';
import { buildingCandidates } from './buildingPicker';

/** A move of one footprint: translation in metres, rotation in degrees about the footprint centroid. */
export interface BuildingTransform {
  dx: number;
  dy: number;
  angle: number;
  /** Resize, before the rotation and about the same centroid: factors along `axis` and across it. */
  stretch?: BuildingStretch;
}
export interface BuildingStretch {
  along: number;
  across: number;
  /** Direction of the walls of the generated footprint, in degrees. */
  axis: number;
}
export const STRETCH_LIMITS = [0.2, 6] as const;

export function validateTransform(input: unknown): BuildingTransform {
  const t = (input ?? {}) as Record<string, unknown>;
  const value = (key: string, limit: number) => {
    const v = t[key] === undefined ? 0 : Number(t[key]);
    if (!Number.isFinite(v) || Math.abs(v) > limit) throw new Error(`Invalid building ${key}.`);
    return v;
  };
  const out: BuildingTransform = { dx: value('dx', 1e5), dy: value('dy', 1e5), angle: value('angle', 3600) };
  const stretch = t.stretch as Record<string, unknown> | undefined;
  if (stretch !== undefined && stretch !== null) {
    const [along, across, axis] = [Number(stretch.along), Number(stretch.across), Number(stretch.axis)];
    if (![along, across].every(v => v >= STRETCH_LIMITS[0] && v <= STRETCH_LIMITS[1]) || !Number.isFinite(axis) || Math.abs(axis) > 3600) throw new Error('Invalid building size.');
    out.stretch = { along, across, axis };
  }
  return out;
}

const isIdentityStretch = (s: BuildingStretch | undefined): boolean => !s || (Math.abs(s.along - 1) < 1e-9 && Math.abs(s.across - 1) < 1e-9);

export function isIdentityTransform(t: BuildingTransform): boolean {
  return Math.abs(t.dx) < 1e-9 && Math.abs(t.dy) < 1e-9 && Math.abs(t.angle % 360) < 1e-9 && isIdentityStretch(t.stretch);
}
/** The transform `next` applied after `first`, both about the footprint centroid. Shifts and angles add up; factors
 * multiply, `next.stretch` being given on the walls of the generated footprint like `first.stretch`. */
export function composeTransforms(first: BuildingTransform | undefined, next: BuildingTransform): BuildingTransform {
  if (!first) return next;
  const a = first.stretch,
    b = next.stretch,
    stretch = a && b ? { along: a.along * b.along, across: a.across * b.across, axis: a.axis } : (a ?? b);
  return { dx: first.dx + next.dx, dy: first.dy + next.dy, angle: first.angle + next.angle, ...(stretch && !isIdentityStretch(stretch) && { stretch }) };
}
/** The linear part of a transform, as the rows [a b; c d]: resize along the walls, then rotation. */
export function transformMatrix(t: BuildingTransform): [number, number, number, number] {
  const r = (t.angle * Math.PI) / 180,
    c = Math.cos(r),
    s = Math.sin(r);
  if (isIdentityStretch(t.stretch)) return [c, -s, s, c];
  const { along, across, axis } = t.stretch!,
    x = Math.cos((axis * Math.PI) / 180),
    y = Math.sin((axis * Math.PI) / 180),
    xx = along * x * x + across * y * y,
    xy = (along - across) * x * y,
    yy = along * y * y + across * x * x;
  return [c * xx - s * xy, c * xy - s * yy, s * xx + c * xy, s * xy + c * yy];
}

/** The transform of one body when the frame of its house takes `next`: the same turn and sizes, about the frame's centre. */
export function bodyTransform(next: BuildingTransform, previous: BuildingTransform | undefined, frame: readonly Vec2[], body: readonly Vec2[]): BuildingTransform {
  const from = ringCentroid(frame as Vec2[]),
    at = ringCentroid(body as Vec2[]),
    x = at.x - from.x,
    y = at.y - from.y,
    [a, b, c, d] = transformMatrix(composeTransforms(previous, next)),
    [e, f, g, h] = transformMatrix(previous ?? { dx: 0, dy: 0, angle: 0 }),
    det = e * h - f * g,
    // What the frame does to a point already placed by `previous`.
    u = (h * x - f * y) / det,
    v = (e * y - g * x) / det;
  return { ...next, dx: next.dx + a * u + b * v - x, dy: next.dy + c * u + d * v - y };
}
/** Area-weighted centroid; vertex mean for degenerate rings. */
export function ringCentroid(ring: Polygon): Vec2 {
  let a = 0,
    cx = 0,
    cy = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const f = ring[j].x * ring[i].y - ring[i].x * ring[j].y;
    a += f;
    cx += (ring[j].x + ring[i].x) * f;
    cy += (ring[j].y + ring[i].y) * f;
  }
  if (Math.abs(a) < 1e-12) {
    const n = Math.max(1, ring.length);
    return { x: ring.reduce((s, p) => s + p.x, 0) / n, y: ring.reduce((s, p) => s + p.y, 0) / n };
  }
  return { x: cx / (3 * a), y: cy / (3 * a) };
}

export function transformRing(ring: Polygon, t: BuildingTransform, pivot: Vec2): Polygon {
  const [a, b, c, d] = transformMatrix(t);
  return ring.map(p => {
    const x = p.x - pivot.x,
      y = p.y - pivot.y;
    return { x: pivot.x + x * a + y * b + t.dx, y: pivot.y + x * c + y * d + t.dy };
  });
}

/** The building moved, turned and resized as one body: footprint, courtyards and facade orientation turn together. */
export function transformBuilding(b: UrbanBuilding, t: BuildingTransform): UrbanBuilding {
  if (isIdentityTransform(t)) return b;
  const pivot = ringCentroid(b.poly);
  const out: UrbanBuilding = { ...b, poly: transformRing(b.poly, t, pivot) };
  if (b.courtyards) out.courtyards = b.courtyards.map(hole => transformRing(hole, t, pivot));
  if (b.orientation !== undefined) out.orientation = b.orientation + (t.angle * Math.PI) / 180;
  return out;
}

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
function box(ring: Polygon): Box {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const p of ring) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1 };
}
const boxesMeet = (a: Box, b: Box, eps: number) => a.x0 < b.x1 - eps && b.x0 < a.x1 - eps && a.y0 < b.y1 - eps && b.y0 < a.y1 - eps;

function properCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2, eps: number): boolean {
  const o = (p: Vec2, q: Vec2, r: Vec2) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = o(c, d, a),
    d2 = o(c, d, b),
    d3 = o(a, b, c),
    d4 = o(a, b, d);
  return ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps));
}
function edgesCross(a: Polygon, b: Polygon, eps: number): boolean {
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) for (let k = 0, l = b.length - 1; k < b.length; l = k++) if (properCross(a[j], a[i], b[l], b[k], eps)) return true;
  return false;
}
/** Interior probe: the centroid when it lies inside, otherwise the middle of the first inner diagonal sample. */
function insidePoint(ring: Polygon): Vec2 {
  const c = ringCentroid(ring);
  if (pointInRing(ring, c)) return c;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i],
      q = ring[(i + 2) % ring.length],
      m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    if (pointInRing(ring, m)) return m;
  }
  return ring[0];
}

/**
 * True when two footprints share interior area. Touching party walls (shared edges, a shared vertex) are not a
 * collision: terraced houses stand wall to wall.
 */
export function footprintsOverlap(a: Polygon, b: Polygon, eps = 1e-6): boolean {
  if (a.length < 3 || b.length < 3 || !boxesMeet(box(a), box(b), eps)) return false;
  if (edgesCross(a, b, eps)) return true;
  // Collinear walls and T-junctions are not proper crossings, and both centroids can lie outside the other footprint
  // (two terraced houses slid half a width into each other): look at every piece of boundary between contacts.
  const ea = boundaryEps(a, eps),
    eb = boundaryEps(b, eps);
  if (edgePieceMidpoints(a, b, eb).some(m => strictlyInside(b, m, eb))) return true;
  if (edgePieceMidpoints(b, a, ea).some(m => strictlyInside(a, m, ea))) return true;
  // Coincident outlines: no boundary piece is strictly inside the other, the interiors still match.
  return pointInRing(b, insidePoint(a)) || pointInRing(a, insidePoint(b));
}

/** True when `inner` stays within `outer` (shared boundary allowed). */
export function ringInside(inner: Polygon, outer: Polygon, eps = 1e-6): boolean {
  if (edgesCross(inner, outer, eps)) return false;
  const e = boundaryEps(outer, eps);
  const within = (p: Vec2) => pointInRing(outer, p) || onBoundary(outer, p, e);
  // Vertices alone miss an edge that leaves a concave lot through one of its reflex corners.
  return inner.every(within) && edgePieceMidpoints(inner, outer, e).every(within);
}

/** Boundary tolerance scaled to the ring size, so large world coordinates do not turn contacts into collisions. */
function boundaryEps(ring: Polygon, eps: number): number {
  const b = box(ring);
  return Math.max(eps, 1e-9 * Math.max(Math.abs(b.x0), Math.abs(b.x1), Math.abs(b.y0), Math.abs(b.y1)), 1e-6 * Math.max(b.x1 - b.x0, b.y1 - b.y0));
}
const strictlyInside = (ring: Polygon, p: Vec2, eps: number) => !onBoundary(ring, p, eps) && pointInRing(ring, p);

/**
 * Midpoints of the pieces of each edge of `ring` cut at every contact with `other` (crossings, touching vertices,
 * collinear overlaps). Each piece lies wholly inside, outside or on the boundary of `other`, so its midpoint classifies it.
 */
function edgePieceMidpoints(ring: Polygon, other: Polygon, eps: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const p = ring[j],
      q = ring[i],
      dx = q.x - p.x,
      dy = q.y - p.y,
      len2 = dx * dx + dy * dy;
    if (len2 < eps * eps) continue;
    const len = Math.sqrt(len2),
      cuts = [0, 1];
    const along = (c: Vec2) => {
      const t = ((c.x - p.x) * dx + (c.y - p.y) * dy) / len2;
      if (t <= 0 || t >= 1) return;
      if (Math.abs((c.x - p.x) * dy - (c.y - p.y) * dx) / len <= eps) cuts.push(t);
    };
    for (let k = 0, l = other.length - 1; k < other.length; l = k++) {
      const c = other[l],
        d = other[k],
        ex = d.x - c.x,
        ey = d.y - c.y,
        den = dx * ey - dy * ex;
      along(c);
      if (Math.abs(den) <= eps * len * Math.hypot(ex, ey)) continue;
      const t = ((c.x - p.x) * ey - (c.y - p.y) * ex) / den,
        u = ((c.x - p.x) * dy - (c.y - p.y) * dx) / den;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
    }
    cuts.sort((x, y) => x - y);
    for (let k = 1; k < cuts.length; k++) {
      if (cuts[k] - cuts[k - 1] < 1e-12) continue;
      const m = (cuts[k] + cuts[k - 1]) / 2;
      out.push({ x: p.x + m * dx, y: p.y + m * dy });
    }
  }
  return out;
}
function onBoundary(ring: Polygon, p: Vec2, eps: number): boolean {
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j],
      b = ring[i],
      dx = b.x - a.x,
      dy = b.y - a.y,
      len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
    if (Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y) <= eps) return true;
  }
  return false;
}

export interface PlacementReport {
  /** Indices (in `layer.buildings`) of the buildings the candidate overlaps. */
  collisions: number[];
  /** Index of the lot the building belongs to, when the layer knows it. */
  parcel?: number;
  /** False when the candidate leaves its lot; undefined when no lot is known. */
  insideLot?: boolean;
  ok: boolean;
}

/** The lot of a building: its declared parcel, else the parcel holding its footprint centroid. */
export function buildingParcel(layer: Pick<UrbanLayer, 'parcels'>, b: UrbanBuilding): number | undefined {
  if (b.parcel !== undefined && layer.parcels?.[b.parcel]) return b.parcel;
  const c = insidePoint(b.poly);
  const found = layer.parcels?.findIndex(parcel => parcel.poly.length >= 3 && pointInRing(parcel.poly, c)) ?? -1;
  return found >= 0 ? found : undefined;
}

/**
 * Checks a candidate footprint against the other buildings of its town and its original lot.
 * `ignore` lists the building indices that are the candidate itself (or removed by the same edit).
 */
export function checkPlacement(layer: Pick<UrbanLayer, 'buildings' | 'parcels'>, candidate: UrbanBuilding, ignore: readonly number[], lot?: number): PlacementReport {
  const skip = new Set(ignore),
    collisions: number[] = [];
  const cb = box(candidate.poly);
  for (const i of buildingCandidates(layer.buildings, { x: cb.x0, y: cb.y0 }, { x: cb.x1, y: cb.y1 })) {
    const other = layer.buildings[i];
    if (skip.has(i) || other.poly.length < 3 || !boxesMeet(cb, box(other.poly), 1e-6)) continue;
    if (!footprintsOverlap(candidate.poly, other.poly)) continue;
    // A building standing in the candidate's courtyard (or the reverse) does not collide.
    const c = insidePoint(other.poly);
    if (candidate.courtyards?.some(hole => ringInside(other.poly, hole))) continue;
    if (other.courtyards?.some(hole => ringInside(candidate.poly, hole)) && !pointInRing(candidate.poly, c)) continue;
    collisions.push(i);
  }
  const parcel = lot !== undefined && layer.parcels?.[lot] ? lot : undefined;
  const insideLot = parcel === undefined ? undefined : ringInside(candidate.poly, layer.parcels[parcel].poly);
  return { collisions, parcel, insideLot, ok: !collisions.length && insideLot !== false };
}

/**
 * The nearest valid placement around a refused one: the same rotation, shifted on a spiral of `step` metres up to
 * `reach`. Deterministic; undefined when nothing fits (the caller keeps the old building).
 */
export function suggestPlacement(layer: Pick<UrbanLayer, 'buildings' | 'parcels'>, source: UrbanBuilding, wanted: BuildingTransform, ignore: readonly number[], lot?: number, step = 0.5, reach = 12): BuildingTransform | undefined {
  return suggestNearby(wanted, t => checkPlacement(layer, transformBuilding(source, t), ignore, lot).ok, step, reach);
}

export function suggestNearby(wanted: BuildingTransform, accepts: (t: BuildingTransform) => boolean, step = 0.5, reach = 12): BuildingTransform | undefined {
  const tryAt = (dx: number, dy: number) => {
    const t = { ...wanted, dx: wanted.dx + dx, dy: wanted.dy + dy };
    return accepts(t) ? t : undefined;
  };
  const exact = tryAt(0, 0);
  if (exact) return exact;
  for (let r = step; r <= reach + 1e-9; r += step) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / step));
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n,
        found = tryAt(r * Math.cos(a), r * Math.sin(a));
      if (found) return found;
    }
  }
  return undefined;
}

/** Indices of the buildings whose footprint lies wholly inside a selection ring (rectangle or lasso). */
export function buildingsInRing(buildings: readonly UrbanBuilding[], ring: Polygon): number[] {
  if (ring.length < 3) return [];
  const rb = box(ring);
  const out: number[] = [];
  buildings.forEach((b, i) => {
    if (b.poly.length < 3) return;
    const bb = box(b.poly);
    if (bb.x0 < rb.x0 || bb.y0 < rb.y0 || bb.x1 > rb.x1 || bb.y1 > rb.y1) return;
    if (ringInside(b.poly, ring)) out.push(i);
  });
  return out;
}

export function rectangleRing(a: Vec2, b: Vec2): Polygon {
  const x0 = Math.min(a.x, b.x),
    x1 = Math.max(a.x, b.x),
    y0 = Math.min(a.y, b.y),
    y1 = Math.max(a.y, b.y);
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

export type GroupProperty = 'roof' | 'storeys' | 'height' | 'material' | 'kind' | 'arch';
export interface GroupSummary {
  /** One value when every eligible building agrees, `mixed` otherwise. */
  values: Partial<Record<GroupProperty, { mixed: false; value: unknown } | { mixed: true; values: unknown[] }>>;
  eligible: number[];
  excluded: { index: number; reason: string }[];
}

/**
 * Mixed values over a group, and the buildings that cannot take a metadata edit. `filter` restricts the group to
 * building kinds (type filter); excluded buildings are reported, never silently dropped.
 */
export function summarizeGroup(buildings: readonly UrbanBuilding[], indices: readonly number[], filter?: { kinds?: string[]; locked?: (index: number) => string | undefined }): GroupSummary {
  const eligible: number[] = [],
    excluded: GroupSummary['excluded'] = [];
  for (const i of indices) {
    const b = buildings[i];
    if (!b) continue;
    if (filter?.kinds?.length && !filter.kinds.includes(b.kind)) excluded.push({ index: i, reason: `kind ${b.kind} is filtered out` });
    else {
      const locked = filter?.locked?.(i);
      if (locked) excluded.push({ index: i, reason: locked });
      else eligible.push(i);
    }
  }
  const values: GroupSummary['values'] = {};
  for (const key of ['roof', 'storeys', 'height', 'material', 'kind', 'arch'] as GroupProperty[]) {
    const seen = [...new Set(eligible.map(i => buildings[i][key]))];
    if (!seen.length) continue;
    values[key] = seen.length === 1 ? { mixed: false, value: seen[0] } : { mixed: true, values: seen };
  }
  return { values, eligible, excluded };
}
