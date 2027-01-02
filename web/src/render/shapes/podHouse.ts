/**
 * Homes of shells: each a rounded solid between a ball and a box, with round eyes set in it, a door in a thick collar,
 * legs under it and tubes to its neighbours. Stations of a colony, and houses that look grown.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { rod } from './shell';
import { block, loft, type ShapeSink } from './shapeSink';

export interface PodLook {
  skins: string[][];
  /** Collars of the windows and the door. */
  collar: string;
  glass: string;
  lit: string;
  door: string;
  leg: string;
  tube: string;
  metal: string;
  panel: string;
  /** Skin drawn in plates with seams, or in one coat. */
  plates: boolean;
  /** Turf that ends on a brow of bare shell round each opening. */
  brow: boolean;
}
export interface PodPlan {
  /** Middle, half sizes, turn, squareness of the section and of the outline, tone. */
  shells: [number, number, number, number, number, number, number, number, number, number][];
  /** Shell, bearing, height angle, half width, half height. */
  eyes: [number, number, number, number, number][];
  /** Shell, bearing, width, height. */
  doors: [number, number, number, number][];
  legs: [number, number][];
  /** Ends, height of the middle, radius. */
  tubes: [number, number, number, number, number, number][];
  gear: string[];
  seed: number;
}
export const POD_DETAIL = { minimal: 0, flat: 1, v2: 2, crafted: 3, ultra: 4 } as const;

const draw = (seed: number, i: number, j = 0): number => {
  const x = Math.sin(seed * 12.9898 + i * 78.233 + j * 37.719) * 43758.5453;
  return x - Math.floor(x);
};
const power = (v: number, m: number): number => Math.sign(v) * Math.abs(v) ** m;
type Shell = PodPlan['shells'][number];

/** Point of a shell at a bearing and a height angle, `out` metres off its skin along its radius. */
function point([x, y, z, hx, hy, hz, turn, sv, sh]: Shell, a: number, e: number, out = 0): Vertex3 {
  const c = power(Math.cos(e), sv),
    u = (hx + out) * c * power(Math.cos(a), sh),
    v = (hy + out) * c * power(Math.sin(a), sh);
  return { x: x + u * Math.cos(turn) - v * Math.sin(turn), y: y + u * Math.sin(turn) + v * Math.cos(turn), z: z + (hz + out) * power(Math.sin(e), sv) };
}
const sub = (a: Vertex3, b: Vertex3): Vertex3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const unit = (a: Vertex3): Vertex3 => {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};
/** Axes of the skin where a window is set: along it, up it, out of it. */
function axes(s: Shell, a: number, e: number): { o: Vertex3; u: Vertex3; v: Vertex3; n: Vertex3 } {
  const o = point(s, a, e),
    u = unit(sub(point(s, a + 0.04, e), point(s, a - 0.04, e))),
    w = unit(sub(point(s, a, e + 0.04), point(s, a, e - 0.04))),
    n = unit({ x: u.y * w.z - u.z * w.y, y: u.z * w.x - u.x * w.z, z: u.x * w.y - u.y * w.x });
  return { o, u, v: { x: n.y * u.z - n.z * u.y, y: n.z * u.x - n.x * u.z, z: n.x * u.y - n.y * u.x }, n };
}

/** True where a point is well inside one of the shells. */
function buried(p: Vertex3, shells: readonly Shell[]): boolean {
  return shells.some(s => {
    const [x, y, z] = [p.x - s[0], p.y - s[1], (p.z - s[2]) / s[5]];
    if (Math.abs(z) > 1) return false;
    const [c, n] = [Math.cos(s[6]), Math.sin(s[6])];
    return ((x * c + y * n) / s[3]) ** 2 + ((y * c - x * n) / s[4]) ** 2 + z * z < 0.97;
  });
}

