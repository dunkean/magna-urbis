/** What stands on the tall houses: turned pieces, finials, the machines of the gnomes, the rings of the wizards. */
import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { draw } from './modernCells';
import { block, loft, type ShapeSink } from './shapeSink';
import { rod } from './shell';

interface GearLook {
  copper: string;
  iron: string;
  timber: string;
  cloth: string;
  boards: string[];
  roof: string[];
  dark: string;
  frame: string;
}

/** A solid turned on an upright axis: radius and height of each ring, from the lowest. */
export function turned(sink: ShapeSink, at: Vertex3, profile: readonly (readonly [number, number])[], sides: number, material: string): void {
  const ring = ([r, z]: readonly [number, number]): Vertex3[] => Array.from({ length: sides }, (_, i) => ({ x: at.x + Math.cos(((i + 0.5) / sides) * 2 * Math.PI) * r, y: at.y + Math.sin(((i + 0.5) / sides) * 2 * Math.PI) * r, z }));
  let low = ring(profile[0]);
  sink.face([...low].reverse(), material);
  for (const p of profile.slice(1)) {
    const high = ring(p);
    loft(sink, low, high, material);
    low = high;
  }
  sink.face(low, material);
}

/** A hoop round `at`: `u` and `v` span its plane. */
function hoop(sink: ShapeSink, at: Vertex3, u: Vertex3, v: Vertex3, r: number, n: number, size: number, material: string, spokes = 0): void {
  const on = (a: number, k = r): Vertex3 => ({ x: at.x + (u.x * Math.cos(a) + v.x * Math.sin(a)) * k, y: at.y + (u.y * Math.cos(a) + v.y * Math.sin(a)) * k, z: at.z + (u.z * Math.cos(a) + v.z * Math.sin(a)) * k });
  rod(
    sink,
    Array.from({ length: n + 1 }, (_, i) => on((i / n) * 2 * Math.PI)),
    size,
    size,
    4,
    material,
  );
  for (let k = 0; k < spokes; k++) rod(sink, [on((k / spokes) * Math.PI), on((k / spokes) * Math.PI + Math.PI)], size * 0.8, size * 0.8, 4, material);
}
const X = { x: 1, y: 0, z: 0 },
  Y = { x: 0, y: 1, z: 0 },
  Z = { x: 0, y: 0, z: 1 };

/** The rings of the sky, on the highest point of the house. */
export function rings(sink: ShapeSink, at: Vertex3, r: number, n: number, material: string): void {
  rod(
    sink,
    [
      { ...at, z: at.z - r * 1.3 },
      { ...at, z: at.z + r * 1.25 },
    ],
    0.03,
    0.02,
    4,
    material,
  );
  hoop(sink, at, X, Z, r, n, 0.03, material);
  hoop(sink, at, Y, Z, r * 0.94, n, 0.025, material);
  hoop(sink, at, X, { x: 0, y: 0.9, z: 0.43 }, r * 0.97, n, 0.035, material);
  turned(
    sink,
    { ...at, z: 0 },
    [
      [0.04, at.z - 0.14],
      [0.14, at.z],
      [0.04, at.z + 0.14],
    ],
    8,
    material,
  );
}

/** A ball, a rod and a vane. */
export function finial(sink: ShapeSink, at: Vertex3, tall: number, seed: number, material: string, fine: number): void {
  rod(sink, [at, { ...at, z: at.z + tall }], 0.04, 0.015, 4, material);
  turned(
    sink,
    { ...at, z: 0 },
    [
      [0.03, at.z + tall * 0.18],
      [0.13, at.z + tall * 0.29],
      [0.03, at.z + tall * 0.4],
    ],
    6,
    material,
  );
  if (fine < 3) return;
  const a = draw(seed, 71) * 6.28,
    p = (l: number, z: number): Vertex3 => ({ x: at.x + Math.cos(a) * l, y: at.y + Math.sin(a) * l, z: at.z + tall * z }),
    vane = [p(-0.3, 0.72), p(0.12, 0.74), p(0.42, 0.79), p(0.12, 0.84), p(-0.3, 0.9)];
  sink.face(vane, material);
  sink.face([...vane].reverse(), material);
}

