/**
 * Towns of earth, and of walls that lean in. Every mass is a battered box with soft corners under a flat roof; the people
 * say how it is opened and what crowns it: pillars and cones at Djenné, horns and reliefs at Kano, toothed towers in the
 * ksour, beams and ladders in the pueblos, white upper floors at Shibam, black window frames at Lhasa, a loggia at Leh.
 */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { draw, pick } from './modernCells';
import { course, lattice, pierce, Side, type Hole } from './earthWall';
import { block, loft, type ShapeSink } from './shapeSink';
import { rod } from './shell';
import { turned } from './steepGear';

export type EarthPeople = 'djenne' | 'kano' | 'ksar' | 'pueblo' | 'shibam' | 'lhasa' | 'leh';
export interface EarthPlan {
  people: EarthPeople;
  blocks: { role: 'house' | 'room' | 'hall' | 'tower' | 'crown' | 'wall'; at: [number, number, number, number]; z: number; floors: number; storey: number; door: boolean }[];
  /** Foot (x, y, z) and height of each ladder. */
  ladders: [number, number, number, number, number][];
  rank: number;
  seed: number;
}
export interface EarthLook {
  walls: string[];
  /** Coat of the upper floors, of the reliefs or of the frames. */
  coat: string;
  band: string;
  roof: string;
  wood: string;
  beam: string;
  doors: string[];
  glass: string;
  lit: string;
  dark: string;
  cloth: string[];
  straw: string;
}
export const EARTH_DETAIL = { minimal: 0, flat: 1, v2: 2, crafted: 3, ultra: 4 } as const;
type Block = EarthPlan['blocks'][number];

/** How a people builds its walls: lean for each metre of height, soft corner, parapet over the roof. */
const WAYS: Record<EarthPeople, { lean: number; soft: number; parapet: number }> = {
  djenne: { lean: 0.03, soft: 0.28, parapet: 0.75 },
  kano: { lean: 0.035, soft: 0.25, parapet: 0.7 },
  ksar: { lean: 0.045, soft: 0.06, parapet: 0.8 },
  pueblo: { lean: 0.02, soft: 0.3, parapet: 0.4 },
  shibam: { lean: 0.022, soft: 0.08, parapet: 0.9 },
  lhasa: { lean: 0.075, soft: 0.05, parapet: 0.75 },
  leh: { lean: 0.06, soft: 0.06, parapet: 0.45 },
};

