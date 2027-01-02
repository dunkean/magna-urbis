/** The plants of the Satellite forest that do not branch as trees do: palms, and the succulents of dry lands. Same output as growSpecies
 * (forest_species.mjs): a stem, straight pieces of wood, sprays. `stems`: the sprays stay where they are put. */
export const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]],
  sub = (a, b) => add(a, b, -1),
  long = a => Math.hypot(a[0], a[1], a[2]),
  unit = a => add([0, 0, 0], a, 1 / Math.max(1e-9, long(a))),
  cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  mix = (a, b, t) => a + (b - a) * t,
  mix3 = (a, b, t) => a.map((v, k) => mix(v, b[k], t)),
  RAD = Math.PI / 180;

function draws(seed) {
  let state = seed >>> 0;
  const rand = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 8; i++) rand();
  return rand;
}

/** A palm: a stem, and fronds that leave its head all round, the young ones upright, the old ones hanging. Each frond bends under its weight, in
 * four pieces that grow smaller: one picture of a spray is one piece. */
export function growPalm(kind, seed) {
  const rand = draws(seed);
  const { height, lean, trunk, fronds } = kind,
    way = 2 * Math.PI * rand(),
    top = trunk.to * height,
    stem = z => [lean * (z / top) ** 1.7 * Math.cos(way) + trunk.bend * Math.sin((3 * z) / top), lean * (z / top) ** 1.7 * Math.sin(way), z],
    head = stem(top),
    sprays = [];
  for (let i = 0; i < fronds.count; i++) {
    const age = (i + 0.5) / fronds.count,
      turn = 2.39996 * i + 0.3 * (rand() - 0.5),
      long1 = fronds.long * (0.86 + 0.2 * rand()) * (age < 0.15 ? 0.6 + 2.6 * age : 1);
    let p = add(head, [0, 0, 1], 0.25 * (1 - age)),
      rise = mix(fronds.rise[0], fronds.rise[1], age ** 0.9) + 14 * (rand() - 0.5);
    for (const share of [0.28, 0.25, 0.21, 0.15, 0.11]) {
      const bend = Math.max(-86, rise) * RAD,
        d = [Math.cos(bend) * Math.cos(turn), Math.cos(bend) * Math.sin(turn), Math.sin(bend)],
        tip = add(p, d, share * long1),
        foot = add(p, d, -0.06 * long1);
      if (sprays.length < 200) sprays.push({ foot, tip, middle: mix3(foot, tip, 0.5) });
      p = tip;
      rise -= fronds.droop * (0.35 + 0.65 * Math.cos(rise * RAD)) * (0.3 + share);
    }
  }
  const reach = Math.max(...sprays.map(s => Math.hypot(s.tip[0], s.tip[1]))),
    full = Math.max(...sprays.map(s => s.tip[2]));
  return { height: full, radius: reach, stems: true, trunk: Array.from({ length: 9 }, (_, i) => ({ p: stem((top * i) / 8), r: (trunk.girth / 2) * mix(1.15, trunk.taper, Math.min(1, i / 2)) })), strips: [], sprays, ends: sprays.length, wood: 0 };
}

/** A column with arms: `rise` shares of the height they leave it at, `out` metres they stand off, `top` shares of the height they end at.
 * No leaves. A last short piece rounds the head of every stem. */
export function growCactus(kind, seed) {
  const rand = draws(seed),
    { height, trunk, arms } = kind,
    thick = trunk.girth / 2,
    strips = [],
    stemTop = trunk.to * height,
    between = ([a, b]) => mix(a, b, rand());
  for (let i = 0; i < arms.count; i++) {
    const turn = 2.39996 * i + 0.9 * rand(),
      // The outer arms of a candelabra leave low and end low: its head is round.
      share = (i + 0.5) / arms.count,
      z = height * (arms.round ? mix(...arms.rise, share) : between(arms.rise)),
      out = arms.round ? arms.out[1] * Math.sqrt(1 - share) + 0.15 : between(arms.out),
      top = height * (arms.round ? arms.top[0] + (arms.top[1] - arms.top[0]) * Math.sqrt(1 - (1 - share) ** 1.6) - 0.08 * rand() : Math.max(between(arms.top), z / height + 0.14)),
      r = thick * arms.girth * (0.9 + 0.2 * rand()),
      put = (reach, h) => [reach * Math.cos(turn), reach * Math.sin(turn), h],
      line = [put(0, z), put(0.72 * out, z + 0.1 * out), put(out, z + 0.55 * out), put(1.04 * out, Math.max(z + 0.9 * out, top - 1.2 * r)), put(1.04 * out, Math.max(z + 0.9 * out, top - 1.2 * r) + 1.2 * r)],
      wide = [0.8 * r, 0.9 * r, r, 0.95 * r, 0.45 * r];
    // Few arms: room for one more piece each, for a rounder head.
    if (!arms.round) {
      line.push(add(line[4], [0, 0, 1], 0.35 * r));
      wide.splice(4, 1, 0.74 * r, 0.3 * r);
    }
    for (let k = 0; k < line.length - 1 && strips.length < 104; k++) strips.push({ a: line[k], b: line[k + 1], ra: wide[k], rb: wide[k + 1] });
  }
  const radius = Math.max(...strips.flatMap(s => [s.a, s.b]).map(p => Math.hypot(p[0], p[1]))) + thick;
  return { height, radius, stems: true, trunk: Array.from({ length: 9 }, (_, i) => ({ p: [0, 0, i < 8 ? (stemTop * i * 0.97) / 7 : stemTop], r: thick * [0.82, 0.92, 1, 1, 1, 1, 0.96, 0.85, 0.35][i] })), strips, sprays: [], ends: 0, wood: strips.length };
}

/** A prickly pear: flat pads, each growing from the rim of another. One spray is one pad. */
export function growPrickly(kind, seed) {
  const rand = draws(seed),
    { pads, height } = kind,
    sprays = [];
  // All the feet grow together, one row of pads after the other.
  let row = Array.from({ length: pads.feet }, (_, i) => {
    const turn = (2 * Math.PI * (i + 0.6 * rand())) / pads.feet,
      d = [Math.cos(turn), Math.sin(turn), 0];
    return { foot: d.map(v => 0.08 * v), d: unit(add(d, [0, 0, 1], 1.3)), size: pads.long };
  });
  for (let high = 0; high <= pads.high; high++) {
    const next = [];
    for (const { foot, d, size } of row) {
      const tip = add(foot, d, size);
      if (tip[2] > height || sprays.length >= 170) continue;
      sprays.push({ foot, tip, middle: mix3(foot, tip, 0.5) });
      for (let i = 0, n = 1 + (rand() < 0.75 ? 1 : 0) + (rand() < pads.fork ? 1 : 0); i < n; i++) {
        const turn = 2 * Math.PI * rand();
        next.push({ foot: add(foot, d, size * (0.82 + 0.1 * rand())), d: unit(add(add(d, [Math.cos(turn), Math.sin(turn), 0], 0.35 + 0.6 * rand()), [0, 0, 1], 0.25)), size: pads.long * (0.75 + 0.45 * rand()) });
      }
    }
    row = next;
  }
  const radius = Math.max(...sprays.flatMap(s => [s.foot, s.tip]).map(p => Math.hypot(p[0], p[1]))),
    full = Math.max(...sprays.map(s => s.tip[2]));
  return { height: full, radius, stems: true, trunk: Array.from({ length: 9 }, (_, i) => ({ p: [0, 0, 0.07 * i], r: kind.trunk.girth / 2 })), strips: [], sprays, ends: sprays.length, wood: 0 };
}
