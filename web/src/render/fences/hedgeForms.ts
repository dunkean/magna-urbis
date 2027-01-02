/** Living boundaries: clipped and loose hedges, laid hedges, cane, cactus, agave and woven willow, one leg at a time. */
import type { BuildingVector as V } from '../urbanBuildingGeometry';
import { hedgeProfile } from '../city3d/hedge';
import type { FenceWork } from './fenceForms';
import { shaded, type Leg } from './leg';

type Builder = (w: FenceWork, at: { x: number; y: number; dx: number; dy: number }) => void;
const LEAF = 'city3d:detail:leaves',
  WOOD = 'city3d:detail:weathered-wood';

/** A few small petals on a flank or on the crown. */
function blooms(leg: Leg, x: number, y: number, z: number, out: number, colour: string, salt: number): void {
  const r = 0.035 + 0.02 * leg.roll(x, salt),
    m = `${LEAF}@${colour.slice(1)}`;
  leg.face(
    [
      [x - r, y, z],
      [x, y + 0.6 * out, z - r],
      [x + r, y + out, z],
      [x, y + 0.6 * out, z + r],
    ],
    m,
  );
}

/** One crown along the run: the middle of each shrub wider than its foot, its ridge leaning, loose sprays breaking it. */
const loose: Builder = (w, { x: ax, y: ay, dx, dy }) => {
  const { leg, height: H, paint, fine, make } = w,
    half = make.form === 'laid' ? 0.2 : 0.26,
    n = Math.max(1, Math.ceil(leg.len / (fine ? 0.68 : 2.4))),
    step = leg.len / n,
    section = (k: number): V[] => hedgeProfile(ax + dx * k * step, ay + dy * k * step, half, H, fine).map(([offset, z]) => [k * step, offset, z]);
  let last = section(0);
  if (w.starts) leg.face(last, paint.body);
  for (let k = 1; k <= n; k++) {
    const next = section(k),
      mid = (next.length - 1) / 2;
    for (let i = 0; i + 1 < next.length; i++) leg.face([last[i], next[i], next[i + 1], last[i + 1]], shaded(i === mid || i === mid - 1 ? paint.cap : paint.body, 0.92 + 0.16 * leg.roll((k - 0.5) * step, i)));
    if (fine && step > 0.16) {
      const x0 = (k - 1) * step,
        phase = 6.28 * leg.roll(x0, 21),
        width = Math.min(0.16, step * 0.25);
      const spray = (i: number, along: number, out: number, up: number): void => {
        const p = last[i],
          q = next[i],
          x = x0 + step * along,
          y = p[1] + (q[1] - p[1]) * along,
          z = p[2] + (q[2] - p[2]) * along,
          foot: V = [x, y - 0.42 * out, z - 0.36 * up],
          tip: V = [x + width * Math.sin(phase), y + out, z + up];
        leg.face([foot, [x + width, y + out * 0.68, z + up * 0.38], tip], paint.cap);
        leg.face([foot, tip, [x - width, y + out * 0.41, z + up * 0.63]], i === 3 ? paint.cap : paint.body);
      };
      spray(3, 0.46 + 0.19 * Math.cos(phase), 0.085 * (Math.sin(phase) < 0 ? -1 : 1), 0.085 + 0.055 * Math.sin(3 * phase));
      spray(2, 0.5 + 0.21 * Math.cos(phase * 3), -0.14, 0.12 + 0.085 * Math.sin(phase));
      spray(4, 0.5 - 0.21 * Math.cos(phase * 2), 0.14, 0.15 + 0.08 * Math.cos(phase));
      if (make.bloom)
        for (let i = 0; i < 7; i++) {
          const side = i % 2 ? 1 : -1,
            t = leg.roll(x0 + 0.1, 90 + i),
            at = side > 0 ? 4 : 2,
            x = x0 + step * t,
            y = last[at][1] + (next[at][1] - last[at][1]) * t,
            z = last[at][2] + (next[at][2] - last[at][2]) * t;
          blooms(leg, x, y + 0.02 * side, z - 0.35 * leg.roll(x0 + 0.2, 100 + i) * H, 0.05 * side, make.bloom[i % make.bloom.length], i);
        }
    }
    last = next;
  }
  if (w.ends) leg.face(last.reverse(), paint.body);
};

