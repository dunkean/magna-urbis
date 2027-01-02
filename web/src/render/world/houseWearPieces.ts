/** What neglect leaves on a house one stands next to, at Extra and Ultra: boards and rags over its windows, a shutter off its hinge, a prop against its wall, grass at its foot, a ridge that gives way.
 * The stains, the fallen render and the missing tiles are the shader's (houseWearShader.ts). */
import { buildHouseFront, type HouseFront } from '../houseFrontKit';
import { DERELICT, SHABBY } from '../houseWear';
import type { BuildingTriangle, BuildingVector } from '../urbanBuildingGeometry';

type Kit = Pick<HouseFront, 'face' | 'beam'>;
const PLANKS = ['7c7264', '6f665a', '8a7f6d', '655a4b'].map(tint => `city3d:wall:wood@${tint}`),
  RAG = ['a89b80', '8f8f86', '9a7f6b'].map(tint => `city3d:wall:plaster@${tint}`),
  GRASS = ['5c7040', '6e7c45', '879452', '8f8a55'].map(tint => `city3d:detail:leaf@${tint}`),
  OPENED = /^city3d:(wall:(opening|lit)|detail:(glazing|room))(@|$)/;
/** Along the wall, then height over the ground. */
interface Hole {
  lo: number;
  hi: number;
  low: number;
  high: number;
  plane: number;
}
interface Side {
  nx: number;
  ny: number;
  holes: Hole[];
  walls: Hole[];
}
const draws = (seed: number): (() => number) => {
  let state = (seed ^ 0x5bd1e995) >>> 0;
  return () => {
    state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    return ((state ^ (state >>> 13)) >>> 0) / 2 ** 32;
  };
};
const near = (a: Hole, b: Hole): boolean => Math.abs(a.plane - b.plane) < 0.3 && a.lo < b.hi + 0.28 && b.lo < a.hi + 0.28 && a.low < b.high + 0.28 && b.low < a.high + 0.28;
/** The panes of one window, its bars between them, make one hole. */
function joined(parts: Hole[]): Hole[] {
  const whole: Hole[] = [];
  for (let one of parts) {
    for (let i = 0; i < whole.length;)
      if (near(whole[i], one)) {
        const [other] = whole.splice(i, 1);
        one = { lo: Math.min(one.lo, other.lo), hi: Math.max(one.hi, other.hi), low: Math.min(one.low, other.low), high: Math.max(one.high, other.high), plane: Math.max(one.plane, other.plane) };
        i = 0;
      } else i++;
    whole.push(one);
  }
  return whole;
}
/** The upright faces of a house by the way they look. */
function sidesOf(triangles: readonly BuildingTriangle[], ground: number): Side[] {
  const sides = new Map<string, Side>();
  for (const { normal, points, material, materials, surface } of triangles) {
    const flat = Math.hypot(normal[0], normal[1]);
    if (Math.abs(normal[2]) > 0.05 * flat) continue;
    const open = !!material && OPENED.test(material);
    if (!open && (surface !== 'wall' || (material && material !== materials.coating))) continue;
    const nx = normal[0] / flat,
      ny = normal[1] / flat,
      key = `${Math.round(nx * 50)},${Math.round(ny * 50)}`;
    let side = sides.get(key);
    if (!side) sides.set(key, (side = { nx, ny, holes: [], walls: [] }));
    const s = points.map(([x, y]) => x * side.ny - y * side.nx),
      z = points.map(p => p[2] - ground);
    (open ? side.holes : side.walls).push({ lo: Math.min(...s), hi: Math.max(...s), low: Math.min(...z), high: Math.max(...z), plane: points[0][0] * side.nx + points[0][1] * side.ny });
  }
  return [...sides.values()];
}
/** A board nailed across, one end a little lower. */
function plank(g: Kit, lo: number, hi: number, z: number, wide: number, tilt: number, out: number, material: string): void {
  const [a, b] = [z - tilt, z + tilt],
    back = out - 0.03,
    at = (s: number, d: number, h: number): BuildingVector => [s, d, h];
  g.face([at(lo, out, a), at(lo, out, a + wide), at(hi, out, b + wide), at(hi, out, b)], material);
  g.face([at(lo, out, a + wide), at(lo, back, a + wide), at(hi, back, b + wide), at(hi, out, b + wide)], material);
  g.face([at(lo, back, a), at(lo, out, a), at(hi, out, b), at(hi, back, b)], material);
  g.face([at(lo, back, a), at(lo, back, a + wide), at(lo, out, a + wide), at(lo, out, a)], material);
  g.face([at(hi, out, b), at(hi, out, b + wide), at(hi, back, b + wide), at(hi, back, b)], material);
}
/** A leaf of three boards, turned by `lean` round its upper corner. */
function leaf(g: Kit, lo: number, hi: number, low: number, high: number, lean: number, out: number, material: string): void {
  const turned = (s: number, h: number, d: number): BuildingVector => [lo + (s - lo) * Math.cos(lean) + (high - h) * Math.sin(lean), d, high - (high - h) * Math.cos(lean) - (s - lo) * Math.sin(lean)],
    wide = (hi - lo) / 3;
  const slab = (a: number, b: number, c: number, d: number, at: number): void => {
    g.face([turned(a, c, at), turned(a, d, at), turned(b, d, at), turned(b, c, at)], material);
    g.face([turned(a, c, at - 0.025), turned(a, d, at - 0.025), turned(a, d, at), turned(a, c, at)], material);
    g.face([turned(b, c, at), turned(b, d, at), turned(b, d, at - 0.025), turned(b, c, at - 0.025)], material);
  };
  for (let i = 0; i < 3; i++) slab(lo + i * wide + 0.006, lo + (i + 1) * wide - 0.006, low, high, out);
  for (const at of [0.2, 0.75]) slab(lo + 0.03, hi - 0.03, low + at * (high - low), low + at * (high - low) + 0.09, out + 0.025);
}
/** A cloth nailed at its head, its foot uneven. */
function rag(g: Kit, { lo, hi, low, high }: Hole, out: number, material: string, draw: () => number): void {
  const foot = Array.from({ length: 5 }, () => low - 0.12 + 0.3 * draw()),
    at = (i: number, h: number, d: number): BuildingVector => [lo - 0.06 + ((hi - lo + 0.12) * i) / 4, out + d, h];
  for (let i = 0; i < 4; i++) g.face([at(i, foot[i], 0.05 + 0.03 * (i & 1)), at(i, high + 0.05, 0), at(i + 1, high + 0.05, 0), at(i + 1, foot[i + 1], 0.05 + 0.03 * ((i + 1) & 1))], material);
}