function dressing(side: Side, o: Hole, people: EarthPeople, skin: string, plan: EarthPlan, look: EarthLook, fine: number): void {
  const k = draw(plan.seed, Math.round(o.u * 7), Math.round(o.low * 3)),
    door = pick(look.doors, draw(plan.seed, 9));
  side.sink.opening?.(o.kind === 'door' ? 'door' : 'window', side.at(o.u - o.half, o.low), side.at(o.u + o.half, o.low), o.high);
  if (o.kind === 'slit') return side.quad(o.u - o.half, o.u + o.half, o.low, o.high, 0.012, look.dark);
  if (o.kind === 'door') {
    pierce(side, o, 0.32, skin, people === 'pueblo' ? look.dark : door);
    if (fine < 2 || people === 'pueblo') {
      if (fine > 1) side.box(o.u - o.half - 0.2, o.u + o.half + 0.2, o.high, o.high + 0.14, -0.05, 0.06, look.beam);
      return;
    }
    const tibet = people === 'lhasa' || people === 'leh';
    if (tibet) frame(side, o, look, fine, 0.2);
    else side.box(o.u - o.half - 0.14, o.u + o.half + 0.14, o.high, o.high + 0.16, -0.05, 0.05, look.beam);
    if (fine > 2) {
      side.quad(o.u - 0.015, o.u + 0.015, o.low, o.high, -0.31, look.dark);
      // Ledges, and the iron bosses of a good door.
      for (const t of [0.16, 0.5, 0.84]) side.box(o.u - o.half, o.u + o.half, o.low + (o.high - o.low) * t - 0.04, o.low + (o.high - o.low) * t + 0.04, -0.32, -0.28, look.beam);
      if (fine > 3)
        for (let i = 0; i < 6; i++) for (const t of [0.16, 0.5, 0.84]) side.quad(o.u - o.half + 0.07 + ((2 * o.half - 0.18) * i) / 5, o.u - o.half + 0.11 + ((2 * o.half - 0.18) * i) / 5, o.low + (o.high - o.low) * t - 0.02, o.low + (o.high - o.low) * t + 0.02, -0.275, look.dark);
    }
    if (people === 'kano') relief(side, o, look, fine);
    return;
  }
  if (o.kind === 'loggia') {
    // An open room behind posts, its rail of boards.
    pierce(side, o, 1.3, skin, look.dark);
    if (fine < 2) return;
    const n = Math.max(2, Math.round((2 * o.half) / 0.95)),
      rail = o.low + 0.85;
    side.box(o.u - o.half, o.u + o.half, o.low, rail, -0.12, 0.02, look.wood);
    for (let i = 0; i <= n; i++) {
      const u = o.u - o.half + (2 * o.half * i) / n;
      side.box(Math.max(u - 0.07, o.u - o.half), Math.min(u + 0.07, o.u + o.half), rail, o.high, -0.12, 0, look.beam);
      if (fine > 2 && i < n)
        side.piece(
          [
            [u + 0.07, o.high - 0.3],
            [u + (2 * o.half) / n - 0.07, o.high - 0.3],
            [u + (2 * o.half) / n - 0.07, o.high],
            [u + 0.07, o.high],
          ],
          -0.05,
          look.wood,
        );
    }
    side.box(o.u - o.half - 0.2, o.u + o.half + 0.2, o.high, o.high + 0.18, -0.05, 0.3, look.beam);
    return;
  }
  const pane = k > 0.85 ? look.lit : look.glass;
  if (people === 'lhasa' || people === 'leh') {
    pierce(side, o, 0.2, look.band, pane);
    if (fine < 2) return;
    frame(side, o, look, fine, 0.2);
    lattice(side, o, -0.16, 2, fine > 2 ? 3 : 1, 0.05, look.wood);
  } else if (people === 'shibam') {
    pierce(side, o, 0.16, look.wood, k > 0.85 ? look.lit : look.dark);
    if (fine > 1) lattice(side, o, -0.1, fine > 3 ? 6 : 3, fine > 3 ? 9 : 4, 0.035, look.wood);
    if (fine > 2) side.box(o.u - o.half - 0.07, o.u + o.half + 0.07, o.low - 0.08, o.low, -0.02, 0.06, look.wood);
  } else if (people === 'pueblo') {
    pierce(side, o, 0.25, skin, look.dark);
    if (fine > 2) side.box(o.u - o.half - 0.15, o.u + o.half + 0.15, o.high, o.high + 0.1, -0.05, 0.03, look.beam);
  } else {
    // Small shutters of boards, pierced so that one sees without being seen.
    pierce(side, o, 0.2, skin, look.wood);
    if (fine > 2) {
      lattice(side, { ...o, low: o.low + (o.high - o.low) * 0.45 }, -0.18, 3, 3, 0.05, look.beam);
      side.quad(o.u - 0.012, o.u + 0.012, o.low, o.high, -0.17, look.dark);
      side.box(o.u - o.half - 0.1, o.u + o.half + 0.1, o.high, o.high + 0.09, -0.02, 0.04, look.beam);
    }
  }
}

/** The Tibetan opening: a black frame wider at its foot, and above it beam ends in three rows under a small canopy. */
function frame(side: Side, o: Hole, look: EarthLook, fine: number, wide: number): void {
  const [a, b] = [o.u - o.half, o.u + o.half],
    low = o.low - (o.kind === 'door' ? 0 : 0.12);
  for (const s of [-1, 1]) {
    const e = s < 0 ? a : b,
      p: [number, number][] = [
        [e, low],
        [e + s * wide * 1.5, low],
        [e + s * wide * 0.8, o.high + 0.12],
        [e, o.high + 0.12],
      ];
    side.piece(s > 0 ? p : p.reverse(), 0.015, look.band);
  }
  if (o.kind !== 'door') side.quad(a, b, low, o.low, 0.015, look.band);
  side.box(a - wide * 0.75, b + wide * 0.75, o.high + 0.02, o.high + 0.12, -0.02, 0.1, look.wood);
  if (fine > 2) {
    const n = Math.max(3, Math.round((b - a) / (fine > 3 ? 0.17 : 0.3)));
    for (let i = 0; i < n; i++) {
      const u = a - wide * 0.6 + ((b - a + wide * 1.2 - 0.09) * i) / (n - 1);
      side.box(u, u + 0.09, o.high + 0.12, o.high + 0.21, -0.02, 0.17, i % 2 ? look.wood : look.beam);
    }
  }
  side.box(a - wide * 0.95, b + wide * 0.95, o.high + 0.21, o.high + 0.28, -0.02, 0.27, look.band);
}

