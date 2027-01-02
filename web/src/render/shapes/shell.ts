/**
 * Elven building: light shells of thin overlapping strakes, like a boat turned over, on bent ribs. Nothing straight
 * but the masts. One roof shape serves the ring house round a trunk, the cradle between two trees and the pavilion.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { loft, type ShapeSink } from './shapeSink';

export interface ShellLook {
  strakes: string[];
  rib: string;
  floor: string;
  under: string;
  wall: string;
  glass: string;
  copper: string;
  light: string;
  bark: string;
}
export const SHELL_DETAIL = { minimal: { round: 10, rows: 2, fine: 0 }, flat: { round: 14, rows: 3, fine: 0 }, v2: { round: 22, rows: 5, fine: 1 }, crafted: { round: 32, rows: 7, fine: 2 }, ultra: { round: 44, rows: 9, fine: 3 } } as const;
export type ShellDetail = (typeof SHELL_DETAIL)[keyof typeof SHELL_DETAIL];

/** Outline of a leaf in plan: round at the back, drawn to a tip on the side of `view`. */
export interface Leaf {
  x: number;
  y: number;
  /** Radius across, and how much farther the tip reaches than the back. */
  radius: number;
  tip: number;
  view: number;
}
const turn = (a: number, b: number): number => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const reach = (l: Leaf, a: number): number => l.radius * (1 + l.tip * Math.exp(-((turn(a, l.view) / 0.55) ** 2)));
const on = (l: Leaf, a: number, k: number, z: number): Vertex3 => ({ x: l.x + Math.cos(a) * reach(l, a) * k, y: l.y + Math.sin(a) * reach(l, a) * k, z });
const ringAt = (l: Leaf, n: number, k: number, z: number | ((a: number) => number)): Vertex3[] =>
  Array.from({ length: n }, (_, i) => {
    const a = l.view + (i / n) * 2 * Math.PI;
    return on(l, a, k, typeof z === 'number' ? z : z(a));
  });

/** A bent rod through points, thinner at its end. */
export function rod(sink: ShapeSink, path: readonly Vertex3[], r0: number, r1: number, sides: number, material: string): void {
  const n = path.length;
  let low: Vertex3[] | undefined;
  path.forEach((c, i) => {
    const a = path[Math.max(0, i - 1)],
      b = path[Math.min(n - 1, i + 1)],
      l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1,
      d = { x: (b.x - a.x) / l, y: (b.y - a.y) / l, z: (b.z - a.z) / l },
      flat = Math.hypot(d.x, d.y),
      u = flat > 0.2 ? { x: d.y / flat, y: -d.x / flat, z: 0 } : { x: 1, y: 0, z: 0 },
      v = { x: d.y * u.z - d.z * u.y, y: d.z * u.x - d.x * u.z, z: d.x * u.y - d.y * u.x },
      r = r0 + ((r1 - r0) * i) / (n - 1);
    // The ring turns against the clock seen from the end of the rod.
    const ring = Array.from({ length: sides }, (_, k) => {
      const t = (k / sides) * 2 * Math.PI,
        p = Math.cos(t) * r,
        q = Math.sin(t) * r;
      return { x: c.x + u.x * p + v.x * q, y: c.y + u.y * p + v.y * q, z: c.z + u.z * p + v.z * q };
    });
    if (low) loft(sink, low, ring, material);
    low = ring;
  });
}
const bend = (a: Vertex3, c: Vertex3, b: Vertex3, n: number): Vertex3[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n,
      s = 1 - t;
    return { x: s * s * a.x + 2 * s * t * c.x + t * t * b.x, y: s * s * a.y + 2 * s * t * c.y + t * t * b.y, z: s * s * a.z + 2 * s * t * c.z + t * t * b.z };
  });