/** Adds the pieces to the faces of a house, and lets its ridge down. `grass`: the small growth of the highest detail. */
export function wornPieces(triangles: BuildingTriangle[], wear: number, seed: number, ground: number, grass: boolean): void {
  if (wear < 0.5 || !triangles.length) return;
  if (wear > SHABBY) sink(triangles, 0.1 + (0.22 * (wear - SHABBY)) / (1 - SHABBY));
  const draw = draws(seed),
    derelict = wear >= DERELICT,
    slots = triangles[0].materials,
    sides = sidesOf(triangles, ground);
  const put = ({ nx, ny }: Side, plane: number, parts: (g: Kit) => void): void => {
    const size = { width: 1, depth: 1, height: 1, floor: 0, seed, wall: slots.coating, cover: slots.cladding };
    const { vertices, faces } = buildHouseFront({ x: nx * plane, y: ny * plane, z: ground, nx, ny }, size, parts);
    for (const face of faces) {
      const points = face.vertices.map(i => [vertices[i].x, vertices[i].y, vertices[i].z] as BuildingVector);
      for (let i = 2; i < points.length; i++) triangles.push({ points: [points[0], points[i - 1], points[i]], normal: [...face.normal], material: face.material, materials: slots, surface: 'wall' });
    }
  };
  let hanging = false,
    propped = false,
    blades = 0;
  for (const side of sides) {
    const holes = joined(side.holes),
      doors = holes.filter(hole => hole.low < 0.45);
    if (wear > SHABBY)
      for (const hole of holes.slice(0, 24)) {
        const wide = hole.hi - hole.lo,
          tall = hole.high - hole.low,
          chance = draw(),
          wood = PLANKS[Math.floor(draw() * PLANKS.length)];
        if (hole.low < 0.45 || wide < 0.35 || wide > 2.2 || tall < 0.45 || tall > 2.6) continue;
        // The wall round the window, before the plane of its panes.
        const walls = side.walls.filter(w => w.lo < hole.hi + 0.5 && w.hi > hole.lo - 0.5 && w.low < hole.high && w.high > hole.low && w.plane > hole.plane - 0.06 && w.plane < hole.plane + 0.6);
        if (!walls.length) continue;
        const out = Math.min(...walls.map(w => w.plane));
        if (chance < (derelict ? 0.26 : 0.08)) {
          put(side, Math.max(out, hole.plane), g => {
            const count = Math.max(2, Math.round(tall / 0.45));
            for (let i = 0; i < count; i++) {
              if (draw() < 0.2) continue;
              plank(g, hole.lo - 0.1 - 0.12 * draw(), hole.hi + 0.1 + 0.12 * draw(), hole.low + ((i + 0.15) * tall) / count, 0.16 + 0.12 * draw(), 0.16 * (draw() - 0.5) * wide, 0.13, PLANKS[Math.floor(draw() * PLANKS.length)]);
            }
          });
        } else if (chance < (derelict ? 0.62 : 0.13)) {
          put(side, Math.max(out, hole.plane), g => {
            const middle = (hole.lo + hole.hi) / 2,
              loose = !hanging && draw() < 0.5;
            hanging ||= loose;
            leaf(g, hole.lo - 0.03, middle - 0.01, hole.low, hole.high, loose ? 0.17 : 0, 0.13, wood);
            if (!loose) leaf(g, middle + 0.01, hole.hi + 0.03, hole.low, hole.high, 0, 0.13, wood);
          });
        } else if (chance < (derelict ? 0.7 : 0.2)) put(side, Math.max(out, hole.plane), g => rag(g, hole, 0.11, RAG[Math.floor(draw() * RAG.length)], draw));
      }
    const feet = side.walls.filter(w => w.low < 0.4 && w.high > 1 && w.hi - w.lo > 0.8),
      free = (s: number, room: number, among: readonly Hole[]): boolean => !among.some(hole => s > hole.lo - room && s < hole.hi + room);
    // A prop stands where nobody goes in: on a blank stretch of a wall without a door.
    const blank = feet.find(w => w.hi - w.lo > 3.2 && w.high > 2.6);
    if (!propped && blank && !doors.length && draw() < (wear > SHABBY ? (derelict ? 0.5 : 0.2) : 0)) {
      const s = blank.lo + (blank.hi - blank.lo) * (0.3 + 0.4 * draw());
      if (free(s, 0.35, holes)) {
        propped = true;
        put(side, blank.plane, g => {
          g.beam([s, 1.35, -0.25], [s + 0.05, 0.07, 2.5], 0.17, PLANKS[1]);
          plank(g, s - 0.3, s + 0.38, 2.28, 0.34, 0, 0.06, PLANKS[3]);
        });
      }
    }
    if (!grass) continue;
    for (const foot of feet)
      put(side, foot.plane, g => {
        for (let s = foot.lo + 0.2 * draw(); s < foot.hi && blades < 130; s += 0.14 + 0.5 * draw()) {
          const full = (wear - 0.45) * 1.5 * (0.35 + 1.3 * draw());
          if (draw() > full || !free(s, 0.25, doors)) continue;
          const tint = GRASS[Math.floor(draw() * GRASS.length)];
          for (let i = 0; i < 4; i++, blades++) {
            const x = s + 0.16 * (draw() - 0.5),
              d = 0.03 + 0.1 * draw(),
              tall = (0.1 + 0.3 * draw()) * (0.6 + 0.6 * full),
              bend = 0.16 * (draw() - 0.5);
            g.face(
              [
                [x - 0.014, d, -0.04],
                [x + bend, d + 0.04, tall],
                [x + 0.014, d + 0.012, -0.04],
              ],
              tint,
            );
          }
        }
      });
  }
}

