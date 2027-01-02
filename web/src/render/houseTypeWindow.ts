/** The windows of a documented house close up: a casement set in its reveal, with sill, lintel and leads, now and then a leaf or a
 * shutter left open; and the dormers of its roof, drawn at every detail. */
import type { Vertex3 } from '../../../rust/bridge/housesContract';
import type { RoofMesh } from './city3d/types';
import { LIT_WINDOW, OPENING } from './city3d/materials';
import type { BuildingVector, OverviewVolume } from './urbanBuildingGeometry';
import { arched, spring } from './houseTypeWall';
import { hasShutters } from './houseTrim';
import { grid, screen, woodOf } from './houseTypeScreen';
import { sashes } from './houseUltra';
import type { HouseLayout, Opening } from './houseTypes';

interface Kit {
  box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, material: string): void;
  face(points: BuildingVector[], material: string): void;
  wall: string;
  seed: number;
}
const oak = 'city3d:wall:wood@4f3b2b',
  stone = 'city3d:wall:ashlar@c3b596',
  lead = 'city3d:detail:iron@3b3a39',
  dark = 'city3d:detail:room@1d1a17',
  pane = 'city3d:detail:glazing@5b6866';
/** Frames, from bare oak to the paints of the better houses. */
const FRAMES = ['5a4632', '4b3a2a', '6a5138', '7d7460', '8f8871', '5f6a5c'].map(c => 'city3d:detail:sash@' + c);
/** Last floor whose windows have their frames and mouldings. */
export const HIGH_FLOOR = 7;
/** How far the plane of an opening stands out over the street. */
export const planeOf = (o: Opening, h: HouseLayout): number => (o.out ?? 0) - (h.insets[o.floor] ?? 0) - (o.behind ?? 0);

/** A leaf stands open in one window out of nine, of those a hand can reach from a room. */
export const ajar = (o: Opening, seed: number, i: number): boolean => o.kind === 'window' && !o.closed && !o.low && o.width > 0.55 && ((seed >>> 3) + i * 5) % 9 === 0;

