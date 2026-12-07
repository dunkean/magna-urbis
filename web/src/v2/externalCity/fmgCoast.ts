import { clipRingBox } from '../../gen/geo/bool';
import type { CoastTrace } from '../coastTrace';

export interface FmgShore {
  /** FMG sea bearing in half turns. East is 0, north is 0.5. */
  sea: number;
  /** Distance from the burg to the shore in units of the sampled arc radius. */
  distance: number;
  /** Coordinates east/south of the nearest shore point, in the same units. */
  points: [number, number][];
  /** Distance from the burg to the nearest ocean edge in kilometres (newer FMG exports). */
  km?: number;
  /** Kilometres of one sample unit (newer FMG exports). */
  unitKm?: number;
}

export function parseFmgShore(sea: number | undefined, value: unknown): FmgShore | undefined {
  if (sea === undefined || sea < 0 || sea > 2 || !value || typeof value !== 'object') return;
  const { distance, points, km, unitKm } = value as Record<string, unknown>;
  const bounded = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 2;
  if (!bounded(distance) || distance < 0 || !Array.isArray(points) || points.length < 3 || points.length > 9) return;
  if (!points.every(p => Array.isArray(p) && p.length === 2 && p.every(bounded))) return;
  const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e5;
  return { sea, distance, points, ...(real(km) ? { km } : {}), ...(real(unitKm) && unitKm > 0 ? { unitKm } : {}) };
}

/** True when FMG measured the shore and it lies beyond a map `extent` metres wide centred on the burg. */
export function fmgShoreOffMap(shore: FmgShore, extent: number): boolean {
  const km = shore.km ?? (shore.unitKm !== undefined ? shore.distance * shore.unitKm : undefined);
  return km !== undefined && km * 1000 > extent * 0.55;
}

/**
 * Fit the FMG arc to the map. With FMG's real scale and a map `extent` in metres, a town that is not a port keeps the
 * shore at its real distance and shape. Otherwise (ports, older exports) the arc is fitted to the district scale.
 * Smooth the cell corners and extend the fitted tangent away from the sampled shore.
 */
export function fmgCoastTrace(shore: FmgShore, extent?: number, port = false): CoastTrace | undefined {
  const angle = -shore.sea * Math.PI, nx = Math.cos(angle), ny = Math.sin(angle);
  const arc = shore.points.map(([x, y]) => ({ along: -ny * x + nx * y, across: nx * x + ny * y })).sort((a, b) => a.along - b.along);
  if (arc[arc.length - 1].along - arc[0].along < 0.3) return;
  const smooth = (i: number) => ((arc[i - 1]?.across ?? arc[i].across) + 2 * arc[i].across + (arc[i + 1]?.across ?? arc[i].across)) / 4;
  const point = (along: number, across: number): [number, number] => [0.5 - ny * along + nx * across, 0.5 + nx * along + ny * across];
  const unit = !port && shore.unitKm && extent && extent > 0 ? (shore.unitKm * 1000) / extent : undefined;
  let line: [number, number][], first: number, last: number;
  if (unit) {
    // Map fractions per sample unit. A thin dry strip remains under a marker set on the shore itself.
    const gap = shore.distance * unit, at = (across: number) => Math.max(0.04, gap + across * unit);
    line = arc.map(({ along }, i) => [along * unit, at(smooth(i))]);
    first = at(arc[0].across);
    last = at(arc[arc.length - 1].across);
  } else {
    // FMG has no city footprint and places port markers almost on the coast. Give the generated town a dry core;
    // the distance from other burg markers still affects how far the shore sits beyond it.
    const gap = 0.12 + Math.min(0.15, shore.distance * 0.30);
    const bend = (offset: number) => Math.max(0.065, gap + Math.max(-0.11, Math.min(0.11, offset * 0.35)));
    line = arc.map(({ along }, i) => [along * 0.4, bend(smooth(i))]);
    first = bend(arc[0].across);
    last = bend(arc[arc.length - 1].across);
  }
  const a0 = Math.min(-2, line[0][0] - 1), a1 = Math.max(2, line[line.length - 1][0] + 1);
  const far = Math.max(2, ...line.map(([, across]) => across + 1));
  const start = point(a0, first), end = point(a1, last);
  const contour = line.map(([along, across]) => point(along, across));
  const ring = clipRingBox([start, ...contour, end, point(a1, far), point(a0, far), start], { x0: 0, y0: 0, x1: 1, y1: 1 });
  if (ring.length < 3) return;
  return { version: 1, lines: [{ points: ring.flat().map(v => Math.max(0, Math.min(1, v))), closed: true, flipped: true }] };
}
