/**
 * Fences of timber, cane, iron and sheet, one leg at a time. `fine`: every pale, strand and bar, for the houses next to the
 * camera; without it, what still reads from the other side of the street.
 */
import type { BuildingVector as V } from '../urbanBuildingGeometry';
import type { FenceMake } from './fences';
import { shaded, type Leg } from './leg';

export interface Paint {
  /** The body of the boundary and its companion, as the plan draws them. */
  body: string;
  cap: string;
  post: string;
  stone: string;
}
export interface FenceWork {
  leg: Leg;
  make: FenceMake;
  height: number;
  paint: Paint;
  fine: boolean;
  /** The run ends, or begins, at this end of the leg: a post stands there. */
  starts: boolean;
  ends: boolean;
  /** The post of a gate already stands at the first point of this leg. */
  gated?: boolean;
}
type Builder = (w: FenceWork) => void;
const WOOD = 'city3d:detail:weathered-wood',
  CANE = 'city3d:detail:split-wood',
  IRON = 'city3d:detail:ironwork',
  REED = 'city3d:detail:wicker';

/** The posts of a leg, `apart` or a little less: one at each joint, the last one only where the run ends. */
function posts({ leg, ends, gated }: FenceWork, apart: number, put: (x: number, k: number) => void): number {
  const n = Math.max(1, Math.round(leg.len / apart)),
    inset = Math.min(0.06, leg.len / 4);
  for (let k = gated ? 1 : 0; k < n + (ends ? 1 : 0); k++) put(k === 0 ? inset : k === n ? leg.len - inset : (k * leg.len) / n, k);
  return n;
}
/** A flat board or pale standing on the line, with its own head. */
function pale(leg: Leg, x: number, r: number, y: number, lo: number, hi: number, head: string | undefined, m: string): void {
  const top: V[] =
    head === 'point'
      ? [
          [x + r, y, hi - 1.2 * r],
          [x, y, hi],
          [x - r, y, hi - 1.2 * r],
        ]
      : head === 'round'
        ? [
            [x + r, y, hi - r],
            [x + 0.6 * r, y, hi - 0.25 * r],
            [x, y, hi],
            [x - 0.6 * r, y, hi - 0.25 * r],
            [x - r, y, hi - r],
          ]
        : head === 'dog'
          ? [
              [x + r, y, hi - 0.5 * r],
              [x + 0.5 * r, y, hi],
              [x - 0.5 * r, y, hi],
              [x - r, y, hi - 0.5 * r],
            ]
          : [
              [x + r, y, hi],
              [x - r, y, hi],
            ];
  leg.face([[x - r, y, lo], [x + r, y, lo], ...top], m);
}

const pales: Builder = w => {
  const { leg, make, height: H, paint, fine } = w,
    close = (make.gap ?? 0) < 0.08,
    wide = close ? 0.16 : make.head === 'ragged' ? 0.11 : 0.085,
    n = Math.max(1, Math.round(leg.len / ((fine ? 1 : 3.4) * wide * (1 + (make.gap ?? 0))))),
    step = leg.len / n,
    bays = Math.max(1, Math.round(leg.len / 2.2)),
    r = Math.min(0.48 * step, (step / (1 + (make.gap ?? 0))) * 0.5);
  for (let k = 0; k < n; k++) {
    const x = (k + 0.5) * step,
      u = leg.roll(x, 3);
    // An old fence of riven pales has lost one here and there.
    if (make.head === 'ragged' && u > 0.985) continue;
    const dip = make.sweep ? make.sweep * Math.sin(Math.PI * ((x * bays) / leg.len - Math.floor((x * bays) / leg.len))) : 0,
      top = H - dip + (make.head === 'ragged' ? 0.11 * (u - 0.5) : close ? 0.025 * (u - 0.5) : 0);
    pale(leg, x, r, -0.02, 0.05, top, !fine ? undefined : make.head === 'ragged' ? (u < 0.45 ? 'dog' : undefined) : make.head, shaded(paint.body, 0.9 + 0.2 * leg.roll(x, 8), WOOD));
  }
  for (const z of H > 1.4 ? [0.18, 0.5, 0.84] : [0.24, 0.74]) fine ? leg.rail(0, leg.len, 0.015, 0.015, H * z, H * z, 0.026, paint.cap) : leg.strip(0, leg.len, 0.015, H * z, H * z, 0.03, paint.cap);
  posts(w, 2.2, x => leg.prism(x, 0.045, 0.045, 0.045, -0.15, H + (make.head === 'ragged' ? -0.1 : 0.05), paint.post, paint.cap, 0.9));
};