/** The reliefs of Kano: bands of plaster laced round the door. */
function relief(side: Side, o: Hole, look: EarthLook, fine: number): void {
  const r = Math.min(0.52, (side.length / 2 - o.half) * 0.42),
    strip = (u0: number, z0: number, u1: number, z1: number, w = 0.07): void => {
      const l = Math.hypot(u1 - u0, z1 - z0),
        [p, q] = [((z1 - z0) / l) * w * 0.5, ((u1 - u0) / l) * w * 0.5];
      side.piece(
        [
          [u0 + p, z0 - q],
          [u1 + p, z1 - q],
          [u1 - p, z1 + q],
          [u0 - p, z0 + q],
        ],
        0.03,
        look.coat,
      );
    };
  if (r < 0.25) return;
  for (const s of [-1, 1])
    for (let k = 0; k < (fine > 2 ? 3 : 2); k++) {
      const [u, z] = [o.u + s * (o.half + 0.18 + r), o.low + 0.65 + k * 2 * r];
      strip(u - r, z, u, z + r);
      strip(u, z + r, u + r, z);
      strip(u + r, z, u, z - r);
      strip(u, z - r, u - r, z);
      if (fine > 2) {
        strip(u - r * 0.5, z - r * 0.5, u + r * 0.5, z + r * 0.5, 0.05);
        strip(u - r * 0.5, z + r * 0.5, u + r * 0.5, z - r * 0.5, 0.05);
      }
    }
  // A knot over the lintel.
  const z = o.high + 0.62;
  for (const k of [0.42, 0.24]) {
    strip(o.u - k, z, o.u, z + k);
    strip(o.u, z + k, o.u + k, z);
    strip(o.u + k, z, o.u, z - k);
    strip(o.u, z - k, o.u - k, z);
  }
}