/** A laid hedge: stems bent over between stakes, a binding along the top. */
const laid: Builder = (w, at) => {
  const { leg, height: H, paint, fine } = w;
  loose({ ...w, height: 0.86 * H }, at);
  if (!fine) return;
  const n = Math.max(1, Math.round(leg.len / 0.55));
  for (let k = 0; k < n; k++) {
    const x = ((k + 0.5) * leg.len) / n,
      u = Math.min(leg.len, x + 0.8);
    leg.rod(x, 0, 0.02, 0, H * (1.02 + 0.08 * leg.roll(x, 2)), shaded(paint.post, 1.25, WOOD));
    for (const y of [-0.24, 0.24]) leg.strip(x, u, y, 0.12, 0.12 + 0.55 * H * ((u - x) / 0.8), 0.018, paint.post);
  }
  for (const s of [-1, 1]) for (let k = 0; k < n; k++) leg.strip((k * leg.len) / n, ((k + 1) * leg.len) / n, 0.035 * s, H * (0.95 + (k % 2 ? 0.025 : -0.025) * s), H * (0.95 - (k % 2 ? 0.025 : -0.025) * s), 0.016, shaded(paint.post, 1.35, WOOD));
};

/** Cut to a line: upright flanks, soft edges, a level top the shears have left a little uneven. */
const clipped: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    half = H < 0.8 ? 0.24 : 0.32,
    n = Math.max(1, Math.round(leg.len / (fine ? 0.6 : 2.8))),
    step = leg.len / n;
  const section = (k: number): V[] => {
    const x = k * step,
      u = 0.03 * (leg.roll(x, 3) - 0.5),
      v = 0.035 * (leg.roll(x, 4) - 0.5);
    return [
      [x, -half * 0.88, -0.1],
      [x, -half + u, 0.45 * H],
      [x, -half + 0.03 - u, H - 0.1],
      [x, -half + 0.13, H + v],
      [x, half - 0.13, H - v],
      [x, half - 0.03 + u, H - 0.1],
      [x, half - u, 0.45 * H],
      [x, half * 0.88, -0.1],
    ];
  };
  let last = section(0);
  if (w.starts) leg.face(last, paint.body);
  for (let k = 1; k <= n; k++) {
    const next = section(k);
    for (let i = 0; i < 7; i++) leg.face([last[i], next[i], next[i + 1], last[i + 1]], shaded(i === 3 ? paint.cap : paint.body, (i === 0 || i === 6 ? 0.84 : 1) * (0.94 + 0.12 * leg.roll((k - 0.5) * step, 10 + i))));
    last = next;
  }
  if (w.ends) leg.face(last.reverse(), paint.body);
};

/** Living cane: stems close together, leaning out, their leaves in tufts from the middle up. */
const culms: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    n = Math.max(1, Math.round(leg.len / (fine ? 0.16 : 0.75)));
  for (let k = 0; k < n; k++) {
    const x = ((k + 0.5) * leg.len) / n,
      u = leg.roll(x, 3),
      v = leg.roll(x, 5),
      y = 0.28 * (v - 0.5),
      hi = H * (0.75 + 0.45 * u);
    leg.rod(x, y, fine ? 0.017 : 0.03, -0.05, hi, shaded(paint.cap, 0.95 + 0.25 * v));
    for (let i = 0; i < (fine ? 6 : 2); i++) {
      const z = hi * (0.45 + 0.55 * leg.roll(x, 20 + i)),
        a = 6.28 * leg.roll(x, 40 + i),
        r = (fine ? 1 : 1.9) * (0.2 + 0.14 * leg.roll(x, 60 + i)),
        c = Math.cos(a),
        s = Math.sin(a);
      leg.face(
        [
          [x, y, z],
          [x + 0.5 * r * c - 0.05 * s, y + 0.5 * r * s + 0.05 * c, z + 0.07],
          [x + r * c, y + r * s, z - 0.1],
          [x + 0.5 * r * c + 0.05 * s, y + 0.5 * r * s - 0.05 * c, z + 0.03],
        ],
        shaded(paint.body, 0.85 + 0.35 * leg.roll(x, 80 + i), LEAF),
      );
    }
  }
};

