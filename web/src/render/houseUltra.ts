/** What Ultra adds to a house one stands before: the things left at its door, and the thickness of its roof at the
 * eaves and the verges. Extra stops at the trim of `houseTrim.ts`. */
import type { HouseFront } from './houseFrontKit';
import type { HouseLayout } from './houseTypes';
import type { BuildingVector } from './urbanBuildingGeometry';

type Kit = Pick<HouseFront, 'box' | 'face' | 'beam' | 'wall' | 'seed'>;
type Profile = readonly (readonly [number, number])[];
const wood = 'city3d:wall:wood@6b5440',
  grey = 'city3d:wall:wood@7c7264',
  iron = 'city3d:detail:iron@3b3a39',
  clay = 'city3d:detail:pot@9a6247',
  cane = 'city3d:wall:wattle@8d7550',
  sack = 'city3d:wall:plaster@b3a482',
  bin = 'city3d:detail:iron@4a5350',
  soil = 'city3d:detail:room@1d1a17';

/** A turned body on the ground: radius and height of each ring from the foot up, closed at the top. */
function turned(g: Kit, x: number, y: number, z: number, profile: Profile, material: string, lid: string, sides = 10): void {
  const ring = ([r, up]: readonly [number, number]): BuildingVector[] => Array.from({ length: sides }, (_, i) => [x + r * Math.cos((2 * Math.PI * i) / sides), y + r * Math.sin((2 * Math.PI * i) / sides), z + up]);
  for (let k = 1; k < profile.length; k++) {
    const [low, high] = [ring(profile[k - 1]), ring(profile[k])];
    for (let i = 0; i < sides; i++) g.face([low[i], low[(i + 1) % sides], high[(i + 1) % sides], high[i]], material);
  }
  g.face(ring(profile[profile.length - 1]), lid);
}
const BARREL: Profile = [
  [0.24, 0],
  [0.29, 0.22],
  [0.31, 0.43],
  [0.29, 0.64],
  [0.24, 0.86],
];
const JAR: Profile = [
  [0.11, 0],
  [0.24, 0.2],
  [0.27, 0.38],
  [0.2, 0.56],
  [0.11, 0.64],
  [0.14, 0.7],
];
const BASKET: Profile = [
  [0.17, 0],
  [0.25, 0.3],
  [0.24, 0.34],
];
const SACK: Profile = [
  [0.24, 0],
  [0.27, 0.2],
  [0.23, 0.48],
  [0.08, 0.62],
  [0.11, 0.7],
];
const POT: Profile = [
  [0.13, 0],
  [0.2, 0.32],
  [0.22, 0.36],
];