function shell(sink: ShapeSink, s: Shell, index: number, look: PodLook, fine: number, seed: number, others: readonly Shell[]): void {
  const skins = look.skins[s[9] % look.skins.length],
    n = [10, 14, 20, 28, 36][fine],
    m = [4, 5, 8, 11, 14][fine],
    // Rows stop where the shell meets the ground, or close under it.
    low = s[2] - s[5] < 0 ? -Math.asin(Math.min(1, (s[2] + 0.1) / s[5]) ** (1 / s[7])) : -Math.PI / 2,
    at = (i: number, j: number): Vertex3 => point(s, (i / n) * 2 * Math.PI, low + (Math.PI / 2 - low) * (j / m));
  // In a heap of rooms most of a shell is inside its neighbours.
  const near = others.filter(o => o !== s && Math.hypot(o[0] - s[0], o[1] - s[1]) < Math.max(o[3], o[4]) + Math.max(s[3], s[4])),
    hidden = Array.from({ length: n * (m + 1) }, (_, k) => near.length > 0 && buried(at(k % n, Math.floor(k / n)), near)),
    lost = (i: number, j: number): boolean => hidden[j * n + (i % n)];
  for (let j = 0; j < m; j++)
    for (let i = 0; i < n; i++) {
      if (lost(i, j) && lost(i + 1, j) && lost(i, j + 1) && lost(i + 1, j + 1)) continue;
      // Plates two cells wide, each from its own batch; a coat of plaster only darkens towards its foot.
      const k = look.plates ? draw(seed + index, (i >> 1) % (n >> 1), j >> 1) : j < 1 ? 0.99 : 0.25 + 0.5 * draw(seed + index, i >> 2, j >> 2),
        skin = skins[Math.min(skins.length - 1, Math.floor(k * skins.length))],
        q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
      sink.face(j === m - 1 ? q.slice(0, 3) : j === 0 && low <= -Math.PI / 2 + 1e-6 ? q.slice(1) : q, skin);
    }
  if (!look.plates || fine < 3) return;
  // Seams between the plates.
  for (let i = 0; i < n; i += fine > 3 ? 4 : 6) {
    const a = (i / n) * 2 * Math.PI;
    for (let j = 1; j < m - 1; j++) {
      const e = (k: number): number => low + (Math.PI / 2 - low) * (k / m),
        w = 0.035 / Math.max(0.5, s[3]);
      sink.face([point(s, a - w, e(j), 0.02), point(s, a + w, e(j), 0.02), point(s, a + w, e(j + 1), 0.02), point(s, a - w, e(j + 1), 0.02)], look.metal);
    }
  }
}

function eye(sink: ShapeSink, s: Shell, [, a, e, hw, hh]: PodPlan['eyes'][number], i: number, look: PodLook, fine: number, seed: number): void {
  if (!fine) return;
  const { o, u, v, n } = axes(s, a, e),
    k = [0, 8, 10, 14, 20][fine],
    ring = (r: number, out: number): Vertex3[] =>
      Array.from({ length: k }, (_, q) => {
        const t = (q / k) * 2 * Math.PI,
          // A wide eye has a flat sill.
          [x, y] = [Math.cos(t) * hw * r, Math.max(-0.72, Math.sin(t)) * hh * r];
        // The collar follows the bend of the shell.
        const bend = (x * x) / (2 * Math.max(1, s[3])) + (y * y) / (2 * Math.max(1, s[5]));
        return { x: o.x + u.x * x + v.x * y + n.x * (out - bend * 0.7), y: o.y + u.y * x + v.y * y + n.y * (out - bend * 0.7), z: o.z + u.z * x + v.z * y + n.z * (out - bend * 0.7) };
      }),
    thick = look.brow ? 1.32 : 1.2;
  if (fine > 1) {
    const proud = look.brow ? 0.3 : 0.1;
    loft(sink, ring(thick, -0.12), ring(thick * 0.97, proud), look.collar);
    loft(sink, ring(thick * 0.97, proud), ring(1, proud * 0.9), look.collar);
    loft(sink, ring(1, proud * 0.9), ring(0.97, -0.02), look.collar);
  }
  // Its bearing on the wall of the room; a light in the crown of the shell has none.
  if (e < 0.9) {
    const w = point(s, a, 0),
      l = Math.hypot(u.x, u.y) || 1,
      end = (k: number): Vertex3 => ({ x: w.x + (u.x / l) * hw * k, y: w.y + (u.y / l) * hw * k, z: o.z - 0.72 * hh });
    sink.opening?.('window', end(-1), end(1), o.z + hh);
  }
  const lit = draw(seed, i, 7) > 0.93;
  // Seen from outside: the glass is a fan, slightly domed.
  const edge = ring(fine > 1 ? 0.98 : 1, 0.03),
    hub = { x: o.x + n.x * 0.1, y: o.y + n.y * 0.1, z: o.z + n.z * 0.1 };
  for (let q = 0; q < k; q++) sink.face([hub, edge[q], edge[(q + 1) % k]], lit ? look.lit : look.glass);
  if (fine > 2 && hw > 0.9)
    for (const t of [-0.45, 0, 0.45]) {
      const bar = (y: number, d: number): Vertex3 => ({ x: o.x + u.x * (hw * t + d) + v.x * y + n.x * 0.08, y: o.y + u.y * (hw * t + d) + v.y * y + n.y * 0.08, z: o.z + u.z * (hw * t + d) + v.z * y + n.z * 0.08 }),
        h = hh * Math.sqrt(1 - t * t) * 0.95;
      sink.face([bar(-hh * 0.7, -0.035), bar(-hh * 0.7, 0.035), bar(h, 0.035), bar(h, -0.035)], look.metal);
    }
}

