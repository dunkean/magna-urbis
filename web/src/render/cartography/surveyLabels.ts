/**
 * Survey labels of the technical sheets, in the map's own text layer: lot numbers and block letters of a town plan,
 * spot heights and the heights written along the index contours. A style asks for them by giving their ink
 * (`Palette.lab.lots`, `heights`, `contourHeights`). Each set is built once per town or terrain; zoom ranges keep
 * them out of the views where they would not read.
 */
import type { CityParcel, CityScene } from '../city/model/contract';
import type { MapLabel } from '../mapLabels';
import type { KindStyle } from '../labelStyles';
import type { Palette } from '../styles';
import { textStyle, type TextSettings } from '../textLayer';
import { METRES_PER_UNIT, type DistanceUnit } from '../../gen/units';

/** The height grid of the map: `side` × `side` samples over `size` metres. */
export interface HeightGrid {
  data: Float32Array;
  side: number;
  size: number;
}

const BASE: KindStyle = { shape: 'point', italic: false, bold: false, caps: 'none', spacing: 0, stretch: 0, color: '#000000', sizeM: 0, minPx: 9, maxPx: 9, minScale: 0, maxScale: Infinity, priority: 8 };
type Ring = readonly { x: number; y: number }[];

/** Area centroid of a ring and its area (m²). */
function centroid(ring: Ring): { x: number; y: number; area: number } | undefined {
  let a = 0,
    x = 0,
    y = 0;
  const o = ring[0];
  for (let i = 1; i + 1 < ring.length; i++) {
    const ux = ring[i].x - o.x,
      uy = ring[i].y - o.y,
      vx = ring[i + 1].x - o.x,
      vy = ring[i + 1].y - o.y,
      cross = ux * vy - uy * vx;
    a += cross;
    x += cross * (ux + vx);
    y += cross * (uy + vy);
  }
  return Math.abs(a) > 1e-6 ? { x: o.x + x / (3 * a), y: o.y + y / (3 * a), area: Math.abs(a) / 2 } : undefined;
}
/** 0 → A, 25 → Z, 26 → AA. */
export function blockLetters(index: number): string {
  let out = '';
  for (let n = index; n >= 0; n = Math.floor(n / 26) - 1) out = String.fromCharCode(65 + (n % 26)) + out;
  return out;
}
const LOTS = new Set(['plot', 'compound', 'court', 'garden']);
/** Smallest lot that takes a number, m². */
const LOT_AREA = 30;

const lots = new WeakMap<CityScene, { key: string; labels: MapLabel[] }>();
/** Block letters, then the lots of each block numbered in plan order. */
export function lotLabels(scene: CityScene, text: Readonly<TextSettings>, pal: Palette): MapLabel[] {
  const ink = pal.lab.lots;
  if (!ink || !text.visible || !text.groups.city) return [];
  const key = JSON.stringify([ink, pal.fontFamily, pal.lab.halo, pal.ink, text]),
    old = lots.get(scene);
  if (old?.key === key) return old.labels;
  const labels: MapLabel[] = [],
    numbered = textStyle({ ...BASE, color: ink, sizeM: 2.1, minPx: 8, maxPx: 12, minScale: 2.2 }, text, pal),
    lettered = textStyle({ ...BASE, color: pal.ink, italic: true, bold: true, sizeM: 11, minPx: 11, maxPx: 22, minScale: 0.95, priority: 12 }, text, pal),
    blocks = new Map<string, CityParcel[]>();
  for (const p of scene.parcels) {
    if (!LOTS.has(p.use)) continue;
    const id = `${p.layout}:${p.block}`,
      held = blocks.get(id);
    if (held) held.push(p);
    else blocks.set(id, [p]);
  }
  let letter = 0;
  for (const [id, parcels] of blocks) {
    let n = 0,
      sx = 0,
      sy = 0,
      area = 0;
    for (const p of parcels) {
      const c = centroid(p.shape.outer);
      if (!c) continue;
      sx += c.x * c.area;
      sy += c.y * c.area;
      area += c.area;
      n++;
      if (c.area >= LOT_AREA) labels.push({ id: `lot:${id}:${n}`, kind: 'building', text: String(n), x: c.x, y: c.y, st: numbered, manual: true });
    }
    if (n > 1) labels.push({ id: `block:${id}`, kind: 'quarter', text: blockLetters(letter++), x: sx / area, y: sy / area, st: { ...lettered, shape: 'point' }, manual: true });
  }
  lots.set(scene, { key, labels });
  return labels;
}

/** Cells across the map searched for one label each, and the zoom from which they show. */
const TIERS = [
  { cells: 5, minScale: 0 },
  { cells: 14, minScale: 0.2 },
  { cells: 36, minScale: 0.62 },
] as const;
/** Half length of the contour piece a height is written along, in map cells of its tier. */
const PIECE = 0.24;