/** The roof: almost upright at the top, then sweeping out to an eave that lifts at the tip of the leaf. */
export function shellRoof(sink: ShapeSink, leaf: Leaf, eave: number, rise: number, collar: number, lift: number, look: ShellLook, d: ShellDetail): void {
  const n = d.round,
    profile = (t: number): number => t ** 1.75,
    share = (a: number): number => Math.exp(-((turn(a, leaf.view) / 0.7) ** 2)),
    top = collar / leaf.radius,
    ring = (t: number, drop = 0): Vertex3[] =>
      Array.from({ length: n }, (_, i) => {
        const a = leaf.view + (i / n) * 2 * Math.PI,
          k = top + (1 - top) * (1 - t),
          p = on(leaf, a, k, 0),
          // Towards the collar the leaf becomes round again.
          c = { x: leaf.x + Math.cos(a) * leaf.radius * k, y: leaf.y + Math.sin(a) * leaf.radius * k },
          back = t * t;
        return { x: p.x + (c.x - p.x) * back, y: p.y + (c.y - p.y) * back, z: eave + rise * profile(t) + (lift * share(a) + 0.12 * Math.cos(a * 3)) * (1 - t) ** 2 - drop };
      });
  let low = ring(0);
  sink.face(ring(0, 0.07).reverse(), look.under);
  loft(sink, ring(0, 0.1), low, look.rib);
  for (let i = 1; i <= d.rows; i++) {
    // Each strake laps over the one below it.
    const lap = d.fine > 1 && i < d.rows ? 0.035 : 0,
      high = ring(i / d.rows, lap);
    loft(sink, low, high, look.strakes[i % look.strakes.length]);
    low = ring(i / d.rows);
    if (lap) loft(sink, high, low, look.rib);
  }
  sink.face(low, look.copper);
  if (!d.fine) return;
  // Ribs run down the shell and end in the air, past the eave.
  const ribs = d.fine > 1 ? 9 : 5;
  for (let i = 0; i < ribs; i++) {
    const a = leaf.view + (i / ribs) * 2 * Math.PI,
      path = Array.from({ length: d.fine > 1 ? 7 : 4 }, (_, j, all = d.fine > 1 ? 6 : 3) => {
        const t = 1 - j / all,
          k = top + (1 - top) * (1 - t) + (j === all ? 0.03 : 0),
          p = on(leaf, a, k, 0),
          c = { x: leaf.x + Math.cos(a) * leaf.radius * k, y: leaf.y + Math.sin(a) * leaf.radius * k };
        return { x: p.x + (c.x - p.x) * t * t, y: p.y + (c.y - p.y) * t * t, z: eave + rise * profile(t) + lift * share(a) * (1 - t) ** 2 + 0.05 + (j === all ? 0.05 : 0) };
      });
    rod(sink, path, 0.045, 0.03, 4, look.rib);
  }
}

/** A floor shaped like a leaf with its thin curved edge, and the railing of bent rods that follows it. */
export function leafFloor(sink: ShapeSink, leaf: Leaf, z: number, gap: [number, number] | undefined, look: ShellLook, d: ShellDetail): void {
  const n = d.round,
    top = ringAt(leaf, n, 1, z),
    edge = ringAt(leaf, n, 1.02, z - 0.1),
    keel = ringAt(leaf, n, 0.55, z - 0.42);
  sink.face(top, look.floor);
  loft(sink, edge, top, look.rib);
  loft(sink, keel, edge, look.under);
  sink.face([...keel].reverse(), look.under);
  if (!d.fine) return;
  const open = (a: number): boolean => !!gap && Math.abs(turn(a, gap[0])) < gap[1],
    posts = d.fine > 1 ? n : n / 2,
    at = (a: number, h: number, out = 0.97): Vertex3 => on(leaf, a, out, z + h);
  for (let i = 0; i < posts; i++) {
    const a = leaf.view + (i / posts) * 2 * Math.PI,
      b = leaf.view + ((i + 1) / posts) * 2 * Math.PI;
    if (open(a) || open(b)) continue;
    rod(sink, [at(a, 0.95, 1), at(b, 0.95, 1)], 0.035, 0.035, 4, look.rib);
    // Each rod leans to the next one: the railing is a row of reeds in the wind.
    if (d.fine > 2) rod(sink, bend(at(a, 0), at(a + 0.01, 0.55, 1.03), at(b, 0.95, 1), 3), 0.018, 0.014, 3, look.rib);
    else rod(sink, [at(a, 0), at(a, 0.95, 1)], 0.02, 0.02, 3, look.rib);
  }
}

