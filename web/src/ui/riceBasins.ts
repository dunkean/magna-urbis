import type { Polygon } from '../gen/core/geom';
import { forestHash } from '../../../rust/bridge/terrainForest';

type Bank = { axis: boolean; offset: number; centre: number; slope: number; bend: number; left: Bank | number; right: Bank | number };

/** A family of bays within ONE farm. Divide the longer side, independently on
 * either side of the main berm. Shorter returns meet it in T junctions. The
 * curved boundary is evaluated only once, whichever plot owns the sample. */
export function riceBasins(poly: Polygon, angle: number, spacing: number, cell: number, plot: (tone: number, angle: number) => number) {
  const u = Math.cos(angle),
    v = Math.sin(angle);
  const x = poly[0].x,
    y = poly[0].y;
  const seed = forestHash(Math.round(x * 4), Math.round(y * 4), poly.length, 17531);
  const unit = (id: number, k: number) => forestHash(id, k, 3, seed) / 4294967296;
  let a = Infinity,
    b = -Infinity,
    c = Infinity,
    d = -Infinity;
  for (const point of poly) {
    const dx = point.x - x,
      dy = point.y - y;
    const s = dx * u + dy * v,
      t = dy * u - dx * v;
    a = Math.min(a, s);
    b = Math.max(b, s);
    c = Math.min(c, t);
    d = Math.max(d, t);
  }
  const span = Math.max(5 * cell, spacing * (1.3 + 0.79 * unit(0, 1)));
  function divide(lo: number, hi: number, bottom: number, top: number, id: number): Bank | number {
    const width = hi - lo,
      height = top - bottom;
    const axis = width > height * (1.1 + 0.88 * unit(id, 1));
    const length = axis ? width : height,
      cross = axis ? height : width;
    if (id > 4095 || length < (axis ? 2.15 : 1.48) * span * (0.8 + 0.44 * unit(id, 2))) {
      // Neighbouring farmers share water but transplant on different dates.
      const tone = (Math.floor(unit(id, 3) * 8) + 0.5) / 8;
      return plot(tone, angle + (unit(id, 4) - 0.5) * 0.22);
    }
    const offset = (axis ? lo : bottom) + length * (0.33 + 0.34 * unit(id, 5));
    const centre = axis ? (bottom + top) / 2 : (lo + hi) / 2;
    const slope = (unit(id, 6) - 0.5) * Math.min(0.52, (length * 0.39) / cross);
    const bend = ((unit(id, 7) - 0.5) * Math.min(15, 0.4 * length)) / (cross * cross);
    return { axis, centre, slope, bend, offset, left: divide(lo, axis ? offset : hi, bottom, axis ? top : offset, 2 * id), right: divide(axis ? offset : lo, hi, axis ? bottom : offset, top, 2 * id + 1) };
  }
  const root = divide(a, b, c, d, 1);
  // Called within the real scan-converted holding only. No rectangular
  // footprint can spill onto the next field, road, hole or village.
  return (px: number, py: number, edge: Float32Array, at: number): number => {
    const dx = px - x,
      dy = py - y,
      s = dx * u + dy * v,
      t = dy * u - dx * v;
    let node = root;
    let nearest = edge[at];
    while (typeof node !== 'number') {
      const along = (node.axis ? t : s) - node.centre;
      const delta = (node.axis ? s : t) - node.offset - along * (node.slope + node.bend * along);
      nearest = Math.min(nearest, Math.abs(delta));
      node = delta < 0 ? node.left : node.right;
    }
    edge[at] = nearest;
    return node;
  };
}
