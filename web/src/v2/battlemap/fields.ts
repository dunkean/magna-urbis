/**
 * The scene of a battlemap baked to rasters the shaders read (shaders.ts): signed distance to the banks, flow, crowns and
 * roofs, and the sway of the trees and hulls. Pure: no DOM, no GL.
 */
import type { BattlemapScene, Domain, Frame, Ring } from './scene';

export interface FieldGrid {
  frame: Frame;
  w: number;
  h: number;
  /** Texels per metre. */
  scale: number;
}
export function fieldGrid(frame: Frame, perMetre = 4, most = 2048): FieldGrid {
  const scale = Math.min(perMetre, most / Math.max(frame.width, frame.height));
  return { frame, scale, w: Math.max(2, Math.round(frame.width * scale)), h: Math.max(2, Math.round(frame.height * scale)) };
}

/** Visits the texels of an even-odd domain, row by row. */
export function eachInside(grid: FieldGrid, domain: Domain, visit: (index: number) => void): void {
  const { frame, scale, w, h } = grid;
  let top = Infinity,
    bottom = -Infinity;
  for (const ring of domain)
    for (let i = 1; i < ring.length; i += 2) {
      top = Math.min(top, ring[i]);
      bottom = Math.max(bottom, ring[i]);
    }
  const first = Math.max(0, Math.floor((top - frame.y0) * scale - 0.5)),
    last = Math.min(h - 1, Math.ceil((bottom - frame.y0) * scale));
  const crossings: number[] = [];
  for (let row = first; row <= last; row++) {
    const y = frame.y0 + (row + 0.5) / scale;
    crossings.length = 0;
    for (const ring of domain)
      for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
        const ay = ring[j + 1],
          by = ring[i + 1];
        if (ay > y !== by > y) crossings.push(ring[j] + ((ring[i] - ring[j]) * (y - ay)) / (by - ay));
      }
    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const from = Math.max(0, Math.ceil((crossings[k] - frame.x0) * scale - 0.5)),
        to = Math.min(w - 1, Math.ceil((crossings[k + 1] - frame.x0) * scale - 0.5) - 1);
      for (let col = from; col <= to; col++) visit(row * w + col);
    }
  }
}
/** Visits the texels within `reach` metres of a point, with the offset from it in metres. */
function eachAround(grid: FieldGrid, x: number, y: number, reach: number, visit: (index: number, dx: number, dy: number) => void): void {
  const { frame, scale, w, h } = grid,
    c0 = Math.max(0, Math.floor((x - reach - frame.x0) * scale)),
    c1 = Math.min(w - 1, Math.ceil((x + reach - frame.x0) * scale)),
    r0 = Math.max(0, Math.floor((y - reach - frame.y0) * scale)),
    r1 = Math.min(h - 1, Math.ceil((y + reach - frame.y0) * scale));
  for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) visit(row * w + col, frame.x0 + (col + 0.5) / scale - x, frame.y0 + (row + 0.5) / scale - y);
}