/** A door in a collar that stands straight out of the shell, whatever its slope; steps to it when it stands high. */
function door(sink: ShapeSink, s: Shell, [, a, width, height]: PodPlan['doors'][number], steps: boolean, look: PodLook, fine: number): void {
  const foot = Math.max(0, s[2] - s[5] * 0.72),
    low = Math.max(-1.2, Math.min(1.2, Math.asin(Math.max(-1, Math.min(1, (foot + 0.3 - s[2]) / s[5]))))),
    p = point(s, a, low),
    b = a + s[6],
    [c, d] = [Math.cos(b), Math.sin(b)],
    k = [1, 3, 5, 7, 9][fine],
    ring = (w: number, h: number, out: number): Vertex3[] => {
      // An arch: two straight sides and a round head.
      const pts: [number, number][] = [
        [-w / 2, 0],
        [w / 2, 0],
      ];
      for (let i = 0; i <= k; i++) pts.push([(w / 2) * Math.cos((i / k) * Math.PI), h - w / 2 + (w / 2) * Math.sin((i / k) * Math.PI)]);
      return pts.map(([u, z]) => ({ x: p.x + c * out - d * u, y: p.y + d * out + c * u, z: foot + z }));
    };
  const out = 0.55,
    wall = point(s, a, 0),
    jamb = (u: number): Vertex3 => ({ x: wall.x - d * u, y: wall.y + c * u, z: foot });
  sink.opening?.('door', jamb(-width / 2), jamb(width / 2), foot + height);
  loft(sink, ring(width + 0.5, height + 0.3, -1.6), ring(width + 0.5, height + 0.3, out), look.collar);
  loft(sink, ring(width + 0.5, height + 0.3, out), ring(width, height, out), look.collar);
  loft(sink, ring(width, height, out), ring(width, height, out - 0.4), look.collar);
  sink.face(ring(width, height, out - 0.4), look.door);
  if (fine > 1) {
    const q = (u: number, z: number): Vertex3 => ({ x: p.x + c * (out - 0.38) - d * u, y: p.y + d * (out - 0.38) + c * u, z: foot + z }),
      r = width * 0.2;
    sink.face(
      Array.from({ length: 10 }, (_, i) => q(r * Math.cos((i / 10) * 2 * Math.PI), height * 0.68 + r * Math.sin((i / 10) * 2 * Math.PI))),
      look.glass,
    );
  }
  if (!steps || foot < 0.3) return;
  const n = Math.max(2, Math.round(foot / 0.2));
  for (let i = 0; i < n; i++) {
    const o = out + 0.14 + i * 0.27;
    block(sink, p.x + c * o, p.y + d * o, foot - (foot * (i + 1)) / (n + 1) - 0.05, 0.3, width + 0.3, 0.06, b, look.metal);
  }
  if (fine < 3) return;
  for (const side of [-1, 1]) {
    const u = (side * (width + 0.3)) / 2,
      l = out + n * 0.27;
    for (const h of [0, 0.95]) rod(sink, [q2(p, c, d, out, u, foot + h), q2(p, c, d, l, u, h)], 0.035, 0.035, 4, look.metal);
  }
}
const q2 = (p: Vertex3, c: number, d: number, out: number, u: number, z: number): Vertex3 => ({ x: p.x + c * out - d * u, y: p.y + d * out + c * u, z });