/** Where a front is opened, storey by storey. */
function openings(people: EarthPeople, b: Block, length: number, floor: number, front: boolean, plan: EarthPlan): Hole[] {
  const top = floor === b.floors - 1,
    h = b.storey,
    out: Hole[] = [],
    k = draw(plan.seed, floor + Math.round(b.at[0] * 3), 5),
    spread = (n: number, half: number, low: number, high: number, kind: Hole['kind'] = 'window'): void => {
      for (let i = 0; i < n; i++) out.push({ u: (length * (i + 0.5)) / n, half, low, high, kind });
    };
  const way = (u: number, half: number, tall: number): void => void out.push({ u, half, low: 0, high: Math.min(tall, h - 0.3), kind: 'door' });
  const clear = (reach: number): void => {
    const door = out.find(o => o.kind === 'door');
    if (door) for (let i = out.length - 1; i >= 0; i--) if (out[i] !== door && Math.abs(out[i].u - door.u) < door.half + out[i].half + reach) out.splice(i, 1);
  };
  const ground = floor === 0 && b.z < 0.1;
  switch (people) {
    case 'djenne':
      if (!front) return floor ? (spread(Math.max(1, Math.round(length / 3.5)), 0.11, h * 0.55, h * 0.68, 'slit'), out) : out;
      if (b.door && ground) way(length / 2, 0.55, 2.1);
      else if (floor) spread(length > 8 ? 3 : 1, length > 8 ? 0.32 : 0.42, h * 0.28, h * 0.66);
      else spread(1, 0.4, 0, 1.9, 'door');
      break;
    case 'kano':
      if (front && b.door && ground) way(length / 2, 0.55, 2.05);
      else if (front && b.role !== 'hall' && ground) way(length * (0.3 + 0.4 * k), 0.5, 1.9);
      if (floor || !front) spread(Math.max(1, Math.round(length / 2.6)), 0.16, h * 0.5, h * 0.72, 'slit');
      break;
    case 'ksar':
      if (front && b.door && ground) way(length * (length > 6 ? 0.5 : 0.32), 0.52, 1.95);
      else if (front && ground && b.role === 'room') way(length / 2, 0.42, 1.8);
      if (floor && b.role !== 'tower') spread(Math.max(1, Math.round(length / 2.4)), 0.24, h * 0.34, h * 0.64);
      else spread(1, 0.07, h * 0.42, h * 0.7, 'slit');
      break;
    case 'pueblo':
      if (front && b.door) way(length * (0.25 + 0.5 * k), 0.38, 1.6);
      if (front) spread(Math.max(1, Math.round(length / 3)), 0.27, h * 0.44, h * 0.68);
      else spread(1, 0.18, h * 0.5, h * 0.66, 'slit');
      clear(0.3);
      break;
    case 'shibam': {
      const n = Math.max(2, Math.round(length / 1.9));
      if (front && b.door && ground) way(length * 0.5, 0.58, 2.15);
      if (b.role === 'room') spread(1, 0.1, h * 0.5, h * 0.7, 'slit');
      // Beasts and grain below, in the dark; the men's rooms, then the women's, always more open.
      else if (floor < 2) spread(n, 0.1, h * 0.52, h * 0.74, 'slit');
      else spread(n, top ? 0.42 : 0.36, h * 0.2, h * (top ? 0.78 : 0.7));
      break;
    }
    case 'lhasa': {
      const n = Math.max(2, Math.round(length / 2.7));
      if (front && b.door && ground) way(length / 2, 0.75, 2.2);
      if (!front && ground) return out;
      if (ground) spread(n, 0.28, h * 0.42, h * 0.66);
      else if (front && top && b.floors > 2 && length > 8) {
        out.push({ u: length / 2, half: Math.min(2.3, length * 0.2), low: h * 0.16, high: h * 0.74, kind: 'window' });
        for (const u of [0.14, 0.86]) out.push({ u: length * u, half: 0.46, low: h * 0.24, high: h * 0.68, kind: 'window' });
      } else spread(n, 0.44, h * 0.24, h * 0.66);
      clear(0.5);
      break;
    }
    case 'leh':
      if (front && b.door && ground) way(length * (k < 0.5 ? 0.25 : 0.72), 0.48, 1.85);
      if (front && top && length > 4 && b.role !== 'room') out.push({ u: length * 0.5, half: Math.min(1.9, length * 0.3), low: h * 0.05, high: h * 0.82, kind: 'loggia' });
      else if (floor || b.z > 0) spread(Math.max(1, Math.round(length / 2.4)), 0.36, h * 0.28, h * 0.68);
      else spread(2, 0.12, h * 0.5, h * 0.66, 'slit');
      break;
  }
  clear(0.35);
  return out;
}

/** A block set on a roof stands within the walls that carry it, which have leaned in by then. `laid`: the blocks below, seated already; several rooms can carry one, and a common room higher than its neighbours does too: the block goes down through its roof. */
function seated(b: Block, laid: readonly Block[], people: EarthPeople): Block {
  if (b.role === 'wall' || b.z < 0.1) return b;
  const under = laid.filter(
    o => o.role !== 'wall' && o.z < b.z - 1 && o.z + o.floors * o.storey > b.z - 0.05 && o.z + o.floors * o.storey < b.z + 0.8 && Math.min(b.at[2], o.at[2]) - Math.max(b.at[0], o.at[0]) > 0.3 && Math.min(b.at[3], o.at[3]) - Math.max(b.at[1], o.at[1]) > 0.3,
  );
  if (!under.length) return b;
  const inset = (o: Block): number => WAYS[people].lean * (b.z - o.z) + 0.01,
    [x0, y0] = [0, 1].map(k => Math.min(...under.map(o => o.at[k] + inset(o)))),
    [x1, y1] = [2, 3].map(k => Math.max(...under.map(o => o.at[k] - inset(o))));
  return { ...b, at: [Math.max(b.at[0], x0), Math.max(b.at[1], y0), Math.min(b.at[2], x1), Math.min(b.at[3], y1)] };
}