/** A beam over the hatches, its pulley, and a crate half-way up. */
export function ropeAndCrate(sink: ShapeSink, at: Vertex3, b: number, low: number, look: GearLook, fine: number): void {
  const out = 1.15 * b,
    y = at.y - out;
  block(sink, at.x, at.y - out / 2 + 0.05, at.z, 0.17 * b, out + 0.25, 0.2 * b, 0, look.timber);
  if (fine < 3) return;
  hoop(sink, { x: at.x, y: y + 0.1 * b, z: at.z - 0.16 * b }, Y, Z, 0.13 * b, 10, 0.03 * b, look.iron);
  rod(
    sink,
    [
      { x: at.x, y, z: at.z - 0.2 * b },
      { x: at.x, y, z: low + 0.75 * b },
    ],
    0.018,
    0.018,
    4,
    look.cloth,
  );
  rod(
    sink,
    [
      { x: at.x, y: y + 0.24 * b, z: at.z - 0.2 * b },
      { x: at.x, y: y + 0.24 * b, z: 1.1 * b },
    ],
    0.015,
    0.015,
    4,
    look.cloth,
  );
  block(sink, at.x, y, low, 0.62 * b, 0.5 * b, 0.5 * b, 0.2, look.boards[0]);
  for (const k of [0.1, 0.36]) block(sink, at.x, y, low + k * b, 0.65 * b, 0.53 * b, 0.05 * b, 0.2, look.iron);
  for (const k of [-1, 1])
    rod(
      sink,
      [
        { x: at.x + 0.28 * k * b, y, z: low + 0.5 * b },
        { x: at.x, y, z: low + 0.78 * b },
      ],
      0.014,
      0.014,
      4,
      look.cloth,
    );
}

/** The crane of the quays, hung in the gable: a boarded cabin on brackets, the wheel two gnomes walk in, and its jib. */
export function treadwheel(sink: ShapeSink, at: Vertex3, half: number, b: number, seed: number, look: GearLook, fine: number): void {
  const out = 1.05 * b,
    tall = 2 * b,
    y = at.y - out / 2,
    side = draw(seed, 81) < 0.5 ? -1 : 1,
    boards = look.boards[1] ?? look.boards[0];
  block(sink, at.x, y, at.z - 0.16 * b, 2 * half + 0.1 * b, out + 0.1 * b, 0.16 * b, 0, look.timber);
  // One half is closed with boards, in the other the wheel turns in the open.
  block(sink, at.x + side * half * 0.5, y, at.z, half, out, tall, 0, boards);
  block(sink, at.x - side * half * 0.5, at.y - 0.03, at.z, half, 0.04, tall, 0, look.dark);
  for (const [x, o] of [
    [-side * half, out],
    [-side * half, 0.1],
    [0, out],
  ] as const)
    block(sink, at.x + x, at.y - o + 0.05 * b, at.z, 0.12 * b, 0.12 * b, tall, 0, look.timber);
  const ridge = at.z + tall + 0.75 * b,
    eave = (x: number, o: number): Vertex3 => ({ x: at.x + x * (half + 0.18 * b), y: at.y - o, z: at.z + tall });
  for (const k of [1, -1]) {
    const q = [eave(k, out + 0.25 * b), eave(k, -0.1), { x: at.x, y: at.y + 0.1, z: ridge }, { x: at.x, y: at.y - out - 0.25 * b, z: ridge }];
    sink.face(k > 0 ? q : q.reverse(), look.roof[0]);
  }
  sink.face([eave(-1, out), eave(1, out), { x: at.x, y: at.y - out, z: ridge }], boards);
  if (fine < 2) return;
  const wheel = { x: at.x - side * half * 0.5, y, z: at.z + 0.95 * b },
    r = Math.min(0.88 * b, half * 0.95);
  for (const k of [-1, 1]) hoop(sink, { ...wheel, x: wheel.x + k * 0.2 * b }, Y, Z, r * 0.55 + 0.0, fine > 3 ? 18 : 10, 0.05 * b, look.timber, fine > 2 ? 4 : 2);
  if (fine > 2)
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * 2 * Math.PI;
      block(sink, wheel.x, wheel.y + Math.cos(a) * r * 0.55, wheel.z + Math.sin(a) * r * 0.55 - 0.02, 0.42 * b, 0.05 * b, 0.05 * b, 0, look.timber);
    }
  for (const x of [-side * half, 0, side * half])
    rod(
      sink,
      [
        { x: at.x + x * 0.92, y: at.y, z: at.z - 1.05 * b },
        { x: at.x + x * 0.92, y: at.y - out * 0.9, z: at.z - 0.14 * b },
      ],
      0.07 * b,
      0.07 * b,
      4,
      look.timber,
    );
  const tip = { x: at.x, y: at.y - out - 0.95 * b, z: at.z + tall + 0.35 * b };
  rod(sink, [{ x: at.x, y: at.y - out + 0.1, z: at.z + tall * 0.75 }, tip], 0.085 * b, 0.065 * b, 4, look.timber);
  const low = at.z * (0.2 + 0.5 * draw(seed, 82));
  rod(sink, [tip, { ...tip, z: low + 0.5 * b }], 0.018, 0.018, 4, look.cloth);
  turned(
    sink,
    { ...tip, z: 0 },
    [
      [0.2 * b, low],
      [0.27 * b, low + 0.25 * b],
      [0.2 * b, low + 0.5 * b],
    ],
    8,
    look.boards[0],
  );
}