/** One thing at the foot of a wall, `wide` along it: where it starts, how far out the wall is, the ground there. */
interface Thing {
  wide: number;
  put(g: Kit, x: number, y: number, z: number, seed: number): void;
}
const row = (profile: Profile, r: number, n: number, material: string, lid: string): Thing => ({
  wide: 2 * r * n + 0.06 * (n - 1),
  put: (g, x, y, z, seed) => {
    for (let i = 0; i < n; i++) {
      const k = 1 - 0.07 * ((seed >>> (2 * i)) & 3);
      turned(
        g,
        x + r + i * (2 * r + 0.06),
        y + r + 0.05 + 0.03 * ((seed >>> i) & 1),
        z,
        profile.map(([a, b]) => [a * k, b * k] as const),
        material,
        lid,
      );
    }
  },
});
const THINGS: Record<string, Thing> = {
  barrels: row(BARREL, 0.31, 2, wood, grey),
  barrel: row(BARREL, 0.31, 1, grey, wood),
  jars: row(JAR, 0.27, 3, clay, soil),
  jar: row(JAR, 0.27, 1, clay, soil),
  baskets: row(BASKET, 0.25, 2, cane, soil),
  sacks: row(SACK, 0.27, 2, sack, sack),
  pots: row(POT, 0.22, 2, clay, soil),
  crates: {
    wide: 1.1,
    put: (g, x, y, z, seed) => {
      for (const [at, up] of (seed & 1
        ? [
            [0, 0],
            [0.56, 0],
            [0.24, 0.36],
          ]
        : [
            [0, 0],
            [0.56, 0],
          ]) as [number, number][]) {
        for (const h of [0, 0.12, 0.24]) g.box(x + at, x + at + 0.5, y + 0.05, y + 0.45, z + up + h, z + up + h + 0.1, grey);
        for (const s of [0.02, 0.43]) g.box(x + at + s, x + at + s + 0.05, y + 0.04, y + 0.46, z + up, z + up + 0.345, wood);
      }
    },
  },
  firewood: {
    wide: 1.5,
    put: (g, x, y, z, seed) => {
      for (let k = 0; k < 5; k++)
        for (let i = 0; i < 10 - (k % 2); i++) {
          const at = x + 0.08 + (k % 2) * 0.07 + i * 0.145,
            up = z + 0.07 + k * 0.125,
            out = 0.42 + 0.05 * ((seed >>> ((i + 3 * k) % 20)) & 1);
          g.beam([at, y + 0.04, up], [at, y + out, up], 0.115 + 0.015 * ((i * 7 + k) % 3), (i + k) % 3 ? wood : grey);
        }
    },
  },
  bench: {
    wide: 1.4,
    put: (g, x, y, z) => {
      g.box(x, x + 1.4, y + 0.06, y + 0.38, z + 0.42, z + 0.47, grey);
      for (const s of [0.12, 1.2]) g.box(x + s, x + s + 0.08, y + 0.1, y + 0.34, z, z + 0.42, grey);
    },
  },
  bins: {
    wide: 1.3,
    put: (g, x, y, z) => {
      for (const s of [0, 0.68]) {
        g.box(x + s, x + s + 0.58, y + 0.08, y + 0.72, z + 0.07, z + 0.98, bin);
        g.box(x + s - 0.02, x + s + 0.6, y + 0.05, y + 0.76, z + 0.98, z + 1.05, iron);
        for (const w of [0.05, 0.45]) g.box(x + s + w, x + s + w + 0.07, y + 0.1, y + 0.3, z, z + 0.17, iron);
      }
    },
  },
};
const TRADES: Readonly<Record<string, readonly string[]>> = {
  potter: ['jars', 'jar', 'baskets'],
  merchant: ['sacks', 'crates'],
  shopkeeper: ['crates', 'baskets', 'sacks'],
  fisher: ['baskets', 'barrel'],
  dyer: ['jars', 'baskets'],
  weaver: ['baskets', 'sacks'],
  smith: ['firewood', 'barrel'],
};
/** What stands at a door, by the trade behind it and by the country: barrels where there are coopers, jars elsewhere. */
function kept(h: HouseLayout): readonly string[] {
  if (h.style.joinery === 'panelled' || h.style.joinery === 'flush') return ['bins', 'pots', 'pots'];
  const south = !!h.style.filling,
    own = (TRADES[h.record.who] ?? []).filter(name => !south || !name.startsWith('barrel'));
  return [...own, ...(south ? ['jar', 'jars', 'baskets', 'bench'] : ['barrel', 'firewood', 'bench', 'pots'])];
}

/** The things along the foot of a street wall, in front of nothing that opens. */
export function threshold(g: Kit, h: HouseLayout): void {
  const { record, openings, width, insets } = h;
  if (record.walk || h.style.bench || (g.seed >>> 11) % 8 === 0) return;
  const falls = record.falls ?? [0, 0],
    foot = -(insets[0] ?? 0) + 0.02,
    names = kept(h),
    // All of it but the bins is lower than the sill of a window.
    shut = openings.filter(o => o.floor === 0 && o.bottom < (names.includes('bins') ? 1.1 : 0.95)).sort((a, b) => a.x - b.x),
    gaps: [number, number][] = [];
  let x = -width / 2 + 0.25;
  for (const o of [...shut, undefined]) {
    const end = o ? o.x - o.width / 2 - 0.35 : width / 2 - 0.25;
    if (end - x > 0.5) gaps.push([x, end]);
    if (o) x = o.x + o.width / 2 + 0.35;
  }
  gaps.forEach(([from, to], i) => {
    const seed = Math.imul(g.seed ^ (i * 7919 + 13), 2654435761) >>> 0;
    if (i && seed % 3 === 0) return;
    const thing = THINGS[names[(seed >>> 5) % names.length]];
    if (thing.wide > to - from) return;
    // Against the end of the gap nearest to a door.
    const at = (seed >>> 9) % 2 ? from : to - thing.wide,
      fall = (s: number): number => falls[0] + (falls[1] - falls[0]) * Math.max(0, Math.min(1, s / width + 0.5));
    if (Math.abs(fall(at) - fall(at + thing.wide)) < 0.12) thing.put(g, at, foot, -Math.max(fall(at), fall(at + thing.wide)), seed);
  });
}