function mass(sink: ShapeSink, b: Block, index: number, plan: EarthPlan, look: EarthLook, fine: number, all: readonly Block[]): void {
  const { people } = plan,
    way = WAYS[people],
    wall = b.role === 'wall',
    lean = wall ? 0.02 : way.lean,
    roofAt = b.z + b.floors * b.storey,
    // The last wall goes on over the roof it hides.
    crest = wall ? roofAt : roofAt + way.parapet,
    [x0, y0, x1, y1] = b.at,
    soft = fine > 1 ? Math.min(wall ? 0.1 : way.soft, (x1 - x0) / 5, (y1 - y0) / 5) : 0,
    skin = people === 'shibam' ? look.walls[0] : pick(look.walls, draw(plan.seed, index % 3, 1)),
    upper = (floor: number): string => (people === 'shibam' && (floor >= b.floors - 2 || b.role === 'crown') ? look.coat : people === 'leh' && floor > 0 ? look.coat : skin),
    corners: [number, number][] = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
    way4 = [
      [1, 0],
      [0, 1],
      [-1, 0],
      [0, -1],
    ],
    sides = corners.map((c, i) => {
      const n = corners[(i + 1) % 4],
        [ux, uy] = way4[i];
      return new Side(sink, [c[0] + ux * soft, c[1] + uy * soft], [n[0] - ux * soft, n[1] - uy * soft], lean, b.z);
    });
  if (!wall)
    for (let f = 0; f < b.floors; f++) {
      const k = lean * f * b.storey;
      sink.room?.(
        [
          { x: x0 + k, y: y0 + k },
          { x: x1 - k, y: y0 + k },
          { x: x1 - k, y: y1 - k },
          { x: x0 + k, y: y1 - k },
        ],
        b.z + f * b.storey,
        b.z + (f + 1) * b.storey,
      );
    }
  // A light gives on the air: none behind the wall of the court nor behind another room.
  const open = (side: Side, z: number, holes: Hole[]): Hole[] =>
    holes.filter(o => {
      if (o.kind === 'door') return true;
      const before = [0.15, 0.4, 0.8].map(away => side.at(o.u, z + o.low, away));
      return !all.some(c => c !== b && c.z < z + o.high && c.z + c.floors * c.storey > z + o.low && before.some(p => p.x > c.at[0] && p.x < c.at[2] && p.y > c.at[1] && p.y < c.at[3]));
    });
  sides.forEach((side, i) => {
    const front = i === 0;
    for (let f = 0; f < b.floors; f++)
      course(
        side,
        b.z + f * b.storey,
        b.storey,
        wall ? (front && b.door ? [{ u: side.length / 2, half: 0.85, low: 0, high: Math.min(2.1, b.storey - 0.3), kind: 'door' }] : []) : open(side, b.z + f * b.storey, openings(people, b, side.length, f, front, plan)),
        upper(f),
        fine,
        o => dressing(side, o, people, upper(f), plan, look, fine),
      );
    if (!wall) side.quad(0, side.length, roofAt, crest, 0, upper(b.floors - 1));
    if (soft) {
      const next = sides[(i + 1) % 4];
      const zs = [b.z, ...(people === 'shibam' || people === 'leh' ? Array.from({ length: b.floors - 1 }, (_, f) => b.z + (f + 1) * b.storey) : []), crest];
      for (let k = 0; k + 1 < zs.length; k++) sink.face([side.at(side.length, zs[k]), next.at(0, zs[k]), next.at(0, zs[k + 1]), side.at(side.length, zs[k + 1])], upper(k));
    }
  });
  if (wall) {
    const ring = sides.flatMap(s => [s.at(0, crest), s.at(s.length, crest)]);
    sink.face(ring, skin);
    if (people === 'lhasa' || people === 'leh') for (const s of sides) if (fine > 1 && s.length > 1) s.box(-0.04, s.length + 0.04, crest - 0.14, crest + 0.03, -0.1, 0.1, look.band);
    return;
  }
  // The roof behind its parapet.
  const thick = 0.32,
    edge = sides.flatMap(s => [s.at(0, crest), s.at(s.length, crest)]),
    inner = sides.flatMap(s => [s.at(thick, crest, -thick), s.at(s.length - thick, crest, -thick)]),
    floor = inner.map(p => ({ ...p, z: roofAt + 0.05 }));
  loft(sink, edge, inner, upper(b.floors - 1));
  loft(sink, [...inner].reverse(), [...floor].reverse(), skin);
  sink.face(floor, look.roof);
  if (fine > 0) crown(sink, sides, b, index, roofAt, crest, plan, look, upper(b.floors - 1), fine);
}