const slats: Builder = w => {
  const { leg, make, height: H, paint, fine } = w,
    board = (make.slim ? 0.045 : 0.115) * (fine ? 1 : 2),
    pitch = board * (1 + (make.gap ?? 0.1)) * (make.slim ? 3.2 : 1),
    rows = Math.max(2, Math.floor((H - 0.06) / pitch)),
    bays = posts(w, make.slim ? 2.6 : 1.9, x => leg.prism(x, 0.03, make.slim ? 0.025 : 0.042, make.slim ? 0.025 : 0.042, -0.15, H + 0.02, paint.post, paint.cap)),
    bay = leg.len / bays;
  for (let b = 0; b < bays; b++)
    for (let i = 0; i < rows; i++) {
      const z = 0.08 + (i + 0.5) * pitch,
        m = shaded(paint.body, 0.88 + 0.24 * leg.roll((b + 0.5) * bay, 20 + i), make.slim ? IRON : WOOD);
      if (fine) leg.rail(b * bay, (b + 1) * bay, -0.02, -0.02, z, z, 0.5 * board * 0.3, m);
      leg.strip(b * bay, (b + 1) * bay, -0.035, z, z, 0.5 * board, m);
    }
};

/** A small gabled roof along the leg, its ridge `rise` above its eaves. */
export function ridge(leg: Leg, from: number, to: number, half: number, eave: number, rise: number, cover: string, under: string): void {
  for (const s of [-1, 1]) {
    leg.face(
      s < 0
        ? [
            [from, -half, eave],
            [to, -half, eave],
            [to, 0, eave + rise],
            [from, 0, eave + rise],
          ]
        : [
            [to, half, eave],
            [from, half, eave],
            [from, 0, eave + rise],
            [to, 0, eave + rise],
          ],
      cover,
    );
    leg.face(
      [
        [from, s * half, eave - 0.05],
        [to, s * half, eave - 0.05],
        [to, s * half, eave],
        [from, s * half, eave],
      ],
      under,
    );
  }
  for (const x of [from, to])
    leg.face(
      [
        [x, -half, eave - 0.05],
        [x, half, eave - 0.05],
        [x, half, eave],
        [x, 0, eave + rise],
        [x, -half, eave],
      ],
      under,
    );
}

const capped: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    n = Math.max(1, Math.round(leg.len / (fine ? 0.2 : 0.45))),
    step = leg.len / n;
  for (let k = 0; k < n; k++) pale(leg, (k + 0.5) * step, 0.49 * step, k % 2 ? 0.012 : -0.012, 0.16, H, undefined, shaded(paint.body, 0.9 + 0.2 * leg.roll((k + 0.5) * step, 5), WOOD));
  leg.rail(0, leg.len, 0, 0, 0.12, 0.12, 0.045, paint.post);
  leg.rail(0, leg.len, 0, 0, H - 0.04, H - 0.04, 0.045, paint.post);
  posts(w, 1.8, x => leg.prism(x, 0, 0.055, 0.055, -0.15, H + 0.02, paint.post));
  ridge(leg, 0, leg.len, 0.24, H + 0.02, 0.13, paint.cap, paint.post);
};

