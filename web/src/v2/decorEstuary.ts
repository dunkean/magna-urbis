import type { SettlementRaster } from '../../../rust/bridge/settlements';
import type { River, Vec2 } from '../gen/types';

type Station = Vec2 & { s: number; width: number };

/** A retained hydraulic ribbon lists one bank downstream and the other upstream. Its paired
 * stations remain meaningful where the middle of a flared mouth is already classified as sea. */
function mouthAxes(svg: string, raster: SettlementRaster): Station[][] {
  if (!svg.includes('data-coastal-mouths') || /\btransform\s*=/.test(svg)) return [];
  let ox = 0,
    oy = 0;
  // cropWaterSvg can nest crops at the same scale, each with its own viewBox offset.
  for (const [, attrs] of svg.matchAll(/<svg\b([^>]*)>/g)) {
    const box = /\bviewBox="([^"]+)"/
      .exec(attrs)?.[1]
      .trim()
      .split(/[,\s]+/)
      .map(Number);
    if (!box || box.length !== 4 || !box.every(Number.isFinite) || box[2] !== Number(/\bwidth="([^"]+)"/.exec(attrs)?.[1]) || box[3] !== Number(/\bheight="([^"]+)"/.exec(attrs)?.[1])) return [];
    ox += box[0];
    oy += box[1];
  }
  const axes: Station[][] = [],
    cell = raster.width / raster.n;
  for (const [, attrs] of svg.matchAll(/<path\b([^>]*)>/g)) {
    if (!/\bdata-coastal-mouths="1"/.test(attrs)) continue;
    for (const [ring] of (/\bd="([^"]+)"/.exec(attrs)?.[1] ?? '').matchAll(/M[^M]+/g)) {
      if (!/^M[LZ\d\s.,eE+-]+Z\s*$/.test(ring)) continue;
      const bank = ring.match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)?.map(Number);
      if (!bank || bank.length < 12 || bank.length % 4 || !bank.every(Number.isFinite)) continue;
      const axis: Station[] = [];
      for (let i = 0, j = bank.length - 2; i < j; i += 2, j -= 2) {
        const x = (bank[i] + bank[j]) / 2 - ox,
          y = (bank[i + 1] + bank[j + 1]) / 2 - oy;
        const previous = axis.at(-1),
          length = previous ? Math.hypot(x - previous.x, y - previous.y) : 0;
        if (!previous || length > 0) axis.push({ x, y, s: (previous?.s ?? 0) + length, width: Math.hypot(bank[i] - bank[j], bank[i + 1] - bank[j + 1]) });
      }
      if (axis.length < 2 || axis.some(p => p.x < 0 || p.y < 0 || p.x >= raster.width || p.y >= raster.width)) continue;
      const last = axis.at(-1)!;
      if (raster.water[Math.floor(last.y / cell) * raster.n + Math.floor(last.x / cell)] === 1) axes.push(axis);
    }
  }
  return axes;
}

function projectStation(axis: Station[], p: Vec2): { s: number; offset: number; width: number } {
  let best = { s: 0, offset: Infinity, width: 0 };
  for (let i = 1; i < axis.length; i++) {
    const a = axis[i - 1],
      b = axis[i],
      dx = b.x - a.x,
      dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    const offset = Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    if (offset < best.offset) best = { s: a.s + t * (b.s - a.s), offset, width: a.width + t * (b.width - a.width) };
  }
  return best;
}

function stationAt(axis: Station[], s: number): Station {
  const i = axis.findIndex(p => p.s >= s);
  if (i <= 0) return i === 0 ? axis[0] : axis[axis.length - 1];
  const a = axis[i - 1],
    b = axis[i],
    t = (s - a.s) / (b.s - a.s);
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), width: a.width + t * (b.width - a.width), s };
}

/** Keep the same editable reaches when river cells split along the saltwater banks. Each reach
 * takes a consecutive interval of the retained estuary axis. */
export function alignDecorEstuaries(rivers: River[], raster: SettlementRaster, svg: string): River[] {
  const cell = raster.width / raster.n,
    corrected = new Map<River, River>();
  const at = (p: Vec2): number => Math.floor(p.y / cell) * raster.n + Math.floor(p.x / cell);
  for (const axis of mouthAxes(svg, raster)) {
    const ids = new Set(
      axis
        .filter(p => raster.water[at(p)] === 3)
        .map(p => raster.riverIds[at(p)])
        .filter(id => id >= 0),
    );
    if (ids.size !== 1) continue;
    const id = ids.values().next().value,
      group = rivers.filter(r => r.id === id);
    if (group.filter(r => r.mouth === 'sea').length < 2) continue;
    const spans = group
      .map(r => {
        let lo = Infinity,
          hi = -Infinity;
        const matches =
          r.path.length >= 2 &&
          r.path.every(p => {
            const station = projectStation(axis, p);
            lo = Math.min(lo, station.s);
            hi = Math.max(hi, station.s);
            return station.offset <= station.width / 2 + 2 * cell;
          });
        return { r, lo, hi, matches };
      })
      .sort((a, b) => a.lo + a.hi - (b.lo + b.hi));
    if (spans.some(p => !p.matches)) continue;
    const cuts = [0, ...spans.slice(1).map((span, i) => (spans[i].hi + span.lo) / 2), axis.at(-1)!.s];
    if (cuts.some((s, i) => i > 0 && s <= cuts[i - 1])) continue;
    for (const [i, { r }] of spans.entries()) {
      const lo = cuts[i],
        hi = cuts[i + 1];
      const points = [stationAt(axis, lo), ...axis.filter(p => p.s > lo && p.s < hi), stationAt(axis, hi)];
      corrected.set(r, { ...r, path: points.map(({ x, y }) => ({ x, y })), width: points.map(p => Math.max(1, p.width)), mouth: i === spans.length - 1 ? 'sea' : 'river' });
    }
  }
  return corrected.size ? rivers.map(r => corrected.get(r) ?? r) : rivers;
}
