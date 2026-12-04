/**
 * The fruiting bodies of a myconid dwelling as the Extra detail models them (craftedFungalDwelling.ts): one main fan and
 * two or three tiers of side fans round one stalk, or a low cuticle shell over a side cell. Every building detail and
 * the 2D plan sample these same bodies: a lower detail takes fewer points round each fan and fewer shell rings, never
 * another silhouette. Coordinates are local: x and y from the centre of the volume's ring, z above the volume's base.
 */
import type { Point, Vertex3 } from '../../../rust/bridge/housesContract';
import { hash } from './city3d/massing';
import { inRing } from './city3d/roofGeometry';
import type { RoofOutline } from './roofOutline';

/** Building details, finest first: Extra, the standard details, the overview of far blocks, the lowest detail. */
export type FungalDetail = 'extra' | 'standard' | 'overview' | 'low';
export type FungalVector = [number, number, number];

/** Myconid cultures whose dome and fungal volumes are fruiting bodies. */
export const isMyconidCulture = (culture: string): boolean => culture === 'myconid-colony' || culture === 'myconid';

/** Shell rings of a fan from its crown down to its stalk: share of the fan's radius, share of its lift, drop below the
 * rim in fan sizes. Ring FAN_RIM is the rim; the rings after it run under the cap. */
const FAN_RINGS = [
  [0.03, 0.73, 0],
  [0.29, 1, 0],
  [0.64, 0.65, 0],
  [0.91, 0.22, 0],
  [1, 0, 0],
  [0.975, 0, -0.075],
  [0.6, 0, -0.1],
  [0.15, 0, -0.18],
] as const;
export const FAN_RIM = 4;
/** Points round the main and side fans, and the shell rings kept, at each detail. */
const FAN_DETAIL: Record<FungalDetail, { main: number; side: number; rings: readonly number[] }> = {
  extra: { main: 28, side: 18, rings: [0, 1, 2, 3, 4, 5, 6, 7] },
  standard: { main: 14, side: 10, rings: [0, 1, 2, 3, 4, 5, 6, 7] },
  overview: { main: 10, side: 7, rings: [0, 1, 2, 4, 5, 7] },
  low: { main: 8, side: 6, rings: [1, 4, 7] },
};
/** Rows of a side cell's shell, from its raised rim up to its crown: ring scale, drift towards the lean in radii,
 * height in shares of the shell's rise. Row ANNEX_RIM is the widest. */
const ANNEX_ROWS = [
  [0.97, 0, -0.16],
  [1.055, 0, -0.12],
  [1.075, 0, 0.09],
  [0.82, -0.04, 0.29],
  [0.79, -0.045, 0.23],
  [0.64, -0.085, 0.47],
  [0.27, -0.17, 0.66],
] as const;
export const ANNEX_RIM = 2;
const ANNEX_DETAIL: Record<FungalDetail, readonly number[]> = { extra: [0, 1, 2, 3, 4, 5, 6], standard: [0, 1, 2, 3, 4, 5, 6], overview: [0, 2, 3, 5, 6], low: [0, 2, 6] };
/** Points kept round a side cell's ring at the lowest detail. */
export const LOW_RING_POINTS = 8;

export interface FungalFan {
  angle: number;
  size: number;
  /** Height of the rim above the base. */
  level: number;
  main: boolean;
  idx: number;
  /** Rise of the crown above the rim. */
  lift: number;
  /** Offset of the fan's centre from the stalk, along `angle`. */
  shift: number;
}
export interface FungalForm {
  cx: number;
  cy: number;
  /** Mean radius of the volume's ring. */
  r: number;
  /** Wall height: the stalk's top. */
  h: number;
  rise: number;
  seed: number;
  turn: number;
  oyster: boolean;
  tiered: boolean;
  /** Side fans first, then the main one (the order the Extra model draws them in). */
  fans: FungalFan[];
}