const logs: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    rows = fine ? Math.round(H / 0.17) : 4,
    pitch = H / rows;
  const bays = posts(w, 2.6, x => leg.prism(x, 0, 0.1, 0.1, -0.15, H + 0.12, paint.post, paint.cap, 0.92)),
    bay = leg.len / bays;
  for (let b = 0; b < bays; b++)
    for (let i = 0; i < rows; i++) {
      const z = (i + 0.5) * pitch,
        m = shaded(paint.body, 0.86 + 0.26 * leg.roll((b + 0.5) * bay, 30 + i), WOOD);
      if (fine) leg.rail(b * bay, (b + 1) * bay, 0, 0, z, z, 0.47 * pitch, m);
      else leg.strip(b * bay, (b + 1) * bay, 0, z, z, 0.49 * pitch, m);
    }
  if (w.make.cap) ridge(leg, 0, leg.len, 0.2, H + 0.1, 0.12, shaded(paint.cap, 0.92, WOOD), paint.post);
};

/** Split rails laid aslant between pairs of thin posts, bound with withies: the fence of the northern farms. */
const skigard: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    reach = 2.3,
    step = fine ? 0.27 : 0.65;
  for (let x = -reach + step / 2; x < leg.len; x += step) {
    const lo = Math.max(0, -x / reach),
      hi = Math.min(1, (leg.len - x) / reach);
    if (hi - lo < 0.12) continue;
    const u = leg.roll(x + 2, 4),
      z = (t: number): number => 0.06 + (H + 0.1 * u) * t,
      y = 0.025 * (u - 0.5),
      m = shaded(paint.body, 0.85 + 0.3 * u, WOOD);
    if (fine) leg.rail(x + reach * lo, x + reach * hi, y, y, z(lo), z(hi), 0.033, m);
    else leg.strip(x + reach * lo, x + reach * hi, y, z(lo), z(hi), 0.045, m);
  }
  posts(w, 1.15, x => {
    for (const y of fine ? [-0.075, 0.075] : [0]) leg.prism(x + 0.3 * y, y, fine ? 0.022 : 0.04, fine ? 0.022 : 0.04, -0.1, H + 0.1 + 0.12 * leg.roll(x, y > 0 ? 6 : 7), paint.post, paint.cap, 0.7);
    if (fine) for (const z of [0.38, 0.8]) leg.prism(x, 0, 0.035, 0.1, H * z, H * z + 0.03, shaded(paint.cap, 1.15, REED));
  });
};

const rails: Builder = w => {
  const { leg, make, height: H, paint, fine } = w,
    n = make.rails ?? 3,
    rough = make.rough ? 1 : 0;
  const bays = posts(w, 2.4, x => leg.prism(x, 0, 0.06, 0.06, -0.15, H + 0.1, paint.post, paint.cap, rough ? 0.8 : 0.95)),
    bay = leg.len / bays;
  for (let b = 0; b < bays; b++)
    for (let i = 0; i < n; i++) {
      const x = b * bay,
        z = (H * (i + 0.75)) / n,
        slip = rough * 0.1 * (leg.roll(x + 0.3, 40 + i) - 0.5),
        m = shaded(paint.body, 0.88 + 0.24 * leg.roll(x + 0.6, 50 + i), WOOD),
        y = rough ? ((b + i) % 2 ? 0.075 : -0.075) : -0.05;
      if (fine) leg.rail(Math.max(0, x - 0.12 * rough), Math.min(leg.len, x + bay + 0.12 * rough), y, y, z - slip, z + slip, rough ? 0.038 : 0.045, m);
      else leg.strip(x, x + bay, y, z - slip, z + slip, 0.05, m);
    }
};