export function podHouse(sink: ShapeSink, plan: PodPlan, look: PodLook, detail: keyof typeof POD_DETAIL): void {
  const fine = POD_DETAIL[detail],
    { seed } = plan;
  plan.shells.forEach((s, i) => shell(sink, s, i, look, plan.shells.length > 8 ? Math.min(fine, 3) - (fine > 2 ? 1 : 0) : fine, seed, plan.shells));
  plan.eyes.forEach((e, i) => eye(sink, plan.shells[e[0]], e, i, look, fine, seed));
  if (sink.room) {
    for (const s of plan.shells)
      sink.room(
        Array.from({ length: 24 }, (_, i) => point(s, (i / 24) * 2 * Math.PI, 0)),
        Math.max(0, s[2] - s[5] * 0.72),
        s[2] + s[5],
        { single: true },
      );
    // One walks from shell to shell in the tubes.
    for (const [x0, y0, x1, y1, z, r] of plan.tubes) {
      const l = Math.hypot(x1 - x0, y1 - y0) || 1,
        [nx, ny] = [(-(y1 - y0) / l) * r, ((x1 - x0) / l) * r];
      sink.room(
        [
          { x: x0 - nx, y: y0 - ny },
          { x: x1 - nx, y: y1 - ny },
          { x: x1 + nx, y: y1 + ny },
          { x: x0 + nx, y: y0 + ny },
        ],
        z - r,
        z + r,
        { single: true },
      );
    }
  }
  for (const d of plan.doors) door(sink, plan.shells[d[0]], d, plan.gear.includes('steps'), look, fine);
  for (const [i, n] of plan.legs) {
    const s = plan.shells[i];
    for (let k = 0; k < n; k++) {
      const a = ((k + 0.5) / n) * 2 * Math.PI,
        hip = point([...s.slice(0, 7), 1, s[8], 0] as Shell, a, -0.75),
        foot = point([...s.slice(0, 7), 1, s[8], 0] as Shell, a, -0.15);
      rod(sink, [hip, { x: foot.x * 0.8 + hip.x * 0.2, y: foot.y * 0.8 + hip.y * 0.2, z: 0 }], 0.13, 0.09, fine > 2 ? 7 : 4, look.leg);
      if (fine > 1) block(sink, foot.x * 0.8 + hip.x * 0.2, foot.y * 0.8 + hip.y * 0.2, 0, 0.8, 0.5, 0.1, s[6] + a, look.leg);
    }
  }
  for (const [x0, y0, x1, y1, z, r] of plan.tubes) {
    const n = fine > 2 ? 12 : 7,
      at = (t: number): Vertex3 => ({ x: x0 + (x1 - x0) * t, y: y0 + (y1 - y0) * t, z });
    rod(sink, [at(0), at(1)], r, r, n, look.tube);
    // Bellows: a rib each half metre.
    if (fine > 2) for (let k = 1, m = Math.round(Math.hypot(x1 - x0, y1 - y0) / 0.5); k < m; k++) rod(sink, [at((k - 0.16) / m), at((k + 0.16) / m)], r * 1.07, r * 1.07, n, look.metal);
  }
  if (fine < 2) return;
  const [main] = plan.shells;
  if (plan.gear.includes('mast')) {
    const x = main[0] + main[3] * 0.45,
      y = main[1] + main[4] * 0.2,
      z = main[2] + main[5] * 0.8;
    rod(
      sink,
      [
        { x, y, z },
        { x, y, z: z + 3.2 },
      ],
      0.05,
      0.03,
      5,
      look.metal,
    );
    // A dish turned to its satellite.
    const ring = (r: number, d: number): Vertex3[] => Array.from({ length: 10 }, (_, i) => ({ x: x + r * Math.cos((i / 10) * 2 * Math.PI), y: y - 0.1 - d + 0.5 * r * Math.sin((i / 10) * 2 * Math.PI), z: z + 1.5 + d * 0.5 + 0.86 * r * Math.sin((i / 10) * 2 * Math.PI) }));
    loft(sink, ring(0.12, 0), ring(0.62, 0.22), look.tube);
    sink.face(ring(0.6, 0.18), look.metal);
  }
  if (plan.gear.includes('panels')) {
    const last = plan.shells[plan.shells.length - 1],
      side = last[0] > 0 ? -1 : 1;
    for (let k = 0; k < 2; k++) {
      const [x, y] = [side * (2.4 + 1.9 * k), -main[4] * 0.2 - 2.2],
        q = [
          { x: x - 0.85, y: y - 0.5, z: 0.5 },
          { x: x + 0.85, y: y - 0.5, z: 0.5 },
          { x: x + 0.85, y: y + 0.45, z: 1.5 },
          { x: x - 0.85, y: y + 0.45, z: 1.5 },
        ];
      sink.face(q, look.panel);
      sink.face([...q].reverse(), look.metal);
      block(sink, x, y + 0.1, 0, 0.1, 0.1, 1, 0, look.metal);
    }
  }
}