/** Four small sails on a boarded cap that turns on the ridge. */
export function sails(sink: ShapeSink, at: Vertex3, r: number, b: number, seed: number, look: GearLook, fine: number): void {
  const head = at.z + 1.2 * b,
    hub = { x: at.x, y: at.y - 0.95 * b, z: head + 0.45 * b },
    turn = draw(seed, 91) * 1.5;
  turned(
    sink,
    { ...at, z: 0 },
    [
      [0.52 * b, at.z - 0.7 * b],
      [0.46 * b, head],
      [0.62 * b, head + 0.02],
      [0.62 * b, head + 0.1 * b],
      [0.5 * b, head + 0.62 * b],
      [0.05, head + 1.2 * b],
    ],
    fine > 2 ? 8 : 6,
    look.boards[0],
  );
  rod(
    sink,
    [
      { ...at, z: hub.z },
      { ...hub, y: hub.y - 0.15 * b },
    ],
    0.11 * b,
    0.1 * b,
    6,
    look.iron,
  );
  for (let k = 0; k < 4; k++) {
    const a = turn + (k * Math.PI) / 2,
      on = (l: number, side: number, out = 0): Vertex3 => ({ x: hub.x + Math.cos(a) * l * r - Math.sin(a) * side * b, y: hub.y - 0.08 * b - out, z: hub.z + Math.sin(a) * l * r + Math.cos(a) * side * b });
    rod(sink, [on(0, 0), on(1, 0)], 0.055 * b, 0.035 * b, 4, look.timber);
    const cloth = [on(0.28, 0.03, 0.02), on(0.97, 0.03, 0.02), on(0.97, 0.44, 0.1), on(0.28, 0.38, 0.1)];
    sink.face(cloth, look.cloth);
    sink.face([...cloth].reverse(), look.cloth);
    if (fine > 2) {
      rod(sink, [on(0.28, 0.42, 0.1), on(0.97, 0.46, 0.1)], 0.025 * b, 0.025 * b, 4, look.timber);
      for (let j = 0; j < 5; j++) rod(sink, [on(0.28 + j * 0.172, -0.06, 0.03), on(0.28 + j * 0.172, 0.46, 0.12)], 0.022 * b, 0.022 * b, 4, look.timber);
    }
  }
}