/** Rails laid in a zigzag, each panel resting on the next: no post stands in the ground. */
const worm: Builder = w => {
  const { leg, height: H, paint, fine } = w;
  if (leg.len < 3.6) return rails({ ...w, make: { ...w.make, rails: 4, rough: 1 } });
  const n = Math.max(2, Math.round(leg.len / 2.1)),
    step = leg.len / n,
    y = (k: number): number => (k === 0 || k === n ? 0 : k % 2 ? 0.42 : -0.42),
    rows = 5,
    r = H / (2 * rows + 1);
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < rows; i++) {
      const z = r * (2 * i + 1 + (k % 2)),
        m = shaded(paint.body, 0.85 + 0.3 * leg.roll((k + 0.5) * step, 60 + i), WOOD);
      leg.rail(k * step, (k + 1) * step, y(k), y(k + 1), z, z, fine ? 0.055 : 0.065, m);
    }
    if (fine && k) for (const s of [-1, 1]) leg.rail(k * step - 0.1 * s, k * step + 0.12 * s, y(k) - 0.3 * s, y(k) + 0.2 * s, 0, H + 0.25, 0.03, paint.post);
  }
};

/** Poles side by side, each with its own height and sharpened head. */
const stakes: Builder = w => {
  const { leg, make, height: H, paint, fine } = w,
    n = Math.max(1, Math.round(leg.len / (fine ? 0.2 : 0.4))),
    step = leg.len / n,
    r = 0.46 * step;
  for (let k = 0; k < n; k++) {
    const x = (k + 0.5) * step,
      u = leg.roll(x, 3),
      v = leg.roll(x, 11),
      hi = H * (0.9 + 0.2 * u),
      neck = hi - 0.22 - 0.1 * v,
      out = (make.lean ?? 0) * (v - 0.3) * 0.7,
      slip = (make.lean ?? 0) * (u - 0.5) * 0.3,
      m = shaded(paint.body, 0.82 + 0.34 * v, WOOD);
    if (!fine) {
      pale(leg, x + 0.5 * slip, r, 0.5 * out, -0.15, hi, 'point', m);
      continue;
    }
    const at = (z: number, t: number, i: number): V => {
      const c = Math.cos((i * 2 * Math.PI) / 3 + 0.5),
        s = Math.sin((i * 2 * Math.PI) / 3 + 0.5);
      return [x + slip * (z / H) + r * t * c, out * (z / H) + r * t * s, z];
    };
    const tip: V = [x + slip, out, hi];
    for (let i = 0; i < 3; i++) {
      leg.face([at(-0.15, 1, i), at(-0.15, 1, i + 1), at(neck, 0.9, i + 1), at(neck, 0.9, i)], m);
      leg.face([at(neck, 0.9, i), at(neck, 0.9, i + 1), tip], shaded(paint.cap, 1.2, CANE));
    }
  }
  for (const z of make.ties ? [0.5] : [0.3, 0.72]) leg.rail(0, leg.len, r + 0.05, r + 0.05, H * z, H * z, 0.045, paint.post);
};

const hurdles: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    n = Math.max(1, Math.round(leg.len / 1.85)),
    step = leg.len / n;
  for (let k = 0; k < n; k++) {
    const x = k * step + 0.05,
      u = (k + 1) * step - 0.05,
      y = k % 2 ? 0.03 : -0.03,
      tip = 0.05 * (leg.roll(x + 0.5, 9) - 0.5);
    for (const e of [x, u]) leg.prism(e, y, 0.03, 0.02, -0.1, H + 0.06, shaded(paint.post, 1.1), paint.cap, 0.6);
    const bars = fine ? 6 : 4;
    for (let i = 0; i < bars; i++) {
      const z = 0.14 + (H - 0.18) * Math.pow(i / (bars - 1), 0.85),
        m = shaded(paint.body, 0.9 + 0.2 * leg.roll(x + 0.5, 70 + i), CANE);
      if (fine) leg.rail(x, u, y, y, z - tip, z + tip, 0.02, m);
      else leg.strip(x, u, y, z - tip, z + tip, 0.045, m);
    }
    if (!fine) continue;
    for (const [a, b] of [
      [x, (x + u) / 2],
      [u, (x + u) / 2],
    ])
      leg.strip(a, b, y - 0.03, 0.12, H - 0.06, 0.02, paint.cap);
    leg.rod((x + u) / 2, y - 0.02, 0.022, 0.05, H, paint.cap);
  }
};

