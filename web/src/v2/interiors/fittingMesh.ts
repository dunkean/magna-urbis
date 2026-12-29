/** Low-poly joinery for one house at eye level. Everything stays within the plan's collision outlines. */
import type { FittingKind, Point } from './contract';
import { shrunk } from './furniture';
import { polygonArea } from '../../gen/core/geom';

type Vec = readonly [number, number, number];
type Block = (ring: readonly Point[], low: number, high: number, colour: Vec, top?: Vec | null) => void;
type Face = (points: readonly Vec[], normal: Vec, colour: Vec, uv?: undefined, pattern?: number) => void;

/** Work along an item's axes, including furniture turned with the wall. */
function frame(a: Point, b: Point, d: Point) {
  const point = (u: number, v: number) => ({ x: a.x + u * (b.x - a.x) + v * (d.x - a.x), y: a.y + u * (b.y - a.y) + v * (d.y - a.y) });
  const rect = (x: number, y: number, w: number, h: number) => [point(x, y), point(x + w, y), point(x + w, y + h), point(x, y + h)];
  return { point, rect, length: Math.hypot(b.x - a.x, b.y - a.y), width: Math.hypot(d.x - a.x, d.y - a.y) };
}

export function fittingMesh(block: Block, face: Face, rgb: (hex: string) => Vec, glow: number) {
  const oak = rgb('#87502c'),
    dark = rgb('#583720'),
    honey = rgb('#bd8951'),
    iron = rgb('#423b37'),
    linen = rgb('#fff1d8');
  const lift = (p: Point, y: number): Vec => [p.x, y, p.y];
  const flat = (ring: Point[], height: number, colour: Vec, below = false) =>
    face(
      ring.map(p => lift(p, height)),
      [0, below ? -1 : 1, 0],
      colour,
    );
  // Join two convex rings, omitting the hidden ends.
  function sides(lower: Point[], upper: Point[], lo: number, hi: number, c: Vec) {
    const turn = polygonArea(lower) > 0 ? 1 : -1;
    lower.forEach((a, i) => {
      const j = (i + 1) % lower.length,
        b = lower[j],
        p = upper[i],
        nx = turn * (b.y - a.y),
        nz = turn * (a.x - b.x);
      face([lift(a, lo), lift(b, lo), lift(upper[j], hi), lift(p, hi)], [nx, -(nx * (p.x - a.x) + nz * (p.y - a.y)) / (hi - lo), nz], c);
    });
  }
  function piece(kind: FittingKind, r: Point[], base: number, h: number, c: Vec): boolean {
    if (kind === 'barrel' && r.length >= 4) {
      const { point } = frame(r[0], r[1], r[3]);
      const ring = r.length === 4 ? Array.from({ length: 10 }, (_, i) => point(0.5 + 0.5 * Math.cos((i * Math.PI) / 5), 0.5 + 0.5 * Math.sin((i * Math.PI) / 5))) : r;
      const end = shrunk(ring, 0.82);
      let last = end,
        y = base;
      for (const [t, k, colour] of [
        [0.17, 0.92, c],
        [0.23, 0.95, iron],
        [0.5, 1, oak],
        [0.77, 0.95, oak],
        [0.83, 0.92, iron],
        [1, 0.82, c],
      ] as const) {
        const next = shrunk(ring, k);
        sides(last, next, y, base + h * t, colour);
        last = next;
        y = base + h * t;
      }
      flat(end, y, honey);
      return true;
    }
    if (r.length !== 4 || h < 0.2 || Math.abs(r[2].x + r[0].x - r[1].x - r[3].x) + Math.abs(r[2].y + r[0].y - r[1].y - r[3].y) > 0.02) return false;
    const [a, b, , d] = r;
    const { rect, length, width } = Math.hypot(b.x - a.x, b.y - a.y) >= Math.hypot(d.x - a.x, d.y - a.y) ? frame(a, b, d) : frame(a, d, b);
    if (Math.min(length, width) < 0.12) return false;
    function box(x: number, y: number, w: number, z: number, low: number, high: number, col: Vec, underside = false) {
      const ring = rect(x, y, w, z);
      block(ring, base + low, base + high, col);
      if (underside) flat(ring, base + low, dark, true);
    }
    function legs(high: number, size: number) {
      const u = Math.min(0.18, size / length),
        v = Math.min(0.21, size / width);
      for (const x of [u * 0.65, 1 - u * 1.65]) for (const y of [v * 0.4, 1 - v * 1.4]) block(rect(x, y, u, v), base, base + high, dark, null);
    }
    switch (kind) {
      case 'table':
      case 'workbench':
      case 'bench':
      case 'stool':
      case 'desk': {
        const seat = kind === 'bench' || kind === 'stool',
          thick = seat ? 0.055 : 0.073;
        legs(h - thick, seat ? 0.065 : 0.085);
        if (!seat) box(0.055, 0.078, 0.89, 0.844, h - thick - 0.09, h - thick, oak);
        box(0, 0, 1, 1, h - thick, h, c, true);
        if (length > 1) for (const y of seat ? [0.5] : [0.33, 0.67]) flat(rect(0, y, 1, 0.006 / width), base + h + 0.001, dark);
        if (kind === 'desk') flat(rect(0.24, 0.23, 0.38, 0.48), base + h + 0.003, linen);
        break;
      }
      case 'bed': {
        legs(h * 0.43, 0.08);
        box(0, 0, 1, 1, h * 0.43, h * 0.715, oak, true);
        box(0, 0, 0.035, 1, h * 0.715, h + 0.31, dark);
        box(0.965, 0, 0.035, 1, h * 0.715, h + 0.055, dark);
        box(0.036, 0.024, 0.928, 0.952, h * 0.715, h, linen);
        box(0.31, 0.012, 0.65, 0.976, h * 0.78, h + 0.03, c);
        for (const x of [0.8, 0.84]) flat(rect(x, 0.012, 0.019, 0.976), base + h + 0.031, linen);
        const pillow = rect(0.056, 0.136, 0.203, 0.728),
          lid = shrunk(pillow, 0.85);
        sides(pillow, lid, base + h, base + h + 0.11, rgb('#e6d6bd'));
        flat(lid, base + h + 0.11, linen);
        break;
      }
      case 'shelf': {
        const end = 0.05 / length;
        for (const x of [0, 1 - end]) box(x, 0, end, 1, 0, h, c);
        for (let i = 0; i < 5; i++) {
          const z = 0.06 + ((h - 0.11) * i) / 4;
          box(end, 0, 1 - end * 2, 1, z, z + 0.05, oak, true);
        }
        break;
      }
      case 'chest': {
        box(0.02, 0.025, 0.96, 0.95, 0, h - 0.108, c);
        box(0, 0, 1, 1, h - 0.108, h, oak);
        for (const x of [0.13, 0.82]) box(x, -0.004, 0.05, 1.008, h - 0.113, h + 0.006, iron);
        box(0.45, 0.01, 0.1, 0.98, h - 0.205, h - 0.109, iron);
        break;
      }
      default:
        return false;
    }
    return true;
  }
  function hearth(r: Point[], front: { a: Point; b: Point; n: Point }, base: number, top: number) {
    const { a, b, n } = front;
    const depth = Math.max(...r.map(p => (a.x - p.x) * n.x + (a.y - p.y) * n.y));
    const { rect, point } = frame(a, b, { x: a.x - depth * n.x, y: a.y - depth * n.y });
    const stone = rgb('#867363'),
      soot = rgb('#302522'),
      ash = rgb('#4a3730');
    block(r, base, base + 0.105, stone, ash);
    block(rect(0.14, 0.83, 0.72, 0.17), base + 0.105, base + 0.94, soot);
    for (const x of [0, 0.86]) block(rect(x, 0, 0.14, 1), base + 0.105, base + 0.94, stone);
    block(r, base + 0.94, base + 1.085, dark, oak);
    flat(r, base + 0.94, soot, true);
    const chimney = rect(0.27, 0.46, 0.46, 0.54);
    sides(rect(0, 0, 1, 1), chimney, base + 1.085, base + 1.74, stone);
    block(chimney, base + 1.74, top, stone, dark);
    for (const y of [0.23, 0.52]) block(rect(0.225, y, 0.55, 0.18), base + 0.106, base + 0.198, soot, dark);
    const ember = rgb('#cb3a13'),
      amber = rgb('#ff8920'),
      gold = rgb('#ffcf50');
    // Bent, overlapping tongues at staggered depths, visible from the side of the hearth too.
    function flame(x: number, y: number, h: number, w: number, bend: number, c: Vec) {
      const foot = base + 0.19,
        mid = foot + (h - 0.19) * 0.42;
      const left = lift(point(x - w, y), foot),
        right = lift(point(x + w, y), foot);
      const knee = lift(point(x - bend * 0.38, y + 0.055), mid);
      const shoulder = lift(point(x - bend * 0.38 + w * 0.68, y + 0.055), mid);
      const tip = lift(point(x + bend, y + 0.11), base + h);
      const normal: Vec = [n.x, 0, n.y];
      face([left, right, shoulder, knee], normal, c, undefined, glow);
      face([lift(point(x - bend * 0.38 - w * 0.48, y + 0.055), mid), shoulder, tip], normal, c, undefined, glow);
    }
    for (const [x, h, bend] of [
      [0.31, 0.49, -0.035],
      [0.45, 0.74, 0.05],
      [0.57, 0.54, -0.03],
      [0.66, 0.61, 0.038],
    ]) {
      flame(x, 0.47, h, 0.099, bend, ember);
      flame(x, 0.35, h * 0.86, 0.085, bend, amber);
      flame(x, 0.25, h * 0.66, 0.057, -bend, gold);
    }
  }
  return { piece, hearth };
}