/** What the sky sees of each people. */
function crown(sink: ShapeSink, sides: Side[], b: Block, index: number, roofAt: number, crest: number, plan: EarthPlan, look: EarthLook, skin: string, fine: number): void {
  const { people } = plan,
    front = sides[0],
    cone = (side: Side, u: number, r: number, tall: number, sides = fine > 3 ? 10 : 6): void => {
      const p = side.at(u, crest, -0.14);
      turned(
        sink,
        { ...p, z: 0 },
        [
          [r, crest - 0.12],
          [r * 0.92, crest + tall * 0.35],
          [r * 0.6, crest + tall * 0.75],
          [r * 0.16, crest + tall],
        ],
        sides,
        skin,
      );
    };
  if (people === 'djenne') {
    if (index > 0) return fine > 1 ? spouts(sides, roofAt, look, fine) : undefined;
    // Two great pillars hold the door, a row of smaller ones the crest; each ends in a cone.
    const n = Math.max(4, 2 * Math.round(front.length / 2.3)),
      pillar = (u: number, half: number, z0: number, out: number): void => {
        const ring = (z: number, k: number): Vertex3[] => [front.at(u - half * k, z, -0.1), front.at(u - half * 0.6 * k, z, out * k), front.at(u + half * 0.6 * k, z, out * k), front.at(u + half * k, z, -0.1)];
        const [low, mid, high] = [ring(z0, 1.15), ring((z0 + crest) / 2, 1), ring(crest + 0.1, 0.85)];
        for (const [p, q] of [
          [low, mid],
          [mid, high],
        ])
          for (let i = 0; i < 3; i++) sink.face([p[i], p[i + 1], q[i + 1], q[i]], skin);
        sink.face(high, skin);
      },
      gate = front.length > 5 ? 1.25 : 1;
    for (let i = 0; i <= n; i++) {
      const u = (front.length * i) / n;
      if (Math.abs(u - front.length / 2) < gate * 0.7) continue;
      pillar(Math.min(front.length - 0.25, Math.max(0.25, u)), 0.2, b.z + (b.floors - 1) * b.storey + (b.floors > 1 ? -0.1 : 1.2), 0.2);
      cone(front, Math.min(front.length - 0.25, Math.max(0.25, u)), 0.2, 0.75);
    }
    if (plan.rank > 0.22 && b.floors > 1)
      for (const s of [-1, 1]) {
        pillar(front.length / 2 + s * gate, 0.34, 0, 0.42);
        cone(front, front.length / 2 + s * gate, 0.3, 1.25);
      }
    cone(front, front.length / 2, 0.26, 1.5);
    if (fine < 2) return;
    // Palm beams left in the wall: scaffold of every year's new coat.
    const rows = b.floors > 1 ? 2 : 1;
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < n; i++) {
        const u = (front.length * (i + 0.5)) / n,
          z = crest - 0.7 - j * 1.05;
        if (Math.abs(u - front.length / 2) < 0.5 && j) continue;
        for (const s of fine > 2 ? [-0.13, 0, 0.13] : [0]) rod(sink, [front.at(u + s, z, -0.1), front.at(u + s, z + 0.02, 0.5)], 0.045, 0.04, 4, look.beam);
      }
    spouts([sides[1], sides[3]], roofAt, look, fine);
  } else if (people === 'kano') {
    // Horns at the corners, and between them on the hall.
    for (const side of sides) {
      const n = b.role === 'hall' || (side === front && b.role === 'house') ? Math.max(1, Math.round(side.length / 1.5)) : 1;
      for (let i = 0; i < n; i++) cone(side, (side.length * i) / n + (i ? 0 : 0.12), i ? 0.17 : 0.27, i ? 0.55 : 1);
    }
    if (fine > 1) spouts(sides, roofAt, look, fine);
  } else if (people === 'ksar') {
    const grand = b.role === 'tower' || plan.rank > 0.45;
    // Teeth of three steps stand on the corners.
    if (b.role !== 'room')
      for (const side of sides)
        for (const s of [0, 1]) {
          const u = s ? side.length : 0,
            inwards = s ? -1 : 1;
          for (let k = 0; k < 3; k++) {
            const [a, c] = [u, u + inwards * (0.72 - 0.22 * k)];
            side.box(Math.min(a, c), Math.max(a, c), crest + 0.24 * k, crest + 0.24 * (k + 1), -0.26, 0, skin);
          }
        }
    if (fine < 2 || b.role === 'room') return;
    // The brick patterns of the upper walls: arches, chequers and lozenges sunk in the earth.
    for (const side of grand ? sides : [front]) {
      const top = roofAt + 0.35,
        cell = 0.34,
        n = Math.floor((side.length - 0.5) / cell),
        from = (side.length - n * cell) / 2,
        dark = (u: number, z: number, w: number, h: number): void => side.quad(u, u + w, z, z + h, 0.012, look.band);
      for (let i = 0; i < n; i++) {
        const u = from + i * cell;
        if (i % 2 === 0) dark(u, top, cell, 0.13);
        else dark(u, top + 0.13, cell, 0.13);
        if (fine > 2 && grand) {
          const z = roofAt - 0.55;
          if (i % 3 === 1)
            for (const [o, t, w] of [
              [0.12, 0, 0.1],
              [0.05, 0.12, 0.24],
              [-0.02, 0.24, 0.38],
              [0.05, 0.36, 0.24],
              [0.12, 0.48, 0.1],
            ])
              dark(u + o, z + t, w, 0.12);
        }
      }
      side.box(0, side.length, top - 0.14, top - 0.08, -0.02, 0.04, skin);
      if (fine > 2) side.box(0, side.length, roofAt - 0.72, roofAt - 0.66, -0.02, 0.04, skin);
      if (b.role === 'tower' && fine > 2) {
        // Blind arches climb the middle of the tower.
        const m = Math.max(2, Math.round(side.length / 0.62)),
          w = (side.length - 0.5) / m;
        for (let i = 0; i < m; i++) {
          const u = 0.25 + i * w + 0.09;
          dark(u, roofAt - 2.05, w - 0.18, 0.95);
          dark(u + 0.08, roofAt - 1.1, w - 0.34, 0.12);
        }
      }
    }
  } else if (people === 'pueblo') {
    if (fine < 2) return;
    for (const side of [sides[0], sides[1], sides[3]]) {
      const n = Math.max(2, Math.round(side.length / 0.95));
      for (let i = 0; i < n; i++) {
        const u = (side.length * (i + 0.5)) / n,
          out = 0.32 + 0.3 * draw(plan.seed, i, index + 20);
        rod(sink, [side.at(u, roofAt - 0.12, -0.1), side.at(u, roofAt - 0.12, out)], 0.075, 0.07, fine > 3 ? 7 : 5, look.beam);
      }
    }
  } else if (people === 'shibam') {
    // White from the last floors up, running down over the earth; a pierced parapet.
    if (fine < 2) return;
    for (const side of sides) {
      const n = Math.max(3, Math.round(side.length / 0.5));
      if (b.role !== 'room')
        for (let i = 0; i < n; i++) {
          const u = (side.length * i) / n,
            w = side.length / n,
            z = b.z + Math.max(0, b.floors - 2) * b.storey;
          if (fine > 2 && b.role === 'house') {
            const run = 0.15 + 0.45 * draw(plan.seed, i, index + 31);
            side.piece(
              [
                [u, z],
                [u + w * 0.3, z - run],
                [u + w * 0.6, z - run * 0.7],
                [u + w, z],
              ],
              0.01,
              look.coat,
            );
          }
          if (i % 2 === 0) for (const t of [0.25, 0.5]) side.quad(u + w * 0.3, u + w * 0.7, crest - t, crest - t + 0.15, 0.012, look.dark);
        }
      side.box(0, side.length, roofAt - 0.04, roofAt + 0.05, -0.02, 0.06, look.coat);
    }
    spouts(sides, roofAt, look, fine);
  } else {
    // The dark band of packed twigs under the flat coping, a line of white discs along it.
    const tall = people === 'lhasa' ? (plan.rank > 0.3 ? 0.68 : 0.4) : 0.26;
    for (const side of sides) {
      side.box(-0.03, side.length + 0.03, crest - tall, crest, -0.06, 0.05, look.band);
      if (fine > 1) side.box(-0.14, side.length + 0.14, crest, crest + 0.09, -0.4, 0.17, look.wood);
      if (people === 'lhasa' && fine > 2 && tall > 0.5) {
        const n = Math.round(side.length / 0.42);
        for (let i = 0; i < n; i++) side.quad((side.length * (i + 0.5)) / n - 0.05, (side.length * (i + 0.5)) / n + 0.05, crest - tall - 0.14, crest - tall - 0.04, 0.03, look.coat);
      }
    }
    if (fine < 2 || b.role === 'room') return;
    if (people === 'leh') {
      // The winter's wood and hay, stacked along the edge.
      for (const side of sides.slice(0, 3)) {
        const n = Math.round(side.length / 0.34);
        for (let i = 0; i < n; i++) {
          const u = (side.length * (i + 0.5)) / n,
            h = 0.2 + 0.1 * draw(plan.seed, i, index + 41),
            p = side.at(u, crest + 0.09, -0.2);
          block(sink, p.x, p.y, p.z, 0.3, 0.42, h, side === sides[1] ? Math.PI / 2 : 0, side === sides[1] ? look.straw : look.beam);
        }
      }
    }
    // Flags at two corners.
    const masts = [front.at(0.25, crest, -0.2), front.at(front.length - 0.25, crest, -0.2)];
    masts.forEach((m, i) => {
      rod(sink, [m, { ...m, z: m.z + 1.9 }], 0.035, 0.02, 4, look.beam);
      if (fine > 2)
        for (let k = 0; k < 4; k++) {
          const z = m.z + 0.5 + k * 0.33,
            q = [
              { ...m, z },
              { x: m.x + 0.34, y: m.y + 0.06, z: z - 0.03 },
              { x: m.x + 0.36, y: m.y + 0.05, z: z + 0.24 },
              { ...m, z: z + 0.27 },
            ];
          sink.face(q, look.cloth[(k + i) % look.cloth.length]);
          sink.face(q.reverse(), look.cloth[(k + i) % look.cloth.length]);
        }
    });
  }
}