const wattle: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    n = Math.max(2, Math.round(leg.len / (fine ? 0.5 : 1))),
    step = leg.len / n,
    rows = fine ? Math.round(H / 0.1) : 0;
  for (let k = 0; k < n; k++) {
    const x = k * step,
      u = x + step;
    // The strands behind, so that no daylight shows between the rods.
    leg.face(
      [
        [x, 0, 0.03],
        [u, 0, 0.03],
        [u, 0, H - 0.08],
        [x, 0, H - 0.08],
      ],
      shaded(paint.body, fine ? 0.6 : 0.92 + 0.16 * (k % 2), REED),
    );
    for (let i = 0; i < rows; i++) {
      const y = (k + i) % 2 ? 0.05 : -0.05,
        z = ((i + 0.55) * (H - 0.06)) / rows,
        m = shaded(i % 3 ? paint.body : paint.cap, 0.86 + 0.28 * leg.roll(x + 0.2, 80 + i), REED);
      leg.rail(x, u, y, -y, z, z + 0.012 * (leg.roll(u, 80 + i) - 0.5), 0.03, m);
    }
  }
  for (let k = 0; k < n + (w.ends ? 1 : 0); k++) leg.prism(Math.min(leg.len - 0.02, Math.max(0.02, k * step)), 0, 0.027, 0.027, -0.12, H + 0.02 + 0.14 * leg.roll(k * step + 0.1, 12), paint.post, paint.cap, 0.75);
};

const lattice: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    n = Math.max(1, Math.round(leg.len / (fine ? 0.3 : 0.6))),
    step = leg.len / n,
    bar = (x: number, u: number, y: number, z: number, r: number): void => (fine ? leg.rail(x, u, y, y, z, z, r, shaded(paint.body, 1.05, CANE)) : leg.strip(x, u, y, z, z, 1.4 * r, paint.body));
  for (const [i, z] of [0.16, 0.44, 0.72, 0.9].entries()) bar(0, leg.len, i % 2 ? 0.02 : -0.02, H * z, 0.015);
  for (let k = 0; k < n; k++) {
    const x = (k + 0.5) * step;
    leg.rod(x, k % 2 ? 0.035 : -0.035, 0.017, -0.05, H * (0.94 + 0.12 * leg.roll(x, 3)), shaded(paint.body, 0.9 + 0.2 * leg.roll(x, 4), CANE));
  }
  posts(w, 1.8, x => {
    leg.prism(x, 0, 0.038, 0.038, -0.15, H + 0.08, paint.post, paint.cap);
    if (fine) for (const z of [0.44, 0.9]) leg.prism(x, 0, 0.046, 0.046, H * z - 0.02, H * z + 0.02, shaded(paint.post, 0.6));
  });
};

const canes: Builder = w => {
  const { leg, make, height: H, paint, fine } = w,
    n = Math.max(1, Math.round(leg.len / (fine ? 0.085 : 0.4))),
    step = leg.len / n;
  for (let k = 0; k < n; k++) {
    const x = (k + 0.5) * step,
      u = leg.roll(x, 3);
    pale(leg, x, 0.5 * step, k % 2 ? 0.014 : -0.014, 0.04, make.ragged ? H * (0.92 + 0.14 * u) : H, undefined, shaded(paint.body, 0.84 + 0.3 * u, CANE));
  }
  const bands = make.bands ?? 3;
  for (let i = 0; i < bands; i++) for (const y of fine ? [-0.035, 0.035] : [0]) leg.rail(0, leg.len, y, y, H * (0.1 + (0.8 * i) / (bands - 1)), H * (0.1 + (0.8 * i) / (bands - 1)), 0.022, shaded(paint.cap, 1.05, CANE));
  if (!make.ragged) leg.rail(0, leg.len, 0, 0, H + 0.015, H + 0.015, 0.045, shaded(paint.cap, 1.12, CANE));
  posts(w, 1.9, x => leg.prism(x, 0.05, 0.045, 0.045, -0.15, H + (make.ragged ? 0.1 : 0.03), paint.post, paint.cap));
};