/** An upright fluted stem with a rounded head. */
function stem(leg: Leg, x: number, y: number, r: number, hi: number, m: string, sides: number): void {
  const at = (i: number, t: number, z: number): V => [x + r * t * Math.cos((i * 2 * Math.PI) / sides), y + r * t * Math.sin((i * 2 * Math.PI) / sides), z];
  for (let i = 0; i < sides; i++) {
    const tone = shaded(m, i % 2 ? 0.88 : 1.08);
    leg.face([at(i, 0.9, -0.08), at(i + 1, 0.9, -0.08), at(i + 1, 1, hi - r), at(i, 1, hi - r)], tone);
    leg.face([at(i, 1, hi - r), at(i + 1, 1, hi - r), at(i + 1, 0.55, hi - 0.25 * r), at(i, 0.55, hi - 0.25 * r)], tone);
    leg.face([at(i, 0.55, hi - 0.25 * r), at(i + 1, 0.55, hi - 0.25 * r), [x, y, hi]], shaded(m, 1.12));
  }
}
/** Organ-pipe cactus in a close row, or the many thin arms of a euphorbia. */
const columns: Builder = w => {
  const { leg, make, height: H, paint, fine } = w,
    thin = !!make.ribs,
    n = Math.max(1, Math.round(leg.len / ((thin ? 0.14 : 0.23) * (fine ? 1 : 2.2))));
  for (let k = 0; k < n; k++) {
    const x = ((k + 0.5) * leg.len) / n,
      u = leg.roll(x, 3),
      v = leg.roll(x, 5);
    const y = (thin ? 0.3 : 0.1) * (v - 0.5),
      r = (thin ? 0.035 : 0.085) * (0.85 + 0.3 * v),
      hi = H * (0.62 + 0.45 * u),
      m = shaded(paint.body, 0.88 + 0.24 * v, LEAF);
    if (fine) stem(leg, x, y, r, hi, m, thin ? 4 : 6);
    else leg.rod(x, y, 1.9 * r, -0.08, hi, m);
  }
};

/** Prickly pear: flat pads growing out of each other, a few fruits on the upper ones. */
const pads: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    n = Math.max(1, Math.round(leg.len / (fine ? 0.62 : 0.8))),
    corners = fine ? 7 : 4;
  for (let k = 0; k < n; k++) {
    const x0 = ((k + 0.5) * leg.len) / n,
      rows = fine ? 4 : 2,
      pad = H / rows;
    for (let row = 0; row < rows; row++)
      for (let i = 0; i < (row === 0 ? 1 : 2); i++) {
        const salt = 10 * row + i,
          a = Math.PI * leg.roll(x0, salt),
          c = Math.cos(a),
          s = 0.6 * Math.sin(a),
          x = x0 + (i ? 1 : -1) * (row ? 0.16 : 0) * (0.6 + leg.roll(x0, salt + 1)),
          y = 0.24 * (leg.roll(x0, salt + 2) - 0.5),
          z = (row + 0.5) * pad * 0.95,
          r = (fine ? 0.52 : 0.6) * pad * (1.1 - 0.1 * row),
          ring: V[] = Array.from({ length: corners }, (_, j) => {
            const t = (j * 2 * Math.PI) / corners;
            return [x + 0.78 * r * Math.sin(t) * c, y + 0.78 * r * Math.sin(t) * s, z - r * Math.cos(t) * 1.1];
          });
        leg.face(ring, shaded(paint.body, 0.86 + 0.3 * leg.roll(x0, salt + 3), LEAF));
        if (fine && row === rows - 1) for (const t of [-0.35, 0.3]) leg.rod(x + r * t * c, y + r * t * s, 0.018, z + r * 0.95, z + r * 1.2, `${LEAF}@a5564a`);
      }
  }
};

/** Agave: rosettes of stiff folded leaves, one plant touching the next. */
const agave: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    n = Math.max(1, Math.round(leg.len / 0.85)),
    leaves = fine ? 13 : 7;
  for (let k = 0; k < n; k++) {
    const x = ((k + 0.5) * leg.len) / n,
      turn = 6.28 * leg.roll(x, 3),
      size = 0.85 + 0.3 * leg.roll(x, 4);
    for (let i = 0; i < leaves; i++) {
      const a = turn + i * 2.4,
        rise = 0.35 + (0.65 * i) / leaves,
        c = Math.cos(a),
        s = Math.sin(a),
        r = 0.62 * size * (1.15 - 0.85 * rise),
        z = H * size * rise,
        half = 0.055,
        tone = shaded(paint.body, 0.86 + (0.26 * i) / leaves, LEAF);
      if (!fine) {
        leg.face(
          [
            [x - 2 * half * s, 2 * half * c, 0.02],
            [x + 2 * half * s, -2 * half * c, 0.02],
            [x + r * c, r * s, z],
          ],
          tone,
        );
        continue;
      }
      for (const side of [-1, 1])
        leg.face(
          [
            [x, 0, 0.02],
            [x + 0.55 * r * c - side * half * s, 0.55 * r * s + side * half * c, 0.5 * z + 0.05],
            [x + r * c, r * s, z],
            [x + 0.5 * r * c, 0.5 * r * s, 0.42 * z],
          ],
          side < 0 ? tone : shaded(tone, 0.88),
        );
    }
  }
};