/** A round room of tall narrow lights between slender posts, under the shell. */
export function lanternRoom(sink: ShapeSink, x: number, y: number, r: number, z: number, tall: number, door: number, look: ShellLook, d: ShellDetail): void {
  const bays = d.fine > 1 ? 14 : d.fine ? 12 : 8,
    at = (a: number, h: number, k = 1): Vertex3 => ({ x: x + Math.cos(a) * r * k, y: y + Math.sin(a) * r * k, z: z + h });
  sink.room?.(
    Array.from({ length: bays }, (_, i) => at(door + ((i - 0.5) / bays) * 2 * Math.PI, 0)),
    z,
    z + tall,
    { single: true },
  );
  for (let i = 0; i < bays; i++) {
    const a = door + ((i - 0.5) / bays) * 2 * Math.PI,
      b = door + ((i + 0.5) / bays) * 2 * Math.PI,
      m = (a + b) / 2;
    sink.face([at(a, 0), at(b, 0), at(b, tall), at(a, tall)], look.wall);
    if (i && i % 3 === 2) continue;
    // Lancets: three times as high as wide, pointed, lit from inside.
    const w = ((b - a) / 2) * 0.62,
      foot = i ? 0.55 : 0.02,
      head = tall - 0.28,
      spring = head - 0.62,
      out = 1.012;
    const light: Vertex3[] = [at(m - w, foot, out), at(m + w, foot, out), at(m + w, spring, out), at(m + w * 0.55, spring + 0.4, out), at(m, head, out), at(m - w * 0.55, spring + 0.4, out), at(m - w, spring, out)];
    sink.opening?.(i ? 'window' : 'door', light[0], light[1], z + head);
    sink.face(light, i ? look.glass : look.copper);
    if (d.fine < 2) continue;
    for (let k = 1; k < light.length; k++) rod(sink, [light[k], light[(k + 1) % light.length]], 0.022, 0.022, 3, look.rib);
    rod(sink, [at(m, foot, out), at(m, head, out)], 0.014, 0.014, 3, look.rib);
  }
  if (!d.fine) return;
  for (let i = 0; i < bays; i++) {
    const a = door + ((i - 0.5) / bays) * 2 * Math.PI;
    rod(sink, [at(a, 0, 1.01), at(a, tall + 0.1, 1.01)], 0.045, 0.03, 4, look.rib);
  }
}

export interface RingHouse {
  trunk: { x: number; y: number; radius: number };
  floor: number;
  leaf: Leaf;
  /** Centre of the room; it stands beside the trunk, never round it alone. */
  room: { x: number; y: number; radius: number; tall: number };
  rise: number;
}
export function ringHouse(sink: ShapeSink, h: RingHouse, look: ShellLook, d: ShellDetail, gap?: [number, number]): void {
  const { trunk, leaf, room, floor } = h,
    door = Math.atan2(leaf.y + Math.sin(leaf.view) * leaf.radius - room.y, leaf.x + Math.cos(leaf.view) * leaf.radius - room.x);
  leafFloor(sink, leaf, floor, gap, look, d);
  lanternRoom(sink, room.x, room.y, room.radius, floor, room.tall, door, look, d);
  shellRoof(sink, { x: room.x, y: room.y, radius: room.radius * 1.42, tip: 0.5, view: leaf.view }, floor + room.tall - 0.12, h.rise, 0.16, 0.5, look, d);
  // Bent braces spring from the trunk and hold the floor like an open hand.
  const arms = d.fine ? 7 : 4;
  for (let i = 0; i < arms; i++) {
    const a = leaf.view + 0.3 + (i / arms) * 2 * Math.PI,
      end = on(leaf, a, 0.8, floor - 0.25),
      foot = { x: trunk.x + Math.cos(a) * trunk.radius * 0.85, y: trunk.y + Math.sin(a) * trunk.radius * 0.85, z: floor - Math.min(floor * 0.6, 2.9) };
    rod(sink, bend(foot, { x: foot.x + (end.x - foot.x) * 0.2, y: foot.y + (end.y - foot.y) * 0.2, z: floor - 0.55 }, end, d.fine > 1 ? 6 : 3), 0.13, 0.07, d.fine > 1 ? 6 : 4, look.bark);
  }
  if (d.fine) lantern(sink, on(leaf, leaf.view, 0.93, floor + 1.9), look, on(leaf, leaf.view, 0.97, floor));
}