/** Screens of plaited leaf between poles, one way of the weave lighter than the other. */
const mat: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    bays = posts(w, 1.5, x => leg.prism(x, 0.03, 0.035, 0.035, -0.15, H + 0.12 * leg.roll(x, 5) + 0.04, paint.post, paint.cap, 0.85)),
    bay = leg.len / bays,
    across = fine ? 6 : 2,
    up = fine ? 6 : 1;
  for (let b = 0; b < bays; b++) {
    const fade = 0.88 + 0.24 * leg.roll((b + 0.5) * bay, 7),
      cw = bay / across,
      ch = (H - 0.08) / up;
    for (let i = 0; i < across; i++)
      for (let j = 0; j < up; j++) {
        const x = b * bay + i * cw,
          z = 0.05 + j * ch,
          bulge = 0.025 * Math.sin((Math.PI * (i + 0.5)) / across);
        leg.face(
          [
            [x, bulge, z],
            [x + cw, bulge, z],
            [x + cw, bulge, z + ch],
            [x, bulge, z + ch],
          ],
          shaded(paint.body, fade * ((i + j) % 2 ? 0.9 : 1.08), REED),
        );
      }
  }
  for (const z of [0.08, H]) leg.rail(0, leg.len, -0.02, -0.02, z, z, 0.024, paint.cap);
};

const railing: Builder = w => {
  const { leg, make, height: H, paint, fine } = w,
    base = make.plinth ?? 0,
    n = Math.max(1, Math.round(leg.len / (fine ? 0.14 : 0.55))),
    step = leg.len / n,
    bars = shaded(paint.body, 1, IRON),
    knob = shaded(paint.body, 1.5, IRON);
  if (base) {
    leg.prism(leg.len / 2, 0, leg.len / 2, 0.14, -0.2, base - 0.06, paint.stone);
    leg.prism(leg.len / 2, 0, leg.len / 2, 0.18, base - 0.06, base, shaded(paint.stone, 1.06));
  }
  for (const z of make.head === 'ring' ? [base + 0.08, H - 0.2, H - 0.04] : [base + 0.08, H - 0.14]) leg.rail(0, leg.len, 0, 0, z, z, 0.014, bars);
  for (let k = 0; k < n; k++) {
    const x = (k + 0.5) * step,
      high = make.head === 'step' ? H - 0.05 * Math.abs((k % 8) - 4) : make.head === 'spear' ? H : H - 0.04;
    leg.rod(x, 0, fine ? 0.011 : 0.022, base, high, bars);
    if (!fine) continue;
    if (make.head === 'spear')
      leg.face(
        [
          [x, 0, high - 0.02],
          [x + 0.03, 0, high + 0.03],
          [x, 0, high + 0.11],
          [x - 0.03, 0, high + 0.03],
        ],
        knob,
      );
    else if (make.head === 'ring' && k % 2) {
      const r = 0.065,
        z = H - 0.12,
        at = (i: number, t: number): V => [x + t * Math.cos((i * Math.PI) / 3), 0, z + t * Math.sin((i * Math.PI) / 3)];
      for (let i = 0; i < 6; i++) leg.face([at(i, r), at(i + 1, r), at(i + 1, 0.7 * r), at(i, 0.7 * r)], bars);
    }
  }
  posts(w, 2.3, x => {
    leg.prism(x, 0, 0.032, 0.032, base - 0.1, H + 0.06, bars);
    leg.prism(x, 0, 0.045, 0.045, H + 0.06, H + 0.14, knob, knob, 0.35);
  });
};