/** The frame of a window at the back of its reveal, `depth` behind the face of the wall. */
export function casement(g: Kit, h: HouseLayout, o: Opening, i: number, depth: number, shutters: string, full = false): void {
  if (h.style.filling) return screen(g, h, o, i, depth, full);
  const face = planeOf(o, h),
    glass = face - depth,
    l = o.x - o.width / 2,
    r = o.x + o.width / 2,
    round = arched(o, h),
    top = round ? spring(o) : o.top,
    timber = g.wall.includes(':timber') || o.behind !== undefined,
    frame = h.style.arch ? FRAMES[3 + ((g.seed >>> 6) % 3)] : FRAMES[(g.seed >>> 6) % ((h.record.means ?? 0.5) > 0.6 ? 6 : 3)],
    bar = (x0: number, x1: number, z0: number, z1: number, out = 0.045) => g.box(x0, x1, glass, glass + out * (full ? 1.9 : 1), z0, z1, frame);
  // Sill and lintel, in the thickness of the wall and a little proud of it.
  if (timber) {
    g.box(l - 0.07, r + 0.07, face - 0.02, face + 0.075, o.bottom - 0.09, o.bottom, oak);
    if (!round) g.box(l - 0.07, r + 0.07, face - 0.02, face + 0.06, o.top, o.top + 0.1, oak);
  } else {
    g.box(l - 0.1, r + 0.1, glass, face + 0.09, o.bottom - 0.1, o.bottom, stone);
    if (!round) g.box(l - 0.12, r + 0.12, face - 0.01, face + 0.025, o.top, o.top + 0.17, h.style.diele ? g.wall : stone);
  }
  if (o.closed) {
    // Two board leaves in the reveal, each on two ledges.
    for (const side of [-1, 1]) {
      const [x0, x1] = side < 0 ? [l, o.x - 0.008] : [o.x + 0.008, r],
        y = face - Math.min(0.04, depth - 0.02);
      g.box(x0, x1, y - 0.03, y, o.bottom, top, shutters);
      for (const t of [0.2, 0.8]) g.box(x0 + 0.03, x1 - 0.03, y, y + 0.022, o.bottom + t * (o.top - o.bottom) - 0.035, o.bottom + t * (o.top - o.bottom) + 0.035, oak);
    }
    return;
  }
  bar(l, l + 0.05, o.bottom, top);
  bar(r - 0.05, r, o.bottom, top);
  bar(l + 0.05, r - 0.05, o.bottom, o.bottom + 0.055);
  bar(l + 0.05, r - 0.05, top - 0.05, top);
  const mullions = o.lights ?? h.style.lights,
    lights = o.low ? Math.max(2, Math.round(o.width / 0.5)) : mullions && !o.plain && o.width > 0.75 ? mullions : o.width > 0.5 ? Math.max(2, Math.round(o.width / 0.55)) : 1;
  // The posts between the lights carry the lintel: stone in a masonry wall, oak between posts.
  for (let k = 1; k < lights; k++) {
    const x = l + (k * o.width) / lights;
    if (!timber && mullions && !o.plain && lights === mullions) g.box(x - 0.045, x + 0.045, glass, glass + 0.09, o.bottom, top, stone);
    else bar(x - 0.03, x + 0.03, o.bottom, top, 0.06);
  }
  if (o.top - o.bottom > 1.25) bar(l + 0.05, r - 0.05, o.bottom + 0.62 * (top - o.bottom), o.bottom + 0.62 * (top - o.bottom) + 0.05, 0.055);
  if (full) sashes(g, l, r, o.bottom, top, glass, lights, o.floor, frame);
  if (hasShutters(g, h, o)) {
    // Shutters hooked back on the wall.
    const wide = Math.min(o.width / 2, 0.5);
    for (const side of [-1, 1]) {
      const x = side < 0 ? l - 0.03 - wide : r + 0.03;
      g.box(x, x + wide, face + 0.01, face + 0.045, o.bottom + 0.02, o.top - 0.02, shutters);
    }
  }
  // Leaded leaves swing out of the old houses only.
  if (!ajar(o, g.seed, i) || round || h.style.joinery) return;
  // One leaf swung out over the sill, and the dark of the room behind.
  const wide = o.width / lights,
    side = (g.seed + i) % 2 ? 1 : -1,
    hinge = side < 0 ? l + 0.02 : r - 0.02,
    swing = 0.5 + ((g.seed >>> 9) % 10) / 14,
    at = (t: number, z: number): BuildingVector => [hinge - side * Math.cos(swing + 0.9) * wide * t, face + Math.sin(swing + 0.9) * wide * t, z],
    low = o.bottom + 0.04,
    high = top - 0.04,
    panel = (t0: number, t1: number, z0: number, z1: number, material: string) => {
      const points = [at(t0, z0), at(t1, z0), at(t1, z1), at(t0, z1)];
      g.face(points, material);
      g.face([...points].reverse(), material);
    };
  g.face(
    [
      [side < 0 ? l + wide : r, glass + 0.006, low],
      [side < 0 ? l : r - wide, glass + 0.006, low],
      [side < 0 ? l : r - wide, glass + 0.006, high],
      [side < 0 ? l + wide : r, glass + 0.006, high],
    ],
    dark,
  );
  // Small panes in lead: seen against the wall, bare glass would pass for a blank sign.
  const rows = Math.max(2, Math.round((high - low) / 0.34)),
    row = (high - low - 0.1) / rows;
  for (let k = 0; k < rows; k++) {
    const z = low + 0.05 + k * row;
    if (k) panel(0.1, 0.9, z, z + 0.02, lead);
    for (const t of [0.1, 0.515]) panel(t, t + 0.385, z + (k ? 0.02 : 0), z + row, pane);
  }
  panel(0.485, 0.515, low + 0.05, high - 0.05, lead);
  panel(0, 0.1, low, high, frame);
  panel(0.9, 1, low, high, frame);
  panel(0.1, 0.9, low, low + 0.05, frame);
  panel(0.1, 0.9, high - 0.05, high, frame);
}

/** Small panes in lead on the glass. */
export function leads(g: Kit, h: HouseLayout, o: Opening, depth: number): void {
  const y = planeOf(o, h) - depth + 0.012,
    l = o.x - o.width / 2 + 0.05,
    r = o.x + o.width / 2 - 0.05,
    top = (arched(o, h) ? spring(o) : o.top) - 0.05,
    low = o.bottom + 0.055;
  const came = (x0: number, x1: number, z0: number, z1: number) =>
    g.face(
      [
        [x1, y, z0],
        [x0, y, z0],
        [x0, y, z1],
        [x1, y, z1],
      ],
      lead,
    );
  for (let n = Math.round((r - l) / 0.14), i = 1; i < n; i++) came(l + (i * (r - l)) / n - 0.006, l + (i * (r - l)) / n + 0.006, low, top);
  for (let n = Math.round((top - low) / 0.19), i = 1; i < n; i++) came(l, r, low + (i * (top - low)) / n - 0.006, low + (i * (top - low)) / n + 0.006);
}

/** The body of a dormer: its front, two cheeks and a small gabled roof running back into the slope. `point`: along the street, out
 * over it, up. */