/** The bodies of the volume `id` over its ring, with its wall height and roof height (the seed is the volume's id). */
export function fungalForm(id: string, ring: readonly Point[], wall: number, roofHeight: number): FungalForm {
  const seed = hash(id) >>> 0,
    turn = ((seed % 8191) * Math.PI * 2) / 8191;
  const cx = ring.reduce((s, p) => s + p.x, 0) / ring.length,
    cy = ring.reduce((s, p) => s + p.y, 0) / ring.length;
  const r = ring.reduce((s, p) => s + Math.hypot(p.x - cx, p.y - cy), 0) / ring.length;
  const rise = Math.max(roofHeight, r * 0.26),
    oyster = seed % 3 !== 0,
    tiered = seed % 3 === 1,
    phases = 3 + (seed % 3);
  const fan = (angle: number, size: number, level: number, main: boolean, idx: number): FungalFan => ({ angle, size, level, main, idx, lift: rise * (main ? 0.78 : 0.32), shift: size * (main ? 0.24 : 0.72) });
  const fans: FungalFan[] = [];
  // Overlapping tiers share the same stem. Their high rims tilt in different directions.
  for (let j = 0; j < (tiered ? 3 : 2); j++) fans.push(fan(turn + ((j + 0.27) * 2 * Math.PI) / phases, r * (0.66 + ((seed >>> (j * 4)) & 3) * 0.046), wall + rise * (-0.02 + j * 0.16), false, j));
  fans.push(fan(turn, r * (oyster ? 0.86 : 0.92), wall + rise * (tiered ? 0.55 : 0.4), true, 5));
  return { cx, cy, r, h: wall, rise, seed, turn, oyster, tiered, fans };
}

/** A point of a fan at angle `a` and radius share `rad`, `z` above its rim: the rim waves and its surface ripples. */
export function fanPoint(form: FungalForm, fan: FungalFan, a: number, rad: number, z: number): FungalVector {
  const ct = Math.cos(a),
    st = Math.sin(a),
    ex = Math.cos(fan.angle),
    ey = Math.sin(fan.angle),
    size = fan.size,
    edge = 1 + 0.065 * Math.sin(3 * a + form.turn) + 0.038 * Math.cos(5 * a - fan.idx);
  const x = rad * size * edge * ct + fan.shift,
    y = rad * size * edge * st * (fan.main ? 0.75 : 0.63);
  return [ex * x - ey * y, ey * x + ex * y, fan.level + z + rad * size * (0.092 * ct + 0.055 * Math.sin(3 * a + form.turn)) + rad * rad * 0.045 * size * Math.sin(7 * a - fan.idx)];
}

/** The shell rings of a fan at a detail, and the index of each in FAN_RINGS. */
export function fanShell(form: FungalForm, fan: FungalFan, detail: FungalDetail): { rings: FungalVector[][]; kept: readonly number[] } {
  const d = FAN_DETAIL[detail],
    n = fan.main ? d.main : d.side;
  const rings = d.rings.map(k => {
    const [rad, lift, drop] = FAN_RINGS[k];
    return Array.from({ length: n }, (_, i) => fanPoint(form, fan, (i * 2 * Math.PI) / n, rad, lift * fan.lift + drop * fan.size));
  });
  return { rings, kept: d.rings };
}

/** The rows of a side cell's shell over its ring at a detail, and the index of each in ANNEX_ROWS. */
export function annexShell(form: FungalForm, ring: readonly Point[], detail: FungalDetail): { rows: FungalVector[][]; kept: readonly number[] } {
  const rot = ((form.seed % 797) * Math.PI * 2) / 797,
    dx = Math.cos(rot),
    dy = Math.sin(rot);
  const roofRise = Math.max(0.22, Math.min(form.rise * 0.6, form.r * 0.47));
  const kept = ANNEX_DETAIL[detail];
  const rows = kept.map(k => {
    const [scale, drift, up] = ANNEX_ROWS[k];
    return ring.map((p): FungalVector => {
      const x = p.x - form.cx,
        y = p.y - form.cy,
        t = Math.atan2(y, x);
      return [x * scale + dx * drift * form.r, y * scale + dy * drift * form.r, form.h + roofRise * (up + scale * (0.11 * Math.sin(t - rot) + 0.06 * Math.sin(3 * t + 0.8)))];
    });
  });
  return { rows, kept };
}

