/**
 * Parchment tree brushes: engraved ink tree motifs as one GPU atlas, for the parchment woods drawn in the ground
 * (paperMarks.glsl) and for the brushed crowns of the 3D trees.
 *
 * uPaperBrushes (RGBA8: R ink, G crown fill, B 0, A 0): PAPER_BRUSH_COUNT brushes, 16 columns, four levels of 8, 16, 32 and
 * 64 px cells stacked top to bottom, level L at row PAPER_BRUSH_ROWS * 8 * (2^L - 1) (the painted atlas layout). Each motif
 * is centred in its cell, its crown spanning PAPER_BRUSH_SPAN of the cell side.
 *
 * Broadleaf, fruit, plan-view conifer and clump motifs are the engraved sheet of parchmentTrees.ts (assets/parchment-trees.json);
 * palm, dead and shrub motifs, which that sheet lacks, are drawn here as pen strokes in the same weight.
 */
import { unzlibSync } from 'fflate';
import sheet from '../../../assets/parchment-trees.json';
import type { GroundTextureData } from '../../module';

/** Families and their brush range in the atlas (brush id = first + variant). Sheet cells 8, 14, 20 and 34 have open
 * outlines (PROVENANCE.md) and are left out. */
const SHEET_FAMILIES = {
  broadleaf: [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 15, 16, 17],
  fruit: [18, 19, 21, 22, 23],
  conifer: [24, 25, 26],
  clump: [30, 31, 32, 33, 35],
} as const;
const DRAWN_FAMILIES = ['palm', 'dead', 'shrub'] as const;
const DRAWN_VARIANTS = 4;

export type PaperBrushFamily = keyof typeof SHEET_FAMILIES | (typeof DRAWN_FAMILIES)[number];

export const PAPER_BRUSH_FAMILIES: Readonly<Record<PaperBrushFamily, Readonly<{ first: number; count: number }>>> = (() => {
  const out: Partial<Record<PaperBrushFamily, { first: number; count: number }>> = {};
  let first = 0;
  for (const [name, cells] of Object.entries(SHEET_FAMILIES)) {
    out[name as PaperBrushFamily] = { first, count: cells.length };
    first += cells.length;
  }
  for (const name of DRAWN_FAMILIES) {
    out[name] = { first, count: DRAWN_VARIANTS };
    first += DRAWN_VARIANTS;
  }
  return out as Record<PaperBrushFamily, { first: number; count: number }>;
})();