/** Glazing bars and sashes as bodies inside the frame of a window: a second frame behind the first, and a bar across each light. Only as high as one sees them from the street. */
export function sashes(g: Pick<Kit, 'box'>, l: number, r: number, low: number, high: number, glass: number, lights: number, floor: number, frame: string): void {
  if (floor > 3) return;
  const wide = (r - l) / lights;
  for (let k = 0; k < lights; k++) {
    const [a, b] = [l + k * wide + 0.045, l + (k + 1) * wide - 0.045];
    if (b - a < 0.2) continue;
    for (const [x0, x1, z0, z1] of [
      [a, a + 0.04, low + 0.05, high - 0.05],
      [b - 0.04, b, low + 0.05, high - 0.05],
      [a, b, low + 0.05, low + 0.11],
      [a, b, high - 0.09, high - 0.05],
    ])
      g.box(x0, x1, glass, glass + 0.03, z0, z1, frame);
    for (let n = Math.max(1, Math.round((high - low) / 0.5)), i = 1; i < n; i++) g.box(a + 0.04, b - 0.04, glass, glass + 0.022, low + (i * (high - low)) / n - 0.011, low + (i * (high - low)) / n + 0.011, frame);
  }
}

/** The ends of the lowest tiles in a row, or the thickness of a thatch, along the eave from `a` to `b`. `out`: the way it looks.
 * `slope`: rise of the roof over a metre. */
export function eaveEnds(a: BuildingVector, b: BuildingVector, out: readonly [number, number], slope: number, cover: string, put: (material: string, normal: BuildingVector, points: BuildingVector[]) => void): void {
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]),
    [ux, uy] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long],
    at = (s: number, d: number, z: number): BuildingVector => [a[0] + ux * s + out[0] * d, a[1] + uy * s + out[1] * d, a[2] + z];
  if (/:(thatch|reed|palm|turf)/.test(cover)) {
    put(cover, [out[0], out[1], 0], [at(0, 0.02, 0.01), at(long, 0.02, 0.01), at(long, -0.05, -0.22), at(0, -0.05, -0.22)]);
    put(cover, [0, 0, -1], [at(0, -0.05, -0.22), at(long, -0.05, -0.22), at(long, -0.4, slope * -0.05 - 0.1), at(0, -0.4, slope * -0.05 - 0.1)]);
    return;
  }
  if (!cover.includes(':tile')) return;
  const count = Math.min(60, Math.round(long / 0.27)),
    step = long / count,
    r = step * 0.36,
    lift = Math.hypot(1, slope);
  // Each cover tile: three pans of a barrel lying on the slope, and its open end.
  const arc = [-1, -0.5, 0.5, 1].map(u => [u * r, u === -1 || u === 1 ? 0.012 : 0.07] as const);
  for (let i = 0; i < count; i++) {
    const s = (i + 0.5) * step,
      front = arc.map(([u, z]) => at(s + u, 0.05, z - 0.05 * slope)),
      back = arc.map(([u, z]) => at(s + u, -0.34, z + 0.34 * slope));
    for (let k = 1; k < 4; k++) {
      const tilt = k - 2;
      put(cover, tilt ? [ux * tilt * 0.8, uy * tilt * 0.8, 0.6] : [(out[0] * slope) / lift, (out[1] * slope) / lift, 1 / lift], [front[k - 1], front[k], back[k], back[k - 1]]);
    }
    put(cover, [out[0], out[1], 0], [...front].reverse());
  }
}

/** The edge of a roof over a gable, from `a` up to `b`: its thickness, and a row of tiles bedded on it. `out`: the way the gable looks. */
export function verge(a: BuildingVector, b: BuildingVector, out: readonly [number, number], cover: string, put: (material: string, normal: BuildingVector, points: BuildingVector[]) => void): void {
  const thick = /:(thatch|reed|palm|turf)/.test(cover) ? 0.24 : 0.07,
    up = cover.includes(':tile') ? 0.07 : 0.02,
    at = (p: BuildingVector, d: number, z: number): BuildingVector => [p[0] + out[0] * d, p[1] + out[1] * d, p[2] + z];
  put(cover, [out[0], out[1], 0], [at(a, 0.03, up), at(b, 0.03, up), at(b, 0.03, -thick), at(a, 0.03, -thick)]);
  put(cover, [0, 0, 1], [at(a, 0.03, up), at(b, 0.03, up), at(b, -0.16, up), at(a, -0.16, up)]);
  put(cover, [-out[0], -out[1], 0], [at(a, -0.16, up), at(b, -0.16, up), at(b, -0.16, 0), at(a, -0.16, 0)]);
}