/** Parameters (0..1) of the stretches of segment a-b outside every ring of `covers`. */
function uncovered(a: Point, b: Point, covers: readonly (readonly Point[])[]): [number, number][] {
  const cuts = [0, 1],
    dx = b.x - a.x,
    dy = b.y - a.y;
  for (const ring of covers)
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i],
        q = ring[(i + 1) % ring.length],
        ex = q.x - p.x,
        ey = q.y - p.y,
        det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-12) continue;
      const t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / det,
        u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / det;
      if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t);
    }
  cuts.sort((s, t) => s - t);
  const out: [number, number][] = [];
  for (let k = 0; k + 1 < cuts.length; k++) {
    const t0 = cuts[k],
      t1 = cuts[k + 1];
    if (t1 - t0 < 1e-6) continue;
    const m = (t0 + t1) / 2,
      mid = { x: a.x + dx * m, y: a.y + dy * m };
    if (covers.some(ring => inRing(ring, mid))) continue;
    const last = out[out.length - 1];
    if (last && Math.abs(last[1] - t0) < 1e-9) last[1] = t1;
    else out.push([t0, t1]);
  }
  return out;
}

/** The plan of a myconid volume (2D maps), from the standard detail of its bodies: the faces that look up, z above
 * `base` (the building ground), each inking only the stretches of its body's rim no higher body covers; and the plan
 * outline of each body. Faces come lowest body first, so a higher body paints over a lower one. */
export function fungalPlan(id: string, ring: readonly Point[], wall: number, roofHeight: number, fruiting: boolean, base: number): { faces: { points: Vertex3[]; lines: RoofOutline }[]; outlines: Point[][] } {
  const form = fungalForm(id, ring, wall, roofHeight),
    at = (v: FungalVector): Vertex3 => ({ x: form.cx + v[0], y: form.cy + v[1], z: base + v[2] });
  const faces: { points: Vertex3[]; lines: RoofOutline }[] = [],
    outlines: Point[][] = [];
  if (!fruiting) {
    const { rows, kept } = annexShell(form, ring, 'standard'),
      first = kept.indexOf(ANNEX_RIM);
    for (let j = first + 1; j < rows.length; j++)
      for (let i = 0; i < ring.length; i++) {
        const k = (i + 1) % ring.length;
        faces.push({ points: [rows[j - 1][i], rows[j - 1][k], rows[j][k], rows[j][i]].map(at), lines: j === first + 1 ? [[0, 0, 1]] : [] });
      }
    faces.push({ points: rows[rows.length - 1].map(at), lines: [] });
    outlines.push(rows[first].map(at));
    return { faces, outlines };
  }
  const bodies = form.fans
    .map(fan => {
      const { rings, kept } = fanShell(form, fan, 'standard'),
        rim = kept.indexOf(FAN_RIM);
      return { rings: rings.slice(0, rim + 1).map(r => r.map(at)), top: fan.level + fan.lift };
    })
    .sort((a, b) => a.top - b.top);
  for (const body of bodies) outlines.push(body.rings[body.rings.length - 1]);
  bodies.forEach((body, k) => {
    const rings = body.rings,
      n = rings[0].length,
      higher = outlines.slice(k + 1);
    faces.push({ points: rings[0], lines: [] });
    for (let b = 0; b + 1 < rings.length; b++)
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n,
          rim = b + 2 === rings.length;
        // Side 1 runs along the outer ring: on the rim, inked where no higher body covers it.
        faces.push({ points: [rings[b][i], rings[b + 1][i], rings[b + 1][j], rings[b][j]], lines: rim ? uncovered(rings[b + 1][i], rings[b + 1][j], higher).map(([t0, t1]): [number, number, number] => [1, t0, t1]) : [] });
      }
  });
  return { faces, outlines };
}