function lantern(sink: ShapeSink, p: Vertex3, look: ShellLook, foot: Vertex3): void {
  rod(sink, bend(foot, { ...foot, z: p.z + 0.5 }, { ...p, z: p.z + 0.32 }, 5), 0.03, 0.02, 4, look.copper);
  const ring = (r: number, z: number): Vertex3[] => Array.from({ length: 6 }, (_, i) => ({ x: p.x + Math.cos((i / 6) * 2 * Math.PI) * r, y: p.y + Math.sin((i / 6) * 2 * Math.PI) * r, z: p.z + z }));
  loft(sink, ring(0.03, -0.2), ring(0.12, 0), look.light);
  loft(sink, ring(0.12, 0), ring(0.02, 0.3), look.light);
}

/** A stair that turns with the trunk, each tread a thin blade held by the bark and by one bent string. */
export function turningStair(sink: ShapeSink, trunk: { x: number; y: number; radius: number }, from: number, to: number, start: number, look: ShellLook, d: ShellDetail): void {
  const steps = Math.round((to - from) / (d.fine > 1 ? 0.24 : d.fine ? 0.4 : 0.9)),
    pitch = 0.62,
    inner = trunk.radius * 0.8,
    outer = trunk.radius + 1.05,
    angle = (z: number): number => start + ((z - from) * pitch) / 1,
    at = (a: number, r: number, z: number): Vertex3 => ({ x: trunk.x + Math.cos(a) * r, y: trunk.y + Math.sin(a) * r, z });
  const string: Vertex3[] = [];
  for (let i = 0; i <= steps; i++) {
    const z = from + ((to - from) * i) / steps,
      a = angle(z),
      w = ((to - from) / steps) * pitch * 0.62;
    const top = [at(a - w, inner, z), at(a - w, outer, z), at(a + w, outer, z), at(a + w, inner, z)];
    sink.face(top, look.floor);
    sink.face(top.map(p => ({ ...p, z: p.z - 0.06 })).reverse(), look.under);
    loft(
      sink,
      top.map(p => ({ ...p, z: p.z - 0.06 })),
      top,
      look.rib,
    );
    string.push(at(a, outer, z + 0.9));
    if (d.fine > 1) rod(sink, [at(a, outer, z), at(a, outer, z + 0.9)], 0.016, 0.016, 3, look.rib);
  }
  if (d.fine) rod(sink, string, 0.035, 0.035, 4, look.rib);
}

/** A great trunk with its roots, its bark in folds; the crown above belongs to the trees of the map. */
export function greatTrunk(sink: ShapeSink, t: { x: number; y: number; radius: number }, height: number, look: ShellLook, d: ShellDetail): void {
  const n = d.fine > 1 ? 20 : d.fine ? 14 : 8,
    levels: [number, number, number][] = [
      [-0.2, 2.1, 0.5],
      [0.35, 1.5, 0.34],
      [1.3, 1.14, 0.16],
      [height * 0.45, 0.95, 0.09],
      [height * 0.8, 0.8, 0.08],
      [height, 0.66, 0.06],
    ];
  let low: Vertex3[] | undefined;
  for (const [z, k, fold] of levels) {
    const ring = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * 2 * Math.PI,
        r = t.radius * k * (1 + fold * Math.cos(a * 5 + z * 0.25) + fold * 0.4 * Math.cos(a * 9 - z * 0.3));
      return { x: t.x + Math.cos(a) * r, y: t.y + Math.sin(a) * r, z };
    });
    if (low) loft(sink, low, ring, look.bark);
    low = ring;
  }
}