export function dormer(o: Opening, h: HouseLayout, wall: string, cover: string, put: (points: Vertex3[], outward: [number, number, number], material: string) => void, point: (s: number, d: number, z: number) => Vertex3): void {
  if (!h.attic) return;
  const slope = h.attic.steep ?? (2 * h.attic.rise) / h.attic.span,
    behind = o.behind ?? 0,
    eave = h.levels[h.record.floors],
    half = Math.max(o.bay ?? 0, o.width + 0.3) / 2,
    foot = eave + behind * slope - 0.02,
    top = o.top + 0.14,
    peak = top + half * 0.95,
    back = (z: number) => -(z - eave) / slope,
    at = (s: number, d: number, z: number) => point(o.x + s, d, z);
  put([at(-half, -behind, foot), at(half, -behind, foot), at(half, -behind, top), at(0, -behind, peak - 0.03), at(-half, -behind, top)], [0, 1, 0], wall);
  for (const side of [-1, 1]) {
    put([at(side * half, -behind, foot), at(side * half, back(top), top), at(side * half, -behind, top)], [side, 0, 0], wall);
    const over = half + 0.1,
      low = top - 0.1 * 0.95;
    put([at(side * over, -behind + 0.14, low), at(side * over, back(low), low), at(0, back(peak), peak), at(0, -behind + 0.14, peak)], [side, 0, 1], cover);
  }
}

/** The head of a stack by its country: corbelled courses and pots, a tiled hat on four piers, or a plain band. `z`: top of its shaft. */
export function stackHead(g: Kit & { post(x: number, y: number, z0: number, z1: number, radius: number, material: string, sides?: number): void; cover: string }, h: HouseLayout, [x, y]: readonly [number, number], z: number, shaft: string, k: number): void {
  const [a, b] = [0.38, 0.5],
    ring = (out: number, z0: number, z1: number) => g.box(x - a - out, x + a + out, y - b - out, y + b + out, z0, z1, shaft);
  if (h.style.arch) {
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ])
      g.box(x + sx * (a - 0.09) - 0.09, x + sx * (a - 0.09) + 0.09, y + sy * (b - 0.09) - 0.09, y + sy * (b - 0.09) + 0.09, z, z + 0.28, shaft);
    const [p, q] = [a + 0.12, b + 0.12],
      low = z + 0.28,
      high = z + 0.55;
    g.face(
      [
        [x - p, y - q, low],
        [x - p, y + q, low],
        [x + p, y + q, low],
        [x + p, y - q, low],
      ],
      shaft,
    );
    for (const s of [-1, 1]) {
      const pan: BuildingVector[] = [
        [x + s * p, y - q, low],
        [x + s * p, y + q, low],
        [x, y + q, high],
        [x, y - q, high],
      ];
      g.face(s > 0 ? pan : pan.reverse(), g.cover);
      const end: BuildingVector[] = [
        [x + p, y + s * q, low],
        [x - p, y + s * q, low],
        [x, y + s * q, high],
      ];
      g.face(s > 0 ? end : end.reverse(), shaft);
    }
    return;
  }
  ring(0.05, z - 0.3, z - 0.21);
  ring(h.style.diele ? 0.05 : 0.1, z - 0.21, z - 0.06);
  if ((g.seed >>> (3 + k)) % 3) {
    const pots = 1 + ((g.seed >>> (6 + k)) % 2);
    for (let i = 0; i < pots; i++) g.post(x, y + (pots > 1 ? (i - 0.5) * 0.48 : 0), z, z + 0.34, 0.12, clay, 7);
  }
}
const clay = 'city3d:detail:pot@a3583c';

/** The windows and doors of the other walls, in the manner of the street's: the same frames, sill and lintel, their reveal painted as
 * the shadow it throws on the glass, and plank doors. Faces keep their places, the new ones follow. */