/** Lets the ridge down by `depth` between its ends, with all that stands on it. Only a roof whose slopes are cut for it (houseTypeRoof.ts) can bend. */
function sink(triangles: BuildingTriangle[], depth: number): void {
  const slopes = triangles.filter(t => t.surface === 'roof' && t.normal[2] > 0.1 && t.normal[2] < 0.97 && (t.material ?? t.materials.cladding) === t.materials.cladding);
  let peak = -Infinity,
    eave = Infinity;
  for (const { points } of slopes)
    for (const p of points) {
      if (p[2] > peak) peak = p[2];
      if (p[2] < eave) eave = p[2];
    }
  if (peak - eave < 1) return;
  const ridge = new Map<string, BuildingVector>();
  for (const { points } of slopes) for (const p of points) if (p[2] > peak - 0.25) ridge.set(`${Math.round(p[0] * 20)},${Math.round(p[1] * 20)}`, p);
  if (ridge.size < 4) return;
  const tops = [...ridge.values()];
  let a = tops[0],
    b = tops[0],
    long = 0;
  for (const p of tops)
    for (const q of tops) {
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d > long) [a, b, long] = [p, q, d];
    }
  if (long < 4) return;
  const ux = (b[0] - a[0]) / long,
    uy = (b[1] - a[1]) / long,
    // All the high points must be on one line: a hipped or crossed roof is left alone.
    line = tops.every(p => Math.abs((p[0] - a[0]) * uy - (p[1] - a[1]) * ux) < 0.3);
  if (!line) return;
  const most = Math.min(depth, long * 0.028),
    down = (p: BuildingVector): BuildingVector => {
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * ux + (p[1] - a[1]) * uy) / long)),
        up = Math.max(0, Math.min(1, (p[2] - eave) / (peak - eave)));
      return up > 0 && t > 0 && t < 1 ? [p[0], p[1], p[2] - most * 4 * t * (1 - t) * up] : p;
    };
  triangles.forEach((triangle, i) => {
    if (triangle.points.some(p => p[2] > eave + 0.05)) triangles[i] = { ...triangle, points: triangle.points.map(down) as BuildingTriangle['points'] };
  });
}