/** Distance (texels) of every texel to the nearest one where `mask` equals `target` (Felzenszwalb and Huttenlocher). */
export function distanceTo(mask: Uint8Array, w: number, h: number, target: 0 | 1): Float32Array {
  const FAR = 1e12,
    out = new Float32Array(w * h),
    longest = Math.max(w, h),
    line = new Float64Array(longest),
    sites = new Int32Array(longest),
    bounds = new Float64Array(longest + 1);
  for (let i = 0; i < out.length; i++) out[i] = mask[i] === target ? 0 : FAR;
  const pass = (start: number, step: number, n: number): void => {
    for (let i = 0; i < n; i++) line[i] = out[start + i * step];
    let k = 0;
    sites[0] = 0;
    bounds[0] = -Infinity;
    bounds[1] = Infinity;
    for (let q = 1; q < n; q++) {
      let s: number;
      do {
        const v = sites[k];
        s = (line[q] + q * q - line[v] - v * v) / (2 * (q - v));
      } while (s <= bounds[k] && --k >= 0);
      k++;
      sites[k] = q;
      bounds[k] = s;
      bounds[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (bounds[k + 1] < q) k++;
      out[start + q * step] = (q - sites[k]) ** 2 + line[sites[k]];
    }
  };
  for (let x = 0; x < w; x++) pass(x, w, h);
  for (let y = 0; y < h; y++) pass(y * w, 1, w);
  for (let i = 0; i < out.length; i++) out[i] = Math.sqrt(out[i]);
  return out;
}

/** Reach of the signed distance kept in the texture (m). */
export const BANK_REACH = 8;
export interface SceneFields {
  grid: FieldGrid;
  /** Signed distance to the bank (m), negative in the water; +BANK_REACH everywhere when the scene has none. */
  bank: Float32Array;
  /** RGBA: flow x, flow y (unit vector downstream, 0 in still water), standing crop 0..1, crown weight (+) or roof (-). */
  ground: Int8Array;
  /** RGBA: cosine and sine parts of the two sway waves, summed over the crowns and hulls. */
  sway: Int8Array;
  hasWater: boolean;
}
const snorm = (value: number): number => Math.round(Math.max(-1, Math.min(1, value)) * 127);
/** Weight of a crown's motion at `d` radii of its centre: flat in the middle, null with its slope at the edge, so that the
 * warped picture joins the still one without a seam. */
export const crownWeight = (d: number): number => (d >= 1 ? 0 : (1 - d * d) ** 2);
/** Water kept around a hull moves with it, over this distance (m). */
const HULL_MARGIN = 0.7,
  HULL_SWAY = 0.3;

export function bakeFields(scene: BattlemapScene, grid: FieldGrid): SceneFields {
  const { w, h, scale } = grid,
    size = w * h,
    wet = new Uint8Array(size),
    flowX = new Float32Array(size),
    flowY = new Float32Array(size);
  for (const domain of scene.waters) eachInside(grid, domain, i => (wet[i] = 1));
  for (const [x0, y0, x1, y1, w0, w1] of scene.rivers) {
    const dx = x1 - x0,
      dy = y1 - y0,
      length = Math.hypot(dx, dy);
    if (!length) continue;
    const half = Math.max(w0, w1) / 2,
      reach = half + 3;
    eachAround(grid, (x0 + x1) / 2, (y0 + y1) / 2, length / 2 + reach, (i, mx, my) => {
      const t = Math.max(0, Math.min(1, ((mx + dx / 2) * dx + (my + dy / 2) * dy) / (length * length))),
        d = Math.hypot(mx + dx / 2 - dx * t, my + dy / 2 - dy * t);
      if (d > reach) return;
      if (d <= (w0 + (w1 - w0) * t) / 2) wet[i] = 1;
      const weight = length / (0.5 + d * d);
      flowX[i] += (dx / length) * weight;
      flowY[i] += (dy / length) * weight;
    });
  }
  const hasWater = wet.includes(1),
    bank = new Float32Array(size).fill(BANK_REACH);
  if (hasWater) {
    const toWater = distanceTo(wet, w, h, 1),
      toLand = distanceTo(wet, w, h, 0);
    for (let i = 0; i < size; i++) bank[i] = Math.max(-BANK_REACH, Math.min(BANK_REACH, (toWater[i] - toLand[i]) / scale));
  }

  const crown = new Float32Array(size),
    total = new Float32Array(size),
    waves = new Float32Array(size * 4);
  const swing = (i: number, weight: number, a: number, b: number): void => {
    waves[4 * i] += weight * Math.cos(a);
    waves[4 * i + 1] += weight * Math.sin(a);
    waves[4 * i + 2] += weight * Math.cos(b);
    waves[4 * i + 3] += weight * Math.sin(b);
  };
  scene.crowns.forEach(([x, y, r], n) => {
    const a = n * 2.39996,
      b = n * 4.1327 + 1;
    eachAround(grid, x, y, r, (i, dx, dy) => {
      const weight = crownWeight(Math.hypot(dx, dy) / r);
      if (!weight) return;
      crown[i] = Math.max(crown[i], weight);
      total[i] += weight;
      swing(i, weight, a, b);
    });
  });
  // Where crowns overlap their motions average: the sum stays under one crown's reach and stays continuous.
  for (let i = 0; i < size; i++) if (total[i] > 1) for (let k = 0; k < 4; k++) waves[4 * i + k] /= total[i];
  scene.boats.forEach((hull, n) => {
    for (const [i, weight] of hullWeights(grid, hull)) if (!crown[i]) swing(i, weight * HULL_SWAY, n * 1.7, n * 2.9 + 1);
  });

  const roof = new Uint8Array(size);
  for (const building of scene.buildings) eachInside(grid, building.rings, i => (roof[i] = 1));
  const crop = cropWeights(scene.crops ?? [], grid),
    ground = new Int8Array(size * 4),
    sway = new Int8Array(size * 4);
  for (let i = 0; i < size; i++) {
    const flow = Math.hypot(flowX[i], flowY[i]);
    if (flow) {
      ground[4 * i] = snorm(flowX[i] / flow);
      ground[4 * i + 1] = snorm(flowY[i] / flow);
    }
    ground[4 * i + 2] = snorm(crop[i]);
    ground[4 * i + 3] = snorm(crown[i] || -roof[i]);
    for (let k = 0; k < 4; k++) sway[4 * i + k] = snorm(waves[4 * i + k]);
  }
  return { grid, bank, ground, sway, hasWater };
}

/** Crops stand still at the edge of their plot and move freely this far inside it (m). */
const CROP_EDGE = 1.4;
function cropWeights(crops: readonly Domain[], grid: FieldGrid): Float32Array {
  const { w, h, scale } = grid,
    sown = new Uint8Array(w * h);
  for (const plot of crops) eachInside(grid, plot, i => (sown[i] = 1));
  if (!sown.includes(1)) return new Float32Array(w * h);
  // Neighbouring strips are one field for the wind.
  return distanceTo(sown, w, h, 0).map(d => Math.min(1, d / scale / CROP_EDGE));
}

function hullWeights(grid: FieldGrid, hull: Ring): Map<number, number> {
  const xs = hull.filter((_, i) => !(i & 1)),
    ys = hull.filter((_, i) => i & 1),
    out = new Map<number, number>(),
    cx = (Math.min(...xs) + Math.max(...xs)) / 2,
    cy = (Math.min(...ys) + Math.max(...ys)) / 2,
    reach = Math.hypot(Math.max(...xs) - cx, Math.max(...ys) - cy) + HULL_MARGIN;
  eachAround(grid, cx, cy, reach, (i, dx, dy) => {
    let d = Infinity;
    for (let k = 0, j = hull.length - 2; k < hull.length; j = k, k += 2) {
      const ex = hull[k] - hull[j],
        ey = hull[k + 1] - hull[j + 1],
        px = cx + dx - hull[j],
        py = cy + dy - hull[j + 1],
        t = Math.max(0, Math.min(1, (px * ex + py * ey) / (ex * ex + ey * ey || 1)));
      d = Math.min(d, Math.hypot(px - ex * t, py - ey * t));
    }
    if (d < HULL_MARGIN) out.set(i, (1 - (d / HULL_MARGIN) ** 2) ** 2);
  });
  eachInside(grid, [hull], i => out.set(i, 1));
  return out;
}

/** Bilinear value of a field at a point of the map. */
export function sampleField(grid: FieldGrid, field: ArrayLike<number>, x: number, y: number, stride = 1, offset = 0): number {
  const { frame, scale, w, h } = grid,
    u = Math.max(0, Math.min(w - 1.001, (x - frame.x0) * scale - 0.5)),
    v = Math.max(0, Math.min(h - 1.001, (y - frame.y0) * scale - 0.5)),
    i = Math.floor(u),
    j = Math.floor(v),
    s = u - i,
    t = v - j,
    at = (col: number, row: number): number => field[(row * w + col) * stride + offset];
  return (at(i, j) * (1 - s) + at(i + 1, j) * s) * (1 - t) + (at(i, j + 1) * (1 - s) + at(i + 1, j + 1) * s) * t;
}