export function sideWindows(v: OverviewVolume, h: HouseLayout, seed: number): OverviewVolume {
  const source = v.roof_mesh;
  if (!source) return v;
  const timber = v.materials.coating.includes(':timber'),
    frame = h.style.arch ? FRAMES[3 + ((seed >>> 6) % 3)] : FRAMES[(seed >>> 6) % ((h.record.means ?? 0.5) > 0.6 ? 6 : 3)],
    vertices = [...source.vertices],
    added: RoofMesh['faces'] = [];
  const faces = source.faces.map(face => {
    if ((face.material !== OPENING && face.material !== LIT_WINDOW) || face.vertices.length !== 4 || (face as { framed?: true }).framed) return face;
    const [a, b, c, d] = face.vertices.map(i => source.vertices[i]),
      wide = Math.hypot(b.x - a.x, b.y - a.y),
      tall = d.z - a.z;
    const door = !!(face as { entrance?: true }).entrance || (a.z - v.z_m < 0.18 && tall > 1.6 && wide > 0.6 && wide < 1.7);
    if ((!door && a.z - v.z_m < 0.18) || wide < 0.3 || tall < 0.35 || Math.abs(a.z - b.z) > 0.02 || Math.abs(c.z - d.z) > 0.02) return face;
    const [nx, ny] = face.normal,
      at = (u: number, z: number, out: number): Vertex3 => ({ x: a.x + ((b.x - a.x) * u) / wide + nx * out, y: a.y + ((b.y - a.y) * u) / wide + ny * out, z: a.z + z }),
      put = (points: Vertex3[], normal: BuildingVector, material: string) => {
        const start = vertices.length;
        vertices.push(...points);
        added.push({ vertices: points.map((_, i) => start + i), normal, material, kind: 'gable' } as RoofMesh['faces'][number]);
      },
      strip = (u0: number, u1: number, z0: number, z1: number, out: number, material: string) => put([at(u0, z0, out), at(u1, z0, out), at(u1, z1, out), at(u0, z1, out)], face.normal, material),
      ledge = (u0: number, u1: number, z0: number, z1: number, out: number, up: number, material: string) => {
        strip(u0, u1, z0, z1, out, material);
        const z = up > 0 ? z1 : z0,
          rim = [at(u0, z, out), at(u1, z, out), at(u1, z, 0), at(u0, z, 0)];
        put(up > 0 ? rim : rim.reverse(), [0, 0, up], material);
      };
    if (door) {
      // The yard door: planks on two ledges, strap hinges and a ring, whatever the means of the house.
      const jamb = timber || h.style.filling ? oak : stone;
      for (const u of [0, wide - 0.07]) strip(u, u + 0.07, 0, tall, 0.012, oak);
      strip(0.07, wide - 0.07, tall - 0.07, tall, 0.012, oak);
      for (let n = Math.max(3, Math.round((wide - 0.14) / 0.18)), i = 1; i < n; i++) strip(0.07 + (i * (wide - 0.14)) / n - 0.006, 0.07 + (i * (wide - 0.14)) / n + 0.006, 0.02, tall - 0.07, 0.006, dark);
      for (const z of [0.2 * tall, 0.72 * tall]) strip(0.07, wide * 0.68, z - 0.03, z + 0.03, 0.01, lead);
      strip(wide - 0.2, wide - 0.13, 0.96, 1.06, 0.014, lead);
      ledge(-0.1, wide + 0.1, tall, tall + 0.16, 0.05, -1, jamb);
      ledge(-0.12, wide + 0.12, -0.12, 0.02, 0.24, 1, stone);
      return { ...face, entrance: true as const, framed: true as const };
    }
    strip(0, wide, tall - 0.13, tall, 0.004, dark);
    strip(0, 0.07, 0, tall - 0.13, 0.004, dark);
    if (h.style.filling) {
      const wood = woodOf(seed);
      if (h.style.filling === 'leaves') strip(0, wide / 2, 0, tall, 0.008, wood);
      for (const [u0, u1, z0, z1] of grid(h.style.filling, wide, tall)) strip(u0, u1, z0, z1, 0.008, h.style.surround === 'plain' ? (h.style.filling === 'bars' ? lead : v.materials.coating) : wood);
      if (h.style.surround !== 'plain') ledge(-0.12, wide + 0.12, tall, tall + 0.11, 0.035, -1, wood);
      return { ...face, framed: true as const };
    }
    for (const [u0, u1] of [[0.02, 0.07], [wide - 0.06, wide - 0.01], ...(wide > 0.6 ? [[wide / 2 - 0.025, wide / 2 + 0.025]] : [])]) strip(u0, u1, 0, tall - 0.06, 0.008, frame);
    strip(0.02, wide - 0.01, 0, 0.055, 0.009, frame);
    strip(0.02, wide - 0.01, tall * 0.6, tall * 0.6 + 0.04, 0.009, frame);
    ledge(-0.07, wide + 0.07, -0.09, 0, timber ? 0.07 : 0.09, 1, timber ? oak : stone);
    ledge(-0.09, wide + 0.09, tall, tall + (timber ? 0.1 : 0.15), timber ? 0.06 : 0.03, -1, timber ? oak : h.style.diele ? v.materials.coating : stone);
    return { ...face, framed: true as const };
  });
  return added.length ? { ...v, roof_mesh: { ...source, vertices, faces: [...faces, ...added] } } : v;
}