const wall = (kind: string, ...hex: string[]): string[] => hex.map(c => `city3d:wall:${kind}@${c}`);
const GLASS = 'city3d:wall:opening@3a4448',
  LIT = 'city3d:wall:lit@ab9468';
const STEEL = wall('steel', '6a6b69')[0];
/** White steel gone grey and one red; lime over sprayed concrete; grass over it. */
export const POD_LOOKS = {
  station: {
    skins: [wall('steel', 'b1b0a8', 'bab9b1', 'a6a69f'), wall('steel', '87594b', '8f6151', '7d5447'), wall('steel', '94805a', '9c8862')],
    collar: wall('steel', '8b8b85')[0],
    glass: GLASS,
    lit: LIT,
    door: wall('steel', '7c6a4a')[0],
    leg: wall('steel', '5c5f60')[0],
    tube: wall('steel', '9c9b93')[0],
    metal: STEEL,
    panel: 'city3d:wall:opening@2f3c4c',
    plates: true,
    brow: false,
  },
  bubble: {
    skins: [wall('plaster', '9f8d76', 'a7957e', '897a66'), wall('plaster', 'a89a84', 'a1927b', '8c7e6a'), wall('plaster', '998471', 'a18c79', '826f60')],
    collar: wall('plaster', '97806a')[0],
    glass: GLASS,
    lit: LIT,
    door: wall('wood', '6a5240')[0],
    leg: STEEL,
    tube: wall('plaster', 'a98c6d')[0],
    metal: wall('wood', '5d4d3e')[0],
    panel: GLASS,
    plates: false,
    brow: false,
  },
  swell: {
    skins: [['city3d:cover:turf@747a52', 'city3d:cover:turf@7c8058', 'city3d:cover:turf@6c7150']],
    collar: wall('plaster', 'b5aa91')[0],
    glass: GLASS,
    lit: LIT,
    door: wall('wood', '6d5a44')[0],
    leg: STEEL,
    tube: wall('plaster', 'b5aa91')[0],
    metal: wall('wood', '655542')[0],
    panel: GLASS,
    plates: false,
    brow: true,
  },
} satisfies Record<string, PodLook>;
export type PodLookName = keyof typeof POD_LOOKS;
