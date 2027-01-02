/**
 * One straight length of a boundary in its own frame: x along it, y across it, z above its ground. The builders of this
 * folder write their faces through it; every corner keeps the ground under it.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import type { BuildingVector as V } from '../urbanBuildingGeometry';

export interface LegEnd {
  x: number;
  y: number;
  g: number;
  /** Left offset, mitred on the corners of the run. */
  mx?: number;
  my?: number;
  /** What the leg stands on, when it is not the ground: the top of a wall. */
  z?: number;
}
/** One face: its corners, the ground under each, its material. */
export type PutFace = (points: Vertex3[], ground: number[], material: string) => void;

export interface Leg {
  len: number;
  face(corners: V[], material: string): void;
  /** An upright of four sides, its head `taper` times as wide. */
  prism(x: number, y: number, sx: number, sy: number, lo: number, hi: number, material: string, head?: string, taper?: number): void;
  /** A bar from one point to another: both flanks and its top. */
  rail(x: number, u: number, y: number, v: number, z: number, w: number, r: number, material: string): void;
  /** The same bar as one upright strip. */
  strip(x: number, u: number, y: number, z: number, w: number, r: number, material: string): void;
  /** A thin upright of two crossed strips. */
  rod(x: number, y: number, r: number, lo: number, hi: number, material: string): void;
  /** A draw in [0, 1) that stays with the place. */
  roll(x: number, salt: number): number;
}

export function legOf(a: LegEnd, b: LegEnd, put: PutFace): Leg | undefined {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 0.03) return undefined;
  const dx = (b.x - a.x) / len,
    dy = (b.y - a.y) / len;
  const left = (p: LegEnd): [number, number] => {
    if (p.mx === undefined || p.my === undefined) return [-dy, dx];
    const sign = -dy * p.mx + dx * p.my < 0 ? -1 : 1;
    return [sign * p.mx, sign * p.my];
  };
  const na = left(a),
    nb = left(b),
    za = a.z ?? a.g,
    zb = b.z ?? b.g;
  const face = (corners: V[], material: string): void => {
    const ground: number[] = [],
      points: Vertex3[] = corners.map(([x, y, z]) => {
        const t = Math.min(1, Math.max(0, x / len));
        ground.push(a.g + (b.g - a.g) * t);
        return { x: a.x + dx * x + (na[0] + (nb[0] - na[0]) * t) * y, y: a.y + dy * x + (na[1] + (nb[1] - na[1]) * t) * y, z: za + (zb - za) * t + z };
      });
    put(points, ground, material);
  };
  const prism: Leg['prism'] = (x, y, sx, sy, lo, hi, m, head = m, taper = 1) => {
    const ring = (z: number, k: number): V[] => [
      [x - sx * k, y - sy * k, z],
      [x + sx * k, y - sy * k, z],
      [x + sx * k, y + sy * k, z],
      [x - sx * k, y + sy * k, z],
    ];
    const bottom = ring(lo, 1),
      top = ring(hi, taper);
    for (let k = 0; k < 4; k++) {
      const t = (k + 1) % 4;
      face([bottom[k], bottom[t], top[t], top[k]], m);
    }
    face(top, head);
  };
  const rail: Leg['rail'] = (x, u, y, v, z, w, r, m) => {
    face(
      [
        [x, y - r, z - r],
        [u, v - r, w - r],
        [u, v - r, w + r],
        [x, y - r, z + r],
      ],
      m,
    );
    face(
      [
        [u, v + r, w - r],
        [x, y + r, z - r],
        [x, y + r, z + r],
        [u, v + r, w + r],
      ],
      m,
    );
    face(
      [
        [x, y - r, z + r],
        [u, v - r, w + r],
        [u, v + r, w + r],
        [x, y + r, z + r],
      ],
      m,
    );
  };
  return {
    len,
    face,
    prism,
    rail,
    strip: (x, u, y, z, w, r, m) =>
      face(
        [
          [x, y, z - r],
          [u, y, w - r],
          [u, y, w + r],
          [x, y, z + r],
        ],
        m,
      ),
    rod: (x, y, r, lo, hi, m) => {
      face(
        [
          [x - r, y, lo],
          [x + r, y, lo],
          [x + r, y, hi],
          [x - r, y, hi],
        ],
        m,
      );
      face(
        [
          [x, y - r, lo],
          [x, y + r, lo],
          [x, y + r, hi],
          [x, y - r, hi],
        ],
        m,
      );
    },
    roll: (x, salt) => {
      const h = Math.sin((a.x + dx * x) * 12.9898 + (a.y + dy * x) * 78.233 + salt * 9.071) * 43758.5453;
      return h - Math.floor(h);
    },
  };
}

/** The same leg for what stands further than the houses next to the camera: a post, a bar or a rod is one upright strip. */
export function lightLeg(leg: Leg): Leg {
  const strip = (x: number, y: number, sx: number, sy: number, lo: number, hi: number, m: string): void =>
    // Aslant, so that it shows along the boundary as well as across it.
    leg.face(
      [
        [x - sx, y - sy, lo],
        [x + sx, y + sy, lo],
        [x + sx, y + sy, hi],
        [x - sx, y - sy, hi],
      ],
      m,
    );
  return {
    ...leg,
    prism: (x, y, sx, sy, lo, hi, m, head, taper) => (sx < 0.15 && sy < 0.15 ? strip(x, y, sx, sy, lo, hi, m) : leg.prism(x, y, sx, sy, lo, hi, m, head, taper)),
    rail: (x, u, y, v, z, w, r, m) =>
      leg.face(
        [
          [x, y, z - r],
          [u, v, w - r],
          [u, v, w + r],
          [x, y, z + r],
        ],
        m,
      ),
    rod: (x, y, r, lo, hi, m) => strip(x, y, r, r, lo, hi, m),
  };
}

const SHADES = 20,
  /** Per material put on, then per paint: the paint at each step of light. */
  shades = new Map<string | undefined, Map<string, string[]>>();
let shadeCount = 0;
/** The same paint `k` times as light (its six hex digits are its colour), on another material when given. In steps, so that
 * the pales of a town share a few paints. */
export function shaded(material: string, k: number, id?: string): string {
  const step = Math.round(k * SHADES);
  let paints = shades.get(id);
  if (!paints) shades.set(id, (paints = new Map()));
  let row = paints.get(material);
  if (!row) paints.set(material, (row = []));
  let paint = row[step];
  if (paint !== undefined) return paint;
  const at = material.indexOf('@'),
    base = id ?? (at < 0 ? material : material.slice(0, at));
  if (at < 0) paint = base;
  else {
    const v = parseInt(material.slice(at + 1), 16),
      c = (shift: number): string =>
        Math.max(0, Math.min(255, Math.round((((v >> shift) & 255) * step) / SHADES)))
          .toString(16)
          .padStart(2, '0');
    paint = `${base}@${c(16)}${c(8)}${c(0)}`;
  }
  if (++shadeCount > 20000) {
    shades.clear();
    shadeCount = 0;
  }
  row[step] = paint;
  return paint;
}