/** Living willow: rods crossed in diamonds, rooted, in leaf, tied into arches along the top. */
const withies: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    cell = fine ? 0.36 : 1.2,
    n = Math.max(1, Math.round(leg.len / cell)),
    step = leg.len / n,
    bark = shaded(paint.post, 1.25, WOOD);
  for (let k = 0; k < n; k++)
    for (const s of [-1, 1]) {
      // Each rod leans two cells over and bends back to its neighbour at the top.
      const rows = fine ? 4 : 2,
        x = (t: number): number => Math.min(leg.len, Math.max(0, (k + 0.5) * step + s * step * (2 * t - t * t))),
        z = (t: number): number => H * (t - 0.06 * t * t),
        y = 0.018 * s;
      for (let i = 0; i < rows; i++) {
        const t = i / rows,
          u = (i + 1) / rows;
        leg.strip(x(t), x(u), y, z(t), z(u), fine ? 0.015 : 0.022, bark);
        for (let j = 0; j < (fine ? 3 : 1); j++) {
          const at = t + (u - t) * leg.roll(x(t) + 0.1 * j, 7 + i),
            a = 6.28 * leg.roll(x(t) + 0.1 * j, 30 + i),
            r = (fine ? 0.1 : 0.34) * (0.7 + 0.6 * leg.roll(x(t) + 0.1 * j, 50 + i)),
            [px, pz] = [x(at), z(at)];
          leg.face(
            [
              [px, y, pz],
              [px + r * Math.cos(a), y + s * 0.5 * r, pz + 0.35 * r],
              [px + 1.3 * r * Math.cos(a), y + s * 0.9 * r, pz + 0.1 + 0.5 * r * Math.sin(a)],
            ],
            shaded(paint.body, 0.85 + 0.4 * leg.roll(px, 9), LEAF),
          );
        }
      }
    }
  if (!fine) return;
  for (let k = 0; k < n; k++) {
    const x = k * step;
    leg.strip(x, x + step / 2, 0, H * 0.93, H * 1.06, 0.014, bark);
    leg.strip(x + step / 2, x + step, 0, H * 1.06, H * 0.93, 0.014, bark);
  }
};

/** Cut thorn heaped in a bank: forked boughs on both flanks, no two alike. */
const thorn: Builder = w => {
  const { leg, height: H, paint, fine } = w,
    half = 0.5,
    n = Math.max(1, Math.round(leg.len / (fine ? 0.9 : 2.2))),
    step = leg.len / n;
  const section = (k: number): V[] => {
    const x = k * step,
      u = (salt: number): number => leg.roll(x, salt);
    return [
      [x, -half, -0.1],
      [x, -half * (0.85 + 0.25 * u(3)), H * (0.3 + 0.15 * u(4))],
      [x, -half * (0.35 + 0.25 * u(5)), H * (0.6 + 0.2 * u(6))],
      [x, half * 0.4 * (u(7) - 0.5), H * (0.72 + 0.2 * u(8))],
      [x, half * (0.35 + 0.25 * u(9)), H * (0.58 + 0.2 * u(10))],
      [x, half * (0.85 + 0.25 * u(11)), H * (0.3 + 0.15 * u(12))],
      [x, half, -0.1],
    ];
  };
  let last = section(0);
  if (w.starts) leg.face(last, paint.body);
  for (let k = 1; k <= n; k++) {
    const next = section(k),
      x = (k - 1) * step;
    for (let i = 0; i < 6; i++) leg.face([last[i], next[i], next[i + 1], last[i + 1]], shaded(paint.body, 0.72 + 0.3 * leg.roll(x + 0.3, 20 + i), 'city3d:detail:brush'));
    for (let i = 0; i < (fine ? 9 : 4); i++) {
      const u = leg.roll(x + 0.2, 30 + i),
        v = leg.roll(x + 0.2, 50 + i),
        side = i % 2 ? 1 : -1,
        from = x + step * u,
        to = Math.min(leg.len, Math.max(0, from + 1.1 * (v - 0.35))),
        z = H * (0.12 + 0.55 * v),
        y = side * half * (1.02 - 0.55 * v),
        top = z + 0.5 * H * (0.35 + 0.5 * u),
        m = shaded(i % 3 ? paint.post : paint.cap, 0.9 + 0.35 * u, 'city3d:detail:thornwood');
      leg.rail(from, to, y, y * 0.8, z, top, fine ? 0.024 : 0.04, m);
      if (fine) leg.strip((from + to) / 2, Math.min(leg.len, (from + to) / 2 + 0.3), y * 0.92, (z + top) / 2, top + 0.12 * H, 0.014, m);
    }
    last = next;
  }
  if (w.ends) leg.face(last.reverse(), paint.body);
};

export const HEDGES: Record<string, Builder> = { loose, laid, clipped, culms, columns, pads, agave, withies, thorn };