/** Gutters of half trunks or clay that throw the rain clear of the wall. */
function spouts(sides: Side[], roofAt: number, look: EarthLook, fine: number): void {
  for (const side of sides) {
    if (side.length < 2.2) continue;
    const u = side.length * 0.28,
      a = side.at(u, roofAt + 0.08, -0.15),
      b = side.at(u, roofAt - 0.02, 0.65);
    rod(side.sink, [a, b], 0.08, 0.07, fine > 2 ? 6 : 4, look.beam);
  }
}

export function earthHouse(sink: ShapeSink, plan: EarthPlan, look: EarthLook, detail: keyof typeof EARTH_DETAIL): void {
  const fine = EARTH_DETAIL[detail];
  const laid: Block[] = [],
    order: number[] = [];
  for (const b of [...plan.blocks.keys()].sort((i, j) => plan.blocks[i].z - plan.blocks[j].z)) {
    const block = seated(plan.blocks[b], laid, plan.people);
    laid.push(block);
    order.push(b);
  }
  laid.forEach((block, k) => mass(sink, block, order[k], plan, look, fine, laid));
  if (fine < 1) return;
  for (const [x, y, z, tall] of plan.ladders) {
    const top = tall + 0.25,
      at = (u: number, t: number): Vertex3 => ({ x: x + u, y: y + 1.05 * t, z: z + top * t });
    for (const u of [-0.24, 0.24]) rod(sink, [at(u, 0), at(u * 0.8, 1.12)], 0.045, 0.035, 4, look.beam);
    if (fine > 1) for (let k = 1; k < 8; k++) rod(sink, [at(-0.28, k / 8), at(0.28, k / 8)], 0.03, 0.03, 4, look.beam);
  }
  if (plan.people === 'pueblo' && fine > 1) {
    // A bread oven on the lowest roof or before the door.
    const b = plan.blocks.find(b => b.role === 'room'),
      base = plan.blocks[0],
      z = b ? b.z + 0.05 : 0,
      o = { x: base.at[0] + 1.1, y: b ? Math.max(base.at[1] + 1.1, b.at[1] - 1.2) : base.at[1] - 1, z: 0 };
    if (b && b.at[1] - base.at[1] > 2.2) {
      turned(
        sink,
        o,
        [
          [0.62, z],
          [0.62, z + 0.3],
          [0.5, z + 0.6],
          [0.28, z + 0.82],
          [0.1, z + 0.88],
        ],
        fine > 3 ? 14 : 9,
        look.walls[0],
      );
      sink.face(
        [
          { x: o.x - 0.17, y: o.y - 0.62, z: z + 0.03 },
          { x: o.x + 0.17, y: o.y - 0.62, z: z + 0.03 },
          { x: o.x + 0.13, y: o.y - 0.6, z: z + 0.36 },
          { x: o.x - 0.13, y: o.y - 0.6, z: z + 0.36 },
        ],
        look.dark,
      );
    }
  }
}
