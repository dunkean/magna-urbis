import { clipRingBox } from '../../gen/geo/bool';
import type { CoastOpt } from '../../gen/options';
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
  if (!bounded(distance) || distance < 0 || !Array.isArray(points) || points.length < 3 || points.length > 33) return;
  if (!points.every(p => Array.isArray(p) && p.length === 2 && p.every(bounded))) return;
  const real = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e5;
  return { sea, distance, points, ...(real(km) ? { km } : {}), ...(real(unitKm) && unitKm > 0 ? { unitKm } : {}) };
}

/** True when FMG measured the shore and it lies beyond a map `extent` metres wide centred on the burg. */
export function fmgShoreOffMap(shore: FmgShore, extent: number): boolean {
  const km = shore.km ?? (shore.unitKm !== undefined ? shore.distance * shore.unitKm : undefined);
  return km !== undefined && km * 1000 > extent * 0.55;
}

/** The dry core a port keeps, a few terrain cells from the water. FMG's offset is measured on its world map. */
const portGap = (extent = 2500): number => Math.max(0.025, Math.min(0.06, 75 / extent));

/** Rounds the corners between the samples, as FMG draws its shores. */
const rounded = (line: [number, number][]): [number, number][] => [
  line[0],
  ...line.slice(1).flatMap((b, i): [number, number][] => {
    const a = line[i],
      at = (t: number): [number, number] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    return [at(0.25), at(0.75)];
  }),
  line[line.length - 1],
];

/** When the sender only knows the bearing, give the port a straight local shore. */
export function fmgPortShore(side: CoastOpt, bearing?: number): FmgShore | undefined {
  if (side === 'none') return;
  const sea = bearing ?? (side === 'E' ? 0 : side === 'N' ? 0.5 : side === 'W' ? 1 : side === 'S' ? 1.5 : undefined);
  if (sea === undefined) return;
  const angle = -sea * Math.PI;
  const x = -Math.sin(angle),
    y = Math.cos(angle);
  return {
    sea,
    distance: 0,
    points: [
      [-x, -y],
      [0, 0],
      [x, y],
    ],
  };
}

/** Points at most this far apart along the shore (km) give its true shape round a town. */
const MEASURED_STEP_KM = 1;

/** True when the shore was measured finely enough to be laid as it is, bays and capes included. */
export function fmgShoreMeasured({ sea, points, unitKm }: FmgShore): boolean {
  if (unitKm === undefined) return false;
  const angle = -sea * Math.PI,
    along = points.map(([x, y]) => -Math.sin(angle) * x + Math.cos(angle) * y);
  return ((Math.max(...along) - Math.min(...along)) * unitKm) / (points.length - 1) <= MEASURED_STEP_KM;
}

/**
 * Fit the FMG arc to the map. With FMG's real scale and a map `extent` in metres, a town that is not a port keeps the
 * shore at its real distance and shape. So does a port whose shore is finely measured, moved to its quays. Otherwise
 * (other ports, older exports) the arc is fitted to the district scale.
 * Smooth the cell corners and extend the fitted tangent away from the sampled shore.
 */
export function fmgCoastTrace(shore: FmgShore, extent?: number, port = false): CoastTrace | undefined {
  const angle = -shore.sea * Math.PI,
    nx = Math.cos(angle),
    ny = Math.sin(angle);
  const arc = shore.points.map(([x, y]) => ({ along: -ny * x + nx * y, across: nx * x + ny * y })).sort((a, b) => a.along - b.along);
  if (arc[arc.length - 1].along - arc[0].along < 0.3) return;
  const smooth = (i: number) => ((arc[i - 1]?.across ?? arc[i].across) + 2 * arc[i].across + (arc[i + 1]?.across ?? arc[i].across)) / 4;
  const point = (along: number, across: number): [number, number] => [0.5 - ny * along + nx * across, 0.5 + nx * along + ny * across];
  const measured = fmgShoreMeasured(shore),
    unit = (!port || measured) && shore.unitKm && extent && extent > 0 ? (shore.unitKm * 1000) / extent : undefined;
  let line: [number, number][], first: number, last: number;
  if (unit) {
    // Map fractions per sample unit. A thin dry strip remains under a marker set on the shore itself.
    const gap = port ? portGap(extent!) : Math.max(measured ? 0.04 : 0, shore.distance * unit),
      // Beside the town a measured shore may turn back behind it, as round a cape.
      land = (along: number) => (measured ? gap - 0.9 * Math.max(0, Math.abs(along) - 0.12) : 0.04),
      // The shore comes to a port's quays and gently returns to its own line along the coast.
      own = (along: number) => (port ? Math.max(gap, Math.min(shore.distance * unit, gap + 0.2 * Math.max(0, Math.abs(along) - 0.08))) : gap),
      sampled = arc.map(({ along, across }, i): [number, number] => [along * unit, (measured ? across : smooth(i)) * unit]);
    line = (measured ? rounded(rounded(sampled)) : sampled).map(([along, across]) => [along, Math.max(land(along), own(along) + across)]);
    first = line[0][1];
    last = line[line.length - 1][1];
  } else if (port) {
    const gap = portGap(extent);
    const after = arc.findIndex(({ along }) => along >= 0);
    let atCenter = smooth(after === -1 ? arc.length - 1 : Math.max(0, after - 1));
    if (after > 0) {
      const before = arc[after - 1].along;
      atCenter += ((smooth(after) - atCenter) * -before) / (arc[after].along - before);
    }
    const bend = (offset: number) => Math.max(gap, gap + Math.min(0.11, (offset - atCenter) * 0.35));
    line = arc.map(({ along }, i) => [along * 0.4, bend(smooth(i))]);
    first = bend(arc[0].across);
    last = bend(arc[arc.length - 1].across);
  } else {
    // Older exports have no real scale. Use their relative distance from the burg.
    const gap = 0.12 + Math.min(0.15, shore.distance * 0.3);
    const bend = (offset: number) => Math.max(0.065, gap + Math.max(-0.11, Math.min(0.11, offset * 0.35)));
    line = arc.map(({ along }, i) => [along * 0.4, bend(smooth(i))]);
    first = bend(arc[0].across);
    last = bend(arc[arc.length - 1].across);
  }
  const a0 = Math.min(-2, line[0][0] - 1),
    a1 = Math.max(2, line[line.length - 1][0] + 1);
  const far = Math.max(2, ...line.map(([, across]) => across + 1));
  const start = point(a0, first),
    end = point(a1, last);
  const contour = line.map(([along, across]) => point(along, across));
  const ring = clipRingBox([start, ...contour, end, point(a1, far), point(a0, far), start], { x0: 0, y0: 0, x1: 1, y1: 1 });
  if (ring.length < 3) return;
  return { version: 1, lines: [{ points: ring.flat().map(v => Math.max(0, Math.min(1, v))), closed: true, flipped: true }] };
}
