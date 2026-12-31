import traditions from '../../../../rust/crates/core/src/urban/fortifications.json';
import modern from '../../../../rust/crates/core/src/urban/forms/styles_modern.json';
import { Rng } from '../../gen/core/rng';
import { familyOf } from '../interiors/families';
import { level, part } from './document';
import { polygon } from './geometry';
import type { Level, Part, Point, Roof } from './types';

type Plan = 'ring' | 'greatTower' | 'flanked' | 'spur' | 'residence' | 'bastions' | 'kasbah' | 'gateCourt';
type Vertex = [number, number];
type Cap = { roof: Roof; pitch: number; extra: number; cover?: string };

/** Automatic catalogue estates only. A compact keep still uses the urban
 * recipe. Upper rooms belong to the residential nucleus, while a wall walk,
 * a vaulted gateway and a sentry platform are single high spaces. */
export function stronghold(role: string, culture: string, width: number, depth: number, wealth: number, seed: number): { levels: Level[]; entrance: Point } | undefined {
  // A compact adobe courtyard fits smaller lots than the full castle.
  const compact = role === 'defence.kasbah' && Math.min(width, depth) >= 28;
  if (familyOf(role) !== 'fort' || role === 'defence.keep' || role === 'garrison_keep' || (!compact && (width < 32 || depth < 36))) return;
  const rng = new Rng('stronghold/' + role + '/' + culture + '/' + seed);
  const { groups } = traditions;
  const oasis = role === 'defence.kasbah' || groups.islamic.cultures.includes(culture) || ['maghreb', 'sahel', 'egyptian-planned'].includes(culture);
  const east = groups.sinic.cultures.includes(culture) || culture === 'japanese-jokamachi';
  const timber = groups.earthwork.cultures.includes(culture) || ['slavic-gord', 'maori-pa'].includes(culture);
  const canopy = culture === 'elven';
  const imperial = ['roman-core', 'byzantine-greek', 'indus-planned'].includes(culture);
  const military = ['fort', 'defence.fort', 'defence.fortress', 'fortified_outpost'].includes(role);
  // The catalogue has no date field. Choose a coherent construction period
  // with the ground plan, so a gun platform never acquires a conical cap.
  function scheme(): Plan {
    if (oasis) return rng.pick(['kasbah', 'gateCourt', 'residence', 'spur'] as const);
    if (Object.hasOwn(modern.cultures, culture)) return 'bastions';
    if (east) return rng.pick(['gateCourt', 'flanked', 'spur'] as const);
    if (timber) return rng.pick(['ring', 'spur'] as const);
    if (canopy) return rng.pick(['ring', 'greatTower', 'spur', 'residence'] as const);
    if (imperial) return rng.pick(['flanked', 'gateCourt', 'spur'] as const);
    if (military) return rng.pick(['ring', 'flanked', 'gateCourt', 'spur', 'bastions'] as const);
    return rng.pick(['greatTower', 'flanked', 'spur', 'residence', 'ring'] as const);
  }
  const plan = scheme();
  const guns = plan === 'bastions';
  const rich = rng.chance(wealth);
  const style = rng.fork('fabric');
  const square = east || timber || guns || (oasis && culture !== 'persian') || ['dwarven', 'duergar-hold', 'byzantine-greek', 'ottoman', 'giant-hold'].includes(culture);
  const dry = oasis || imperial || guns;
  const finish = timber ? 'shingle' : guns ? 'stone' : oasis ? 'plaster' : east || imperial ? 'tile' : style.pick(['slate', 'lead', 'tile']);
  const face = timber ? 'timber' : oasis ? (rich ? 'plaster' : 'earth') : east || guns ? 'brick' : 'ashlar';
  const tall = plan === 'greatTower' || plan === 'spur' || canopy;
  const height = guns || timber ? 2 : Math.min(5, 3 + Number(tall) + Number(wealth >= 0.65));
  const hallFloors = Math.min(height - 1, rich && !military ? 3 : 2);
  const walk: Cap = { roof: 'flat', pitch: 0, extra: timber ? 0.5 : guns ? 1.4 : 2.2, cover: timber ? 'shingle' : 'stone' };
  const guard: Cap = { roof: dry ? 'flat' : east ? 'hip' : square ? 'pyramid' : 'cone', pitch: dry ? 0 : canopy ? 62 : east ? 31 : timber ? 37 : style.int(46, 55), extra: guns ? 2.4 : timber ? 3 : style.int(5, 8) };
  const main: Cap = { roof: dry ? 'flat' : east ? 'hip' : canopy ? 'cone' : style.pick(['hip', 'pyramid'] as const), pitch: dry ? 0 : canopy ? 55 : east ? 30 : 43, extra: guns ? 0 : tall ? 3 : 2 };
  const hall: Cap = { roof: oasis ? 'flat' : timber || style.chance(0.35) ? 'gable' : 'hip', pitch: oasis ? 0 : east ? 29 : 41, extra: 2 };
  const low: Cap = { roof: oasis || guns ? 'flat' : east ? 'hip' : 'gable', pitch: oasis || guns ? 0 : 32, extra: 0.8 };
  const shrine: Cap = { roof: oasis || imperial ? 'dome' : 'gable', pitch: 48, extra: 4.5 };
  const arch: Cap = { roof: dry ? 'flat' : 'hip', pitch: dry ? 0 : 36, extra: guns ? 1 : east ? 7 : 3.2 };
  const levels: Level[] = [];
  const w = Math.min(width, 90, depth * 1.13) * rng.range(0.91, 0.98);
  const d = Math.min(depth, 108, width * (plan === 'spur' ? 1.6 : 1.24)) * rng.range(0.91, 0.98);
  const mirror = rng.pick([-1, 1]);
  const point = (x: number, y: number): Point => ({ x: (mirror * (x - 50) * w) / 100, y: ((y - 50) * d) / 100 });
  const add = (ring: Vertex[], cap: Cap, floors = 1, purpose?: Part['program']) => {
    const shape = polygon(ring.map(([x, y]) => point(x, y)));
    // A tall sentry tower has real floors. The uncovered parapet and
    // short turrets retain their headroom and the original eave datum.
    if (purpose === 'tower' && cap.extra >= 3.4) {
      const axes = ['x', 'y'] as const;
      const span = Math.min(
        ...axes.map(axis => {
          const coords = shape.outer.map(p => p[axis]);
          return Math.max(...coords) - Math.min(...coords);
        }),
      );
      if (span >= 5.2) {
        const rooms = Math.floor(cap.extra / 3.4);
        floors += rooms;
        cap = { ...cap, extra: cap.extra - rooms * 3.4 };
      }
    }
    for (let i = 0; i < floors; i++) {
      const current = (levels[i] ??= level([], i === 0 ? (timber ? 3.3 : 4.4) : 3.4));
      if (!canopy) {
        current.wallMaterial = face;
        current.coverMaterial = finish;
      }
      const p = part(structuredClone(shape));
      if (purpose) p.program = purpose;
      if (purpose === 'rampart') p.windows = 'none';
      if (i === floors - 1) {
        p.roof = cap.roof;
        p.pitch = cap.pitch;
        if (cap.extra) p.extra = cap.extra;
        if (cap.cover) p.coverMaterial = cap.cover;
      }
      current.parts.push(p);
    }
  };
  const box = (a: number, b: number, x: number, y: number, cap: Cap, floors = 1, purpose?: Part['program']) =>
    add(
      [
        [a, b],
        [x, b],
        [x, y],
        [a, y],
      ],
      cap,
      floors,
      purpose,
    );
  // Leave straight landing faces on the four axes of each round tower. A
  // tangent point on a circle is not a connection for the room solver.
  function tower(x: number, y: number, radius: number, extra = guard.extra, floors = 1, forceSquare = false) {
    const cap = { ...guard, extra };
    if (square || forceSquare) {
      if (cap.roof === 'cone') cap.roof = 'pyramid';
      box(x - radius, y - radius, x + radius, y + radius, cap, floors, 'tower');
      return;
    }
    const r = radius,
      a = 0.46 * r,
      b = 0.77 * r;
    const outline: Vertex[] = [
      [-a, -r],
      [a, -r],
      [b, -b],
      [r, -a],
      [r, a],
      [b, b],
      [a, r],
      [-a, r],
      [-b, b],
      [-r, a],
      [-r, -a],
      [-b, -b],
    ];
    add(
      outline.map(([u, v]) => [x + u, y + v]),
      cap,
      floors,
      'tower',
    );
  }
  const curtain = (x0: number, y0: number, x1: number, y1: number) => box(x0, y0, x1, y1, walk, 1, 'rampart');
  const slope = (x: number, y: number, end: number, foot: number, cap = walk) => {
    const skew = ((end - x) * w) / ((foot - y) * d);
    const half = Math.max(4, Math.min(6, (135 * Math.hypot(1, skew)) / w));
    add(
      [
        [x - half, y],
        [x + half, y],
        [end + half, foot],
        [end - half, foot],
      ],
      cap,
      1,
      cap === walk ? 'rampart' : undefined,
    );
  };
  const passage = (x: number, y: number, foot: number) => box(x - 7, y, x + 7, foot, arch, 1, 'gate');
  // The front door and the exit face free air. Guard chambers flank the
  // passage instead of forming a bar across the approach to the ward.
  function barbican(left: number, right: number, y: number, pair: boolean) {
    const centre = pair ? 50 : rng.int(Math.max(38, left + 14), Math.min(62, right - 14));
    if (pair) {
      tower(35, y, 8, guard.extra + 2);
      tower(65, y, 8, guard.extra + 2);
    }
    curtain(left, y - 4, centre - (pair ? 23 : 7), y + 4);
    curtain(centre + (pair ? 23 : 7), y - 4, right, y + 4);
    passage(centre, y - 8, 100);
    return point(centre, 100);
  }
  let entrance: Point;
  switch (plan) {
    case 'ring': {
      // An oval timber enclosure or stone shell keep. The rampart and
      // occupied longhouses share whole radial joints, including the bends.
      // The gate faces the great hall across the open assembly ground.
      box(35, 0, 65, 24, main, height, 'keep');
      if (!timber) tower(50, 32, 8, 3, height - 1);
      const broad = rng.chance(0.5);
      for (const west of [true, false]) {
        const x = (n: number) => (west ? n : 100 - n);
        const shoulder = rng.int(12, 19);
        const belly = rng.int(1, 6);
        const lodge = west || rich;
        // Outer and inner ends of each radial seam, from hall to gate.
        const joints: [number, number, number, number][] = [
          [35, 4, 35, 21],
          [shoulder, 15, shoulder + 9, 29],
          [belly, 39, lodge ? 24 : belly + 10, 41],
          [belly, 64, lodge ? 24 : belly + 10, 61],
          [broad ? 9 : 18, 83, broad ? 20 : 29, 71],
          [35, 95, 35, 82],
        ];
        for (let i = 1; i < joints.length; i++) {
          const [a, b, c, e] = joints[i - 1],
            [f, g, h, k] = joints[i];
          const guardBay = i === 2 || (i === 4 && broad);
          const cap = i === 3 && lodge ? hall : guardBay ? { ...low, extra: guard.extra - 1 } : walk;
          add(
            [
              [x(a), b],
              [x(f), g],
              [x(h), k],
              [x(c), e],
            ],
            cap,
            1,
            cap === walk ? 'rampart' : guardBay ? 'tower' : undefined,
          );
        }
      }
      box(35, 82, 43, 95, low);
      box(57, 82, 65, 95, low);
      passage(50, 82, 100);
      entrance = point(50, 100);
      break;
    }
    case 'greatTower': {
      // A massive early keep with projecting corner turrets. The two
      // side chambers belong to the dwelling, above a splayed lower ward.
      const blunt = !canopy && rng.chance(0.6);
      box(32, 2, 68, 40, main, height, 'keep');
      for (const x of [23, 77]) {
        tower(x, 9, 9, 3, height - 1, blunt);
        // A straight return butting against two drums traps triangular
        // shafts beside the keep. Only square turrets admit this gallery.
        if (blunt || square) box(x - 9, 18, x + 9, 26, hall, hallFloors);
        tower(x, 35, 9, guard.extra, 1, blunt);
        const outer = x === 23 ? 10 : 90;
        slope(x, 44, outer, 80, x === 23 && rich ? low : walk);
        tower(outer, 89, 9, guard.extra - 2);
      }
      if (rich) box(41, 40, 59, 54, shrine);
      entrance = barbican(19, 81, 89, rng.chance(0.65));
      break;
    }
    case 'spur': {
      // A palas on the high end of a rocky spur. A transverse gate and a
      // second, offset threshold separate the outer service yard from the
      // residential close. The cross range is also the guard's lodging.
      const shoulder = rng.int(46, 50);
      const throat = rng.int(37, 43);
      box(15, 0, 43, 25, main, height, 'keep');
      box(43, 4, 74, 21, hall, hallFloors);
      tower(82, 12, 8, guard.extra + 1);
      if (rich || !military) box(46, 21, 64, 34, shrine);
      slope(23, 25, 9, shoulder - 9);
      slope(82, 20, 91, shoulder - 9);
      tower(9, shoulder, 9, guard.extra + 2);
      tower(91, shoulder, 9);
      box(18, shoulder - 6, throat - 7, shoulder + 6, low);
      passage(throat, shoulder - 7, shoulder + 7);
      box(throat + 7, shoulder - 7, 82, shoulder + 7, hall);
      const end = rng.int(16, 23);
      slope(9, shoulder + 9, end, 80);
      slope(91, shoulder + 9, 84, 80);
      tower(end, 89, 9, guard.extra - 1);
      tower(84, 89, 9, guard.extra - 1);
      const street = rng.int(54, 60);
      curtain(end + 9, 85, street - 7, 93);
      box(street + 7, 83, 75, 95, low);
      passage(street, 80, 100);
      entrance = point(street, 100);
      break;
    }
    case 'bastions': {
      // Post-medieval artillery fort. The salient faces project beyond the
      // curtains, with short returning flanks and low casemates behind them.
      const tip = rng.int(5, 9);
      for (const sx of [1, -1])
        for (const sy of [1, -1]) {
          const bastion: Vertex[] = [
            [0, 0],
            [24, tip],
            [24, 19],
            [19, 19],
            [19, 24],
            [tip, 24],
          ];
          add(
            bastion.map(([x, y]) => [sx > 0 ? x : 100 - x, sy > 0 ? y : 100 - y]),
            guard,
            1,
            'tower',
          );
        }
      curtain(24, 8, 76, 18);
      box(34, 18, 66, 36, main, height, 'keep');
      const battery = rng.chance(0.5);
      for (const west of [true, false]) {
        const x = west ? 8 : 82;
        curtain(x, 24, x + 10, 76);
        if (west || rich) box(west ? 18 : 66, 43, west ? 34 : 82, battery ? 69 : 61, low);
      }
      entrance = barbican(24, 76, 89, false);
      break;
    }
    default: {
      // A flanked quadrangle, a court residence, a kasbah or a defended
      // gate court. The residential head, inhabited sides, crossing and
      // entrance each change with the defensive tradition.
      const palace = plan === 'residence';
      const kasbah = plan === 'kasbah';
      const screen = kasbah || plan === 'gateCourt';
      const sideKeep = kasbah || (plan === 'flanked' && rng.chance(0.65));
      if (sideKeep) {
        box(0, 0, 27, 26, main, height, 'keep');
        box(27, 4, 63, 22, hall, hallFloors);
        box(63, 4, 81, 22, low);
        tower(90, 12, 9);
      } else {
        tower(10, 11, 9, guard.extra + 1);
        tower(90, 11, 9, guard.extra + 1);
        box(36, 0, 64, 26, main, height, 'keep');
        box(19, 3, 36, 20, hall, hallFloors);
        box(64, 3, 81, 20, hall, hallFloors);
        if (palace || (oasis && screen)) {
          // A full-height stair turret also serves the upper apartments.
          const radius = screen ? 6 : 8;
          tower(50, 26 + radius, radius, 2, height);
        }
        if (palace) {
          // Attach the oratories to the side ranges, leaving both rear
          // apartments a full doorway onto the residential court.
          box(15, 33, 29, 47, shrine);
          if (rich) box(71, 33, 85, 47, shrine);
        }
      }
      const split = rng.int(51, 56);
      for (const west of [true, false]) {
        const x = west ? 10 : 90;
        const start = sideKeep ? (west ? 26 : 21) : 20;
        // The chamfer at a round turret can open into the court. Keep the
        // alley at least four units wide through to the main yard, otherwise
        // its doorway only serves a pocket behind the residential wing.
        const breadth = square && !palace ? 17 : 14;
        const outer = west ? 1 : 99 - breadth;
        const wing = (top: number, bottom: number, cap: Cap) => box(outer, top, outer + breadth, bottom, cap);
        if (screen) {
          wing(start, split - 9, west || kasbah ? hall : low);
          tower(x, split, 9, guard.extra + Number(east));
          if (west || kasbah) wing(split + 9, 80, low);
          else curtain(x - 4, split + 9, x + 4, 80);
        } else if (palace) {
          wing(start, split, { ...hall, extra: 5 });
          wing(split, 80, low);
        } else {
          const end = rng.int(44, 64);
          if (west || rich) wing(start, end, low);
          else curtain(x - 4, start, x + 4, end);
          curtain(x - 4, end, x + 4, 80);
        }
        tower(x, 89, 9, guard.extra - (palace ? 2 : 0));
      }
      if (screen) {
        const mouth = east ? 50 : rng.int(35, 41);
        box(19, split - 6, mouth - 7, split + 6, low);
        passage(mouth, split - 8, split + 8);
        box(mouth + 7, split - 6, 81, split + 6, kasbah ? shrine : low);
      }
      if (kasbah || east) {
        const street = east ? rng.int(33, 40) : rng.int(55, 62);
        box(19, 82, street - 7, 96, low);
        box(street + 7, 82, 81, 96, low);
        passage(street, 80, 100);
        entrance = point(street, 100);
      } else entrance = barbican(19, 81, 89, !palace && rng.chance(0.8));
    }
  }
  return { levels, entrance };
}