const heightSets = new WeakMap<Float32Array, { key: string; labels: MapLabel[] }>();
/** The highest dry point of each cell, and the height of an index contour (five steps of `steps`) near each cell's middle. */
export function heightLabels(grid: HeightGrid, text: Readonly<TextSettings>, pal: Palette, steps: readonly [number, number, number] = [20, 10, 5], unit: DistanceUnit = 'm'): MapLabel[] {
  const { heights, contourHeights } = pal.lab;
  if (!(heights || contourHeights) || !text.visible || !text.groups.nature) return [];
  const key = JSON.stringify([heights, contourHeights, pal.fontFamily, pal.lab.halo, steps, unit, text]),
    old = heightSets.get(grid.data);
  if (old?.key === key) return old.labels;
  const { data, side, size } = grid,
    cell = size / side,
    labels: MapLabel[] = [],
    at = (x: number, y: number): number => data[Math.max(0, Math.min(side - 1, Math.floor(y / cell))) * side + Math.max(0, Math.min(side - 1, Math.floor(x / cell)))],
    height = (metres: number): string => String(Math.round(metres / METRES_PER_UNIT[unit])),
    taken: { x: number; y: number }[] = [];
  TIERS.forEach(({ cells, minScale }, tier) => {
    const span = side / cells,
      stride = Math.max(1, Math.floor(span / 24)),
      world = size / cells,
      far = world * 0.45,
      clear = (x: number, y: number): boolean => !taken.some(p => Math.hypot(p.x - x, p.y - y) < far);
    const spot = textStyle({ ...BASE, symbol: 'dot', color: heights ?? '', minPx: 9.5, maxPx: 9.5, minScale, priority: 30 - tier }, text, pal),
      line = textStyle({ ...BASE, shape: 'path', color: contourHeights ?? '', minPx: 9, maxPx: 9, minScale: Math.max(minScale, 60 / (2 * PIECE * world)), priority: 26 - tier }, text, pal),
      index = steps[tier] * 5;
    for (let cy = 0; cy < cells; cy++)
      for (let cx = 0; cx < cells; cx++) {
        const x0 = cx * span,
          y0 = cy * span;
        let top = 0,
          tx = 0,
          ty = 0,
          best = Infinity,
          lx = 0,
          ly = 0;
        for (let j = y0 + stride / 2; j < y0 + span; j += stride)
          for (let i = x0 + stride / 2; i < x0 + span; i += stride) {
            const px = Math.floor(i),
              py = Math.floor(j),
              h = data[py * side + px];
            if (h > top) {
              top = h;
              tx = px;
              ty = py;
            }
            const level = Math.round(h / index) * index;
            if (level > 0 && px + stride < side && (h - level) * (data[py * side + px + stride] - level) <= 0) {
              const d = Math.hypot(i - x0 - span / 2, j - y0 - span / 2);
              if (d < best) {
                best = d;
                lx = px;
                ly = py;
              }
            }
          }
        const inside = tx > x0 + stride && ty > y0 + stride && tx < x0 + span - 2 * stride && ty < y0 + span - 2 * stride,
          sx = (tx + 0.5) * cell,
          sy = (ty + 0.5) * cell;
        if (heights && top > 1 && inside && clear(sx, sy)) {
          taken.push({ x: sx, y: sy });
          labels.push({ id: `spot:${tier}:${cx}:${cy}`, kind: 'peak', text: height(top), x: sx, y: sy, st: spot, manual: true });
        }
        if (contourHeights && best < Infinity) {
          const level = Math.round(data[ly * side + lx] / index) * index,
            path = contourPiece(at, (lx + 0.5) * cell, (ly + 0.5) * cell, level, cell, PIECE * world);
          if (path) labels.push({ id: `contour:${tier}:${cx}:${cy}`, kind: 'field', text: height(level), x: path[path.length >> 1].x, y: path[path.length >> 1].y, path, st: line, manual: true });
        }
      }
  });
  heightSets.set(data, { key, labels });
  return labels;
}

/** The contour of `level` followed both ways from a point beside it, over `reach` metres each; none on a flat or a knot. */
function contourPiece(at: (x: number, y: number) => number, x: number, y: number, level: number, cell: number, reach: number): { x: number; y: number }[] | undefined {
  const e = 2 * cell,
    step = Math.max(cell, reach / 8),
    slope = (px: number, py: number): [number, number] => [(at(px + e, py) - at(px - e, py)) / (2 * e), (at(px, py + e) - at(px, py - e)) / (2 * e)];
  const settle = (px: number, py: number): { x: number; y: number } | undefined => {
    for (let i = 0; i < 3; i++) {
      const [gx, gy] = slope(px, py),
        g = gx * gx + gy * gy;
      if (g < 1e-5) return undefined;
      const t = Math.max(-step, Math.min(step, ((level - at(px, py)) / g) * Math.sqrt(g))) / Math.sqrt(g);
      px += gx * t;
      py += gy * t;
    }
    return { x: px, y: py };
  };
  const start = settle(x, y);
  if (!start) return undefined;
  const follow = (sign: number): { x: number; y: number }[] | undefined => {
    const out: { x: number; y: number }[] = [];
    let p = start,
      heading: [number, number] | undefined;
    for (let d = 0; d < reach; d += step) {
      const [gx, gy] = slope(p.x, p.y),
        g = Math.hypot(gx, gy);
      if (g < 0.003) return undefined;
      const dir: [number, number] = [(-gy / g) * sign, (gx / g) * sign];
      // A sharp turn would break the figures.
      if (heading && heading[0] * dir[0] + heading[1] * dir[1] < 0.8) return undefined;
      heading = dir;
      const next = settle(p.x + dir[0] * step, p.y + dir[1] * step);
      if (!next) return undefined;
      out.push((p = next));
    }
    return out;
  };
  const back = follow(-1),
    on = back && follow(1);
  return on ? [...back!.reverse(), start, ...on] : undefined;
}