/** A house slung between two trees: a hull below, the same hull turned over above, lights between them. */
export function cradleHouse(sink: ShapeSink, c: { x: number; y: number; z: number; angle: number; half: number; width: number; tall: number }, look: ShellLook, d: ShellDetail): void {
  const n = d.fine > 1 ? 18 : d.fine ? 12 : 6,
    rows = d.fine > 1 ? 5 : 3,
    ca = Math.cos(c.angle),
    sa = Math.sin(c.angle),
    at = (u: number, v: number, z: number): Vertex3 => ({ x: c.x + u * ca - v * sa, y: c.y + u * sa + v * ca, z: c.z + z }),
    beam = (t: number): number => c.width * Math.max(0, 1 - Math.abs(t) ** 2.3),
    sheer = (t: number): number => 0.75 * Math.abs(t) ** 3;
  const wallIn = 0.86,
    side = (s: number): Vertex3[] => Array.from({ length: n + 1 }, (_, i, t = -1 + (2 * i) / n) => at(t * c.half * 0.93, -beam(t) * wallIn * s, 0));
  sink.room?.([...side(1), ...side(-1).reverse()], c.z, c.z + c.tall, { single: true });
  for (const s of [1, -1]) {
    const put = (p: Vertex3[], m: string): void => sink.face(s > 0 ? p : p.reverse(), m);
    for (let i = 0; i < n; i++) {
      const t0 = -1 + (2 * i) / n,
        t1 = -1 + (2 * (i + 1)) / n,
        u0 = t0 * c.half,
        u1 = t1 * c.half;
      const strip = (f: (t: number, q: number) => [number, number], over: number, m: (r: number) => string): void => {
        for (let r = 0; r < rows; r++) {
          const [a0, z0] = f(t0, r / rows),
            [a1, z1] = f(t1, r / rows),
            [b0, y0] = f(t0, (r + 1) / rows),
            [b1, y1] = f(t1, (r + 1) / rows);
          put([at(u0 * over, -a0 * s, z0), at(u1 * over, -a1 * s, z1), at(u1 * over, -b1 * s, y1), at(u0 * over, -b0 * s, y0)], m(r));
        }
      };
      strip(
        (t, q) => [beam(t) * Math.sin((q * Math.PI) / 2), sheer(t) - 1.05 * Math.cos((q * Math.PI) / 2) * (1 - t * t * 0.6)],
        1,
        r => look.strakes[r % look.strakes.length],
      );
      const h = c.tall;
      // `q` along the bay, `up` in the height of the wall, `out` before it.
      const wall = (q: number, up: number, out = 0): Vertex3 => at((u0 + (u1 - u0) * q) * 0.93, -((beam(t0) + (beam(t1) - beam(t0)) * q) * wallIn + out) * s, sheer(t0) + (sheer(t1) - sheer(t0)) * q + up);
      put([wall(0, 0), wall(1, 0), wall(1, h), wall(0, h)], look.wall);
      // Pointed lights in pairs, a plain bay between them; none where the walls meet.
      if (i % 3 && i > 0 && i < n - 1) {
        const [low, spring, tip] = [0.55, h - 0.75, h - 0.3];
        sink.opening?.('window', wall(0.18, low), wall(0.82, low), wall(0.5, tip).z);
        put([wall(0.18, low, 0.03), wall(0.82, low, 0.03), wall(0.82, spring, 0.03), wall(0.5, tip, 0.03), wall(0.18, spring, 0.03)], look.glass);
        if (d.fine > 2) rod(sink, [wall(0.14, low, 0.04), wall(0.14, spring, 0.04), wall(0.5, tip + 0.06, 0.04), wall(0.86, spring, 0.04), wall(0.86, low, 0.04)], 0.025, 0.025, 3, look.rib);
      }
      strip(
        (t, q) => [beam(t) * 1.28 * Math.cos((q * Math.PI) / 2) ** 0.9, sheer(t) * 1.5 + h - 0.25 + 1.75 * q ** 1.5],
        1.14,
        r => look.strakes[(r + 1) % look.strakes.length],
      );
      if (d.fine) {
        rod(sink, [at(u0 * 0.93, -beam(t0) * wallIn * s * 1.01, sheer(t0)), at(u0 * 0.93, -beam(t0) * wallIn * s * 1.01, sheer(t0) + h)], 0.04, 0.03, 4, look.rib);
        rod(sink, [at(u0, -beam(t0) * s * 1.01, sheer(t0)), at(u1, -beam(t1) * s * 1.01, sheer(t1))], 0.05, 0.05, 4, look.rib);
      }
    }
  }
  // The ridge runs past both ends and curls up.
  const ridge = Array.from({ length: n + 1 }, (_, i, t = -1.06 + (2.12 * i) / n) => at(t * c.half * 1.14, 0, sheer(t) * 1.5 + c.tall + 1.52 + 0.25 * Math.max(0, Math.abs(t) - 0.9) * 6));
  rod(sink, ridge, 0.07, 0.07, 5, look.copper);
  if (!d.fine) return;
  for (const s of [1, -1]) for (const v of [-0.5, 0.5]) rod(sink, bend(at(s * c.half * 0.55, v * c.width, c.tall + 0.9), at(s * c.half * 1.05, v * 0.4, c.tall + 1.8), at(s * (c.half + 1.3), 0, c.tall + 4.2), 5), 0.05, 0.04, 4, look.rib);
}