export const PAPER_BRUSH_COUNT = Object.values(PAPER_BRUSH_FAMILIES).reduce((n, f) => n + f.count, 0);
const COLUMNS = 16;
export const PAPER_BRUSH_ROWS = Math.ceil(PAPER_BRUSH_COUNT / COLUMNS);
const SMALLEST = 8;
const LEVELS = 4;
const TOP = SMALLEST << (LEVELS - 1);
/** The crown's share of the cell side (the sheet's motifs fill about 0.92 of theirs). */
export const PAPER_BRUSH_SPAN = 0.92;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const hash = (i: number, salt: number) => {
  let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

/** Distance from p to segment ab. */
function segment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax,
    dy = by - ay,
    t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

type Stroke = readonly [ax: number, ay: number, bx: number, by: number, width: number];

/** A drawn motif in crown units (radius 1): its pen strokes and the crown fill as a signed distance (negative inside). */
interface Motif {
  strokes: Stroke[];
  fill(x: number, y: number): number;
}

function palm(v: number): Motif {
  const strokes: Stroke[] = [],
    fronds = 7 + (v % 2),
    turn = hash(v, 1) * Math.PI * 2;
  const tips: [number, number][] = [];
  for (let k = 0; k < fronds; k++) {
    const a = turn + (k / fronds) * Math.PI * 2 + (hash(v * 13 + k, 2) - 0.5) * 0.4,
      length = 0.82 + 0.14 * hash(v * 13 + k, 3),
      bend = 0.28 * (hash(v * 13 + k, 4) - 0.5);
    // A frond: a curved rib in four pieces, with leaflets on both sides that shorten toward its tip.
    let [x, y] = [0, 0];
    for (let s = 1; s <= 4; s++) {
      const r = (length * s) / 4,
        b = a + bend * s;
      const nx = Math.cos(b) * r,
        ny = Math.sin(b) * r;
      strokes.push([x, y, nx, ny, 0.05]);
      const side = 0.2 * (1 - s / 5);
      for (const sign of [-1, 1]) strokes.push([nx, ny, nx + (Math.cos(b + sign * 2.3) * side), ny + Math.sin(b + sign * 2.3) * side, 0.03]);
      [x, y] = [nx, ny];
    }
    tips.push([x, y]);
  }
  return {
    strokes,
    // The fronds' spread: a star hull, solid near the crown.
    fill: (x, y) => {
      const r = Math.hypot(x, y),
        a = Math.atan2(y, x) - turn;
      return r - (0.45 + 0.4 * Math.abs(Math.cos((a * fronds) / 2)));
    },
  };
}

function dead(v: number): Motif {
  const strokes: Stroke[] = [],
    turn = hash(v, 11) * Math.PI * 2,
    limbs = 5 + (v % 3);
  // Seen from above: bare limbs from the trunk, each forking twice, thinner at every fork.
  const grow = (x: number, y: number, a: number, length: number, width: number, depth: number, seed: number): void => {
    const ex = x + Math.cos(a) * length,
      ey = y + Math.sin(a) * length;
    strokes.push([x, y, ex, ey, width]);
    if (depth === 0) return;
    for (const sign of [-1, 1]) grow(ex, ey, a + sign * (0.35 + 0.35 * hash(seed, depth + (sign > 0 ? 7 : 3))), length * (0.55 + 0.15 * hash(seed, depth + 21)), width * 0.62, depth - 1, seed * 3 + (sign > 0 ? 2 : 1));
  };
  for (let k = 0; k < limbs; k++) grow(0, 0, turn + (k / limbs) * Math.PI * 2 + (hash(v * 17 + k, 12) - 0.5) * 0.5, 0.38 + 0.1 * hash(v * 17 + k, 13), 0.075, 2, v * 31 + k);
  strokes.push([0, 0, 0.001, 0, 0.12]);
  return { strokes, fill: () => 1 };
}

function shrub(v: number): Motif {
  const lobes = 6 + (v % 3),
    phase = hash(v, 21) * Math.PI * 2,
    squash = 0.85 + 0.15 * hash(v, 22);
  const radius = (a: number) => 0.62 + 0.1 * Math.abs(Math.sin(((a + phase) * lobes) / 2)) + 0.06 * Math.sin(2 * a + 3 * phase);
  const strokes: Stroke[] = [];
  // The scalloped outline as short pen strokes, then a few inner twig ticks.
  const steps = 48;
  for (let k = 0; k < steps; k++) {
    const a0 = (k / steps) * Math.PI * 2,
      a1 = ((k + 1) / steps) * Math.PI * 2;
    strokes.push([Math.cos(a0) * radius(a0), Math.sin(a0) * radius(a0) * squash, Math.cos(a1) * radius(a1), Math.sin(a1) * radius(a1) * squash, 0.045]);
  }
  for (let k = 0; k < 4; k++) {
    const a = phase + k * 1.7,
      r = 0.2 + 0.2 * hash(v * 7 + k, 23);
    strokes.push([Math.cos(a) * r, Math.sin(a) * r * squash, Math.cos(a + 0.5) * (r + 0.16), Math.sin(a + 0.5) * (r + 0.16) * squash, 0.03]);
  }
  return {
    strokes,
    fill: (x, y) => {
      const a = Math.atan2(y / squash, x);
      return Math.hypot(x, y / squash) - radius(a);
    },
  };
}

/** A drawn motif rasterised into a `size` px cell: ink and fill bytes, antialiased over one pixel. */
function rasterise(motif: Motif, size: number, out: Uint8Array, stride: number, x0: number, y0: number): void {
  const unit = (size * PAPER_BRUSH_SPAN) / 2,
    centre = size / 2;
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const x = (i + 0.5 - centre) / unit,
        y = (j + 0.5 - centre) / unit;
      let ink = 0;
      for (const [ax, ay, bx, by, w] of motif.strokes) ink = Math.max(ink, 1 - smooth(-0.5, 0.5, (segment(x, y, ax, ay, bx, by) - w) * unit));
      const fill = 1 - smooth(-0.5, 0.5, motif.fill(x, y) * unit);
      const o = ((y0 + j) * stride + x0 + i) * 4;
      out[o] = Math.round(255 * ink);
      out[o + 1] = Math.round(255 * fill);
    }
}