const wires: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    wire = shaded(paint.cap, 0.85, IRON);
  for (const z of fine ? [0.24, 0.48, 0.72, 0.93] : [0.45, 0.9]) leg.strip(0, leg.len, 0, H * z, H * z, 0.007, wire);
  posts(w, 2.8, x => leg.prism(x, 0, 0.045, 0.045, -0.15, H + 0.03 + 0.06 * leg.roll(x, 2), paint.post, paint.cap, 0.9));
};

/** Galvanised, rusted and painted sheets, whatever came to hand. */
const SHEETS = ['8b6a52', '8f918d', '77868a', '7a5646', '9a8c70', '6f7d70'];
const sheets: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    n = Math.max(1, Math.round(leg.len / 0.85)),
    step = leg.len / n;
  for (let k = 0; k < n; k++) {
    const x = k * step,
      u = leg.roll(x + 0.4, 3),
      tip = 0.06 * (leg.roll(x + 0.4, 4) - 0.5),
      hi = H * (0.88 + 0.18 * u),
      m = `${IRON}@${SHEETS[Math.floor(u * 61) % SHEETS.length]}`,
      folds = fine ? 8 : 1;
    for (let i = 0; i < folds; i++) {
      const at = (j: number): number => x + ((step + 0.02) * j) / folds,
        y = (j: number): number => (folds > 1 ? (j % 2 ? 0.018 : -0.018) : 0) + (k % 2 ? 0.02 : 0),
        z = (j: number): number => hi + tip * (j / folds - 0.5) * 2;
      leg.face(
        [
          [at(i), y(i), 0.02],
          [at(i + 1), y(i + 1), 0.02],
          [at(i + 1), y(i + 1), z(i + 1)],
          [at(i), y(i), z(i)],
        ],
        shaded(m, i % 2 ? 1.05 : 0.93),
      );
    }
  }
  for (const z of [0.3, 0.8]) leg.rail(0, leg.len, 0.06, 0.06, H * z, H * z, 0.03, paint.post);
  posts(w, 2.4, x => leg.prism(x, 0.09, 0.045, 0.045, -0.15, H + 0.05, paint.post));
};

/** Cast panels slotted between posts, with the raised diamonds of the concrete yard. */
const panels: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    bays = posts(w, 2, x => leg.prism(x, 0, 0.08, 0.08, -0.2, H + 0.06, shaded(paint.body, 0.9), paint.cap)),
    bay = leg.len / bays;
  for (let b = 0; b < bays; b++) {
    const x = b * bay,
      m = shaded(paint.body, 0.92 + 0.16 * leg.roll(x + 1, 6));
    leg.face(
      [
        [x, 0, 0],
        [x + bay, 0, 0],
        [x + bay, 0, H],
        [x, 0, H],
      ],
      m,
    );
    if (!fine) continue;
    const across = 4,
      up = 3;
    for (let i = 0; i < across; i++)
      for (let j = 0; j < up; j++) {
        const cx = x + 0.12 + ((bay - 0.24) * (i + 0.5)) / across,
          cz = 0.15 + ((H - 0.3) * (j + 0.5)) / up,
          rx = (0.46 * (bay - 0.24)) / across,
          rz = (0.46 * (H - 0.3)) / up;
        for (const side of [-1, 1]) {
          const rim: V[] = [
              [cx - rx, 0.004 * side, cz],
              [cx, 0.004 * side, cz - rz],
              [cx + rx, 0.004 * side, cz],
              [cx, 0.004 * side, cz + rz],
            ],
            tip: V = [cx, 0.07 * side, cz];
          for (let k = 0; k < 4; k++) leg.face([rim[k], rim[(k + 1) % 4], tip], shaded(m, [0.86, 0.94, 1.1, 1.04][k]));
        }
      }
  }
  leg.rail(0, leg.len, 0, 0, H, H, 0.05, paint.cap);
};

export const FENCES: Record<string, Builder> = { pales, slats, capped, logs, skigard, rails, worm, stakes, hurdles, wattle, lattice, canes, mat, railing, wires, sheets, panels };