/** A roof on slender masts over a stone floor, open on every side. */
export function openPavilion(sink: ShapeSink, p: { at: [number, number]; radius: number; tip: number; view: number; rise: number }, look: ShellLook, d: ShellDetail): void {
  const leaf: Leaf = { x: p.at[0], y: p.at[1], radius: p.radius, tip: p.tip, view: p.view },
    n = d.fine ? 30 : 14,
    stone = 'city3d:wall:stone@a8a595';
  for (const [k, z] of [
    [1.2, 0.16],
    [1.07, 0.34],
  ]) {
    const top = ringAt(leaf, n, k, z);
    loft(sink, ringAt(leaf, n, k, -0.5), top, stone);
    sink.face(top, stone);
  }
  const masts = d.fine ? 8 : 5,
    foot = (i: number): Vertex3 => {
      const a = p.view + 0.39 + (i / masts) * 2 * Math.PI;
      return { x: leaf.x + Math.cos(a) * p.radius * 0.82, y: leaf.y + Math.sin(a) * p.radius * 0.82, z: 0.34 };
    };
  sink.room?.(
    Array.from({ length: masts }, (_, i) => foot(i)),
    0.34,
    3.3,
    { single: true },
  );
  for (let i = 0; sink.opening && i < masts; i++) {
    const [a, b] = [foot(i), foot(i + 1)],
      on = (t: number): Vertex3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z });
    sink.opening('open', on(0.08), on(0.92), 3);
  }
  for (let i = 0; i < masts; i++) {
    const a = p.view + 0.39 + (i / masts) * 2 * Math.PI,
      [x, y] = [Math.cos(a) * p.radius * 0.82, Math.sin(a) * p.radius * 0.82],
      at = (k: number, z: number): Vertex3 => ({ x: leaf.x + x * k, y: leaf.y + y * k, z });
    rod(sink, [at(1, 0.3), at(0.98, 2.2), at(1.08, 3.5)], 0.1, 0.06, d.fine > 1 ? 6 : 4, look.rib);
    if (d.fine) rod(sink, [at(1, 2), at(0.8, 3.1), at(0.5, 3.9)], 0.06, 0.04, 4, look.rib);
  }
  shellRoof(sink, leaf, 3.3, p.rise, 0.16, 0.8, look, d);
}