/** A sheet cell (96 px, ink and fill) resampled into a `size` px cell by area averaging. */
function resampleSheet(masks: Uint8Array, cell: number, size: number, out: Uint8Array, stride: number, x0: number, y0: number): void {
  const n = sheet.size,
    ratio = n / size;
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      let ink = 0,
        fill = 0,
        weight = 0;
      for (let sy = Math.floor(j * ratio); sy < Math.min(n, Math.ceil((j + 1) * ratio)); sy++)
        for (let sx = Math.floor(i * ratio); sx < Math.min(n, Math.ceil((i + 1) * ratio)); sx++) {
          const w = Math.max(0, Math.min(sx + 1, (i + 1) * ratio) - Math.max(sx, i * ratio)) * Math.max(0, Math.min(sy + 1, (j + 1) * ratio) - Math.max(sy, j * ratio));
          const at = cell * n * n * 2 + (sy * n + sx) * 2;
          ink += w * masks[at];
          fill += w * masks[at + 1];
          weight += w;
        }
      const o = ((y0 + j) * stride + x0 + i) * 4;
      out[o] = Math.round(ink / weight);
      out[o + 1] = Math.round(fill / weight);
    }
}

/** Box-halves one level (ink and fill both mean coverage). */
function halve(data: Uint8Array, width: number, height: number): Uint8Array {
  const w = width / 2,
    h = height / 2,
    out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 2; c++) {
        const at = (a: number, b: number) => data[((2 * y + b) * width + 2 * x + a) * 4 + c];
        out[(y * w + x) * 4 + c] = Math.round((at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4);
      }
  return out;
}

let atlas: GroundTextureData | undefined;

/** The parchment brush atlas (see the file comment), built once on first use. */
export function paperBrushAtlas(): GroundTextureData {
  if (atlas) return atlas;
  const masks = unzlibSync(Uint8Array.from(atob(sheet.zlib), c => c.charCodeAt(0)));
  const topWidth = COLUMNS * TOP,
    topHeight = PAPER_BRUSH_ROWS * TOP;
  const levels: Uint8Array[] = [];
  levels[LEVELS - 1] = new Uint8Array(topWidth * topHeight * 4);
  let brush = 0;
  const place = () => [(brush % COLUMNS) * TOP, Math.floor(brush / COLUMNS) * TOP] as const;
  for (const cells of Object.values(SHEET_FAMILIES))
    for (const cell of cells) {
      const [x, y] = place();
      resampleSheet(masks, cell, TOP, levels[LEVELS - 1], topWidth, x, y);
      brush++;
    }
  for (const draw of [palm, dead, shrub])
    for (let v = 0; v < DRAWN_VARIANTS; v++) {
      const [x, y] = place();
      rasterise(draw(v), TOP, levels[LEVELS - 1], topWidth, x, y);
      brush++;
    }
  for (let l = LEVELS - 2; l >= 0; l--) levels[l] = halve(levels[l + 1], COLUMNS * (SMALLEST << (l + 1)), PAPER_BRUSH_ROWS * (SMALLEST << (l + 1)));
  const height = PAPER_BRUSH_ROWS * SMALLEST * (2 ** LEVELS - 1);
  const data = new Uint8Array(topWidth * height * 4);
  for (let l = 0; l < LEVELS; l++) {
    const cell = SMALLEST << l,
      width = COLUMNS * cell,
      top = PAPER_BRUSH_ROWS * SMALLEST * (2 ** l - 1);
    for (let y = 0; y < PAPER_BRUSH_ROWS * cell; y++) data.set(levels[l].subarray(y * width * 4, (y + 1) * width * 4), (top + y) * topWidth * 4);
  }
  return (atlas = { name: 'uPaperBrushes', width: topWidth, height, format: 'rgba8', data, filter: 'nearest' });
}
