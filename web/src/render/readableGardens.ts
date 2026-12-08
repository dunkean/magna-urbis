/**
 * Readable kitchen gardens: the beds of each garden parcel and its paths (from the nearest house to the fence, then
 * across the garden), as butt-ended strokes in metres. Built once per town scene in spatial chunks (`townGardens`) and
 * drawn chunk by chunk (paths, then beds) by both town renderers: the Canvas town (city/canvas/town.ts) and the GPU town (city/gl/renderer.ts, as stroke instances).
 * The colours are the look's (city/planLook.ts `gardenPaint`); when they show, `gardenBedsShown`.
 */
import type { Point, Shape } from '../../../rust/bridge/urban';
import type { CityParcel } from './city/model/contract';
import { polygonContains, polygonCentroid } from '../gen/core/geom';

/** Stroke widths (m): paths, and beds (1.5 × 3 m, drawn as their centreline). */
export const GARDEN_PATH_WIDTH = 1.1,
  GARDEN_BED_WIDTH = 1.5;
const BED_LENGTH = 3;
export interface GardenDetails {
  /** Where the path enters through the house-side fence. */
  entry: Point;
  /** The path across the garden (from `entry` to the far fence), then the link from the house to `entry`. */
  paths: Point[][];
  /** Bed centrelines, along the path. */
  beds: Point[][];
}

/** Distance along `from + t·dir` to the first ring edge it crosses past the start (Infinity: none). */
function exitDistance(rings: readonly (readonly Point[])[], from: Point, dir: Point): number {
  let best = Infinity;
  for (const ring of rings)
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i],
        b = ring[(i + 1) % ring.length],
        ex = b.x - a.x,
        ey = b.y - a.y,
        den = dir.x * ey - dir.y * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((a.x - from.x) * ey - (a.y - from.y) * ex) / den,
        s = ((a.x - from.x) * dir.y - (a.y - from.y) * dir.x) / den;
      if (t > 0.05 && s >= 0 && s <= 1) best = Math.min(best, t);
    }
  return best;
}

/** A kitchen garden's path enters through its house-side fence; short beds flank it. */
export function gardenDetails(shape: Shape, house: Point): GardenDetails {
  const ring = shape.outer,
    center = polygonCentroid(ring);
  let entry = ring[0],
    distance = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      dx = b.x - a.x,
      dy = b.y - a.y;
    const t = Math.max(0.1, Math.min(0.9, ((house.x - a.x) * dx + (house.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const p = { x: a.x + t * dx, y: a.y + t * dy },
      d = Math.hypot(p.x - house.x, p.y - house.y);
    if (d < distance) {
      distance = d;
      entry = p;
    }
  }
  const length = Math.hypot(center.x - entry.x, center.y - entry.y) || 1;
  const v = { x: (center.x - entry.x) / length, y: (center.y - entry.y) / length },
    u = { x: v.y, y: -v.x };
  const at = (x: number, y: number): Point => ({ x: entry.x + u.x * x + v.x * y, y: entry.y + u.y * x + v.y * y });
  const inside = (p: Point): boolean => polygonContains(ring, p) && !(shape.holes ?? []).some(h => polygonContains(h, p));
  const span = Math.max(...ring.map(p => Math.hypot(p.x - entry.x, p.y - entry.y)));
  const across = Math.min(span, exitDistance([ring, ...(shape.holes ?? [])], entry, v));
  const beds: Point[][] = [];
  // Bounded work on unusually large garden reserves; normal beds stay 1.5 × 3 m.
  const step = Math.max(4.2, span / 45);
  for (let y = 2; y < span; y += step)
    for (let x = -span; x < span; x += Math.max(2.6, span / 45)) {
      if (Math.abs(x + 0.75) < 1.8) continue;
      const corners = [at(x, y), at(x + GARDEN_BED_WIDTH, y), at(x + GARDEN_BED_WIDTH, y + BED_LENGTH), at(x, y + BED_LENGTH)];
      if (corners.every(inside) && inside(at(x + 0.75, y + 1.5))) beds.push([at(x + 0.75, y), at(x + 0.75, y + BED_LENGTH)]);
    }
  return {
    entry,
    paths: [
      [entry, at(0, across)],
      [house, entry],
    ],
    beds,
  };
}

/** The gardens of a town by 512 m cell of their centre: their strokes, and the box those strokes cover (minX, minY,
 * maxX, maxY, widths included), by which both renderers cull. */
export interface GardenChunk {
  box: [number, number, number, number];
  paths: Point[][];
  beds: Point[][];
}
const CELL = 512;
/** The chunks of a town's gardens, each garden's house the nearest built lot of its block. Kept per parcel list: one
 * pass per town scene. */
const towns = new WeakMap<readonly CityParcel[], readonly GardenChunk[]>();
export function townGardens(parcels: readonly CityParcel[]): readonly GardenChunk[] {
  const kept = towns.get(parcels);
  if (kept) return kept;
  const homes = new Map<string, Point[]>();
  for (const p of parcels)
    if (p.use === 'plot' || p.use === 'compound' || p.use === 'court') {
      const key = `${p.layout}:${p.block}`;
      let list = homes.get(key);
      if (!list) homes.set(key, (list = []));
      list.push(polygonCentroid((p.source.envelope ?? p.shape).outer));
    }
  const cells = new Map<string, GardenChunk>(),
    pad = Math.max(GARDEN_PATH_WIDTH, GARDEN_BED_WIDTH) / 2;
  for (const garden of parcels) {
    if (garden.use !== 'garden') continue;
    const center = polygonCentroid(garden.shape.outer);
    let house: Point | undefined,
      best = Infinity;
    for (const h of homes.get(`${garden.layout}:${garden.block}`) ?? []) {
      const d = Math.hypot(h.x - center.x, h.y - center.y);
      if (d < best) {
        best = d;
        house = h;
      }
    }
    if (!house) continue;
    const g = gardenDetails(garden.shape, house),
      key = `${Math.floor(center.x / CELL)}:${Math.floor(center.y / CELL)}`;
    let chunk = cells.get(key);
    if (!chunk) cells.set(key, (chunk = { box: [Infinity, Infinity, -Infinity, -Infinity], paths: [], beds: [] }));
    chunk.paths.push(...g.paths);
    chunk.beds.push(...g.beds);
    for (const line of [...g.paths, ...g.beds])
      for (const p of line) {
        chunk.box[0] = Math.min(chunk.box[0], p.x - pad);
        chunk.box[1] = Math.min(chunk.box[1], p.y - pad);
        chunk.box[2] = Math.max(chunk.box[2], p.x + pad);
        chunk.box[3] = Math.max(chunk.box[3], p.y + pad);
      }
  }
  const out = [...cells.values()];
  towns.set(parcels, out);
  return out;
}
