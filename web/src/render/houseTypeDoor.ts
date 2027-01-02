/** What one meets at street level of a documented house: its door, its carriage gate, the steps up to them where the street falls
 * away, and the sign of its trade. */
import type { HouseFront } from './houseFrontKit';
import type { BuildingVector } from './urbanBuildingGeometry';
import { arched, spring } from './houseTypeWall';
import { planeOf } from './houseTypeWindow';
import type { HouseLayout, Opening } from './houseTypes';

type Kit = Pick<HouseFront, 'box' | 'face' | 'beam' | 'post' | 'wall' | 'seed'>;
const pane = 'city3d:detail:glass@69817e',
  oak = 'city3d:wall:wood@4f3b2b',
  stone = 'city3d:wall:ashlar@c3b596',
  lead = 'city3d:detail:iron@3b3a39',
  board = 'city3d:wall:wood@6b5038',
  seamed = 'city3d:detail:room@2a211a';

/** An open shop front: posts under a lintel over a low bench, the boards that close it at night slid to one end, and in some shops a
 * part of the front still shut. */
export function shopBoards(g: Kit, h: HouseLayout, o: Opening, depth: number): void {
  const face = planeOf(o, h),
    back = face - depth,
    l = o.x - o.width / 2,
    r = o.x + o.width / 2,
    bays = Math.max(1, Math.round(o.width / 1.8)),
    // Boards a hand and a half wide, each in the groove of the sill.
    plank = 0.24,
    shut = Math.round((o.width * [0, 0.15, 0.3][(g.seed >>> 5) % 3]) / plank),
    left = (g.seed >>> 9) % 2 === 0;
  g.box(l - 0.08, r + 0.08, back, face + 0.3, o.bottom - 0.07, o.bottom, oak);
  for (let x = l + 0.25; x < r; x += Math.max(0.8, o.width / 3)) g.box(x, x + 0.07, face + 0.2, face + 0.27, 0, o.bottom - 0.07, oak);
  g.box(l - 0.1, r + 0.1, back, face + 0.05, o.top, o.top + 0.2, oak);
  for (let i = 0; i <= bays; i++) {
    const x = l + (i / bays) * (o.width - 0.13);
    g.box(x, x + 0.13, back, face + 0.03, o.bottom, o.top, oak);
  }
  for (let i = 0; i < shut; i++) {
    const x = left ? l + 0.13 + i * plank : r - 0.13 - (i + 1) * plank;
    g.box(x + 0.006, x + plank - 0.006, back + 0.01, back + 0.035, o.bottom, o.top, board);
  }
  // The others stand one behind the other against the post at the far end.
  const pile = left ? r - 0.13 - plank : l + 0.13;
  for (let i = 0; i < 4; i++) g.box(pile + 0.02 * i, pile + plank - 0.02, back + 0.01 + i * 0.03, back + 0.033 + i * 0.03, o.bottom, o.top - 0.04 * i, board);
}

/** Faded colours of painted shop joinery. */
const PAINTS = ['3f4a45', '5a4038', '4b5258', '6a6250', '3d3f42', '5c5f4d'];
/** A glazed shop of the last two centuries: a panel under the glass, the board of its name over it, pilasters on the older ones, and
 * a blind rolled out over one in three. */
export function shopfront(g: Kit, h: HouseLayout, o: Opening, depth: number): void {
  const face = planeOf(o, h),
    l = o.x - o.width / 2,
    r = o.x + o.width / 2,
    old = h.style.joinery === 'panelled',
    draw = (g.seed ^ Math.round(o.x * 97)) >>> 0,
    paint = `city3d:detail:shutter@${PAINTS[draw % PAINTS.length]}`,
    name = Math.min(o.top + 0.45, h.levels[1] - 0.12);
  g.box(l - 0.12, r + 0.12, face, face + 0.07, 0, o.bottom, paint);
  if (name > o.top + 0.15) g.box(l - 0.12, r + 0.12, face, face + 0.1, o.top, name, paint);
  if (old) {
    for (const x of [l - 0.16, r]) g.box(x, x + 0.16, face, face + 0.12, 0, name, paint);
    g.box(l - 0.22, r + 0.22, face, face + 0.2, name, name + 0.07, paint);
  } else for (const x of [l - 0.06, r]) g.box(x, x + 0.06, face, face + 0.05, o.bottom, o.top, paint);
  // Sheets of glass as large as their time made them, under a row of small lights in the older ones.
  const glass = face - depth,
    sheets = Math.max(1, Math.round(o.width / (old ? 1.1 : 1.9)));
  for (let k = 0; k <= sheets; k++) {
    const x = l + 0.025 + (k / sheets) * (o.width - 0.05);
    g.box(x - 0.025, x + 0.025, glass, glass + 0.05, o.bottom, o.top, paint);
  }
  for (const z of old && o.top - o.bottom > 1.2 ? [o.bottom + 0.025, o.top - 0.42, o.top - 0.025] : [o.bottom + 0.025, o.top - 0.025]) g.box(l, r, glass, glass + 0.045, z - 0.025, z + 0.025, paint);
  if ((draw >>> 4) % 3 || h.record.walk) return;
  const low = o.top - 0.15,
    cloth = `city3d:detail:shutter@${['a39a84', '7c6a58', '6c7568'][(draw >>> 7) % 3]}`,
    corners: [number, number, number][] = [
      [l - 0.1, face + 1.1, low],
      [r + 0.1, face + 1.1, low],
      [r + 0.1, face + 0.1, name],
      [l - 0.1, face + 0.1, name],
    ];
  g.face([...corners].reverse(), cloth);
  g.face(corners, cloth);
  g.box(l - 0.1, r + 0.1, face + 1.07, face + 1.11, low - 0.2, low, cloth);
}

/** A street door by the means of the house: planks on ledges behind strap hinges, or panels, with a small light over the better ones. */
export function doorLeaf(g: Kit, h: HouseLayout, o: Opening, depth: number, paint: string, full = false): void {
  const means = h.record.means ?? 0.5,
    y = planeOf(o, h) - depth + 0.015,
    top = arched(o, h) ? spring(o) : o.top,
    gate = o.kind === 'passage',
    light = !gate && top > 1.95 && means > 0.55 && h.style.joinery !== 'leaves',
    head = light ? top - 0.34 : top - 0.05,
    l = o.x - o.width / 2,
    r = o.x + o.width / 2,
    frame = h.style.arch ? stone : oak,
    flat = (x0: number, x1: number, z0: number, z1: number, out: number, material: string) =>
      full && out > 0.013
        ? g.box(x0, x1, y, y + 0.012 + (out - 0.012) * 4, z0, z1, material)
        : g.face(
            [
              [x1, y + out, z0],
              [x0, y + out, z0],
              [x0, y + out, z1],
              [x1, y + out, z1],
            ],
            material,
          );
  for (const [x0, x1] of [
    [l, l + 0.07],
    [r - 0.07, r],
  ])
    g.box(x0, x1, y, y + 0.06, 0, top, frame);
  g.box(l + 0.07, r - 0.07, y, y + 0.06, head, head + 0.06, frame);
  flat(l + 0.07, r - 0.07, 0.02, head, 0.012, paint);
  const wide = o.width - 0.14,
    leaves = wide > (h.style.joinery === 'leaves' ? 0.6 : 1.35) ? 2 : 1;
  for (let k = 0; k < leaves; k++) {
    const x0 = l + 0.07 + (k * wide) / leaves,
      x1 = x0 + wide / leaves;
    if (!gate && h.style.joinery === 'flush') {
      // A flush leaf with a tall light beside its handle.
      const a = (k + (g.seed >>> 5)) % 2 ? x0 + 0.2 : x1 - 0.36;
      if (head > 1.7) flat(a, a + 0.16, 0.9, head - 0.2, 0.018, pane);
    } else if (!gate && (h.style.joinery || (means > 0.62 && (g.seed >>> 7) % 3))) {
      // Raised panels between dark joints, two by three.
      for (let i = 0; i < 2; i++)
        for (let j = 0; j < 3; j++) {
          const a = x0 + 0.06 + (i * (x1 - x0 - 0.06)) / 2,
            b = a + (x1 - x0 - 0.06) / 2 - 0.06,
            c = 0.14 + (j * (head - 0.18)) / 3,
            d = c + (head - 0.18) / 3 - 0.08;
          flat(a, b, c, d, 0.016, seamed);
          flat(a + 0.025, b - 0.025, c + 0.025, d - 0.025, 0.02, paint);
        }
    } else {
      for (let n = Math.max(3, Math.round((x1 - x0) / 0.17)), i = 1; i < n; i++) flat(x0 + (i * (x1 - x0)) / n - 0.006, x0 + (i * (x1 - x0)) / n + 0.006, 0.03, head, 0.016, seamed);
      // Strap hinges on the side it turns.
      const side = (k + (g.seed >>> 5)) % 2;
      for (const z of [0.2 * head, 0.74 * head]) flat(side ? x1 - 0.62 * (x1 - x0) : x0, side ? x1 : x0 + 0.62 * (x1 - x0), z - 0.03, z + 0.03, 0.022, lead);
    }
    const ring = (k + (g.seed >>> 5)) % 2 ? x0 + 0.11 : x1 - 0.11;
    g.box(ring - 0.035, ring + 0.035, y + 0.016, y + (full ? 0.09 : 0.05), 0.98, 1.08, lead);
  }
  if (gate) {
    // A wicket in one leaf lets people through while the gate stays shut; a post rail keeps wheels off the planks.
    const x0 = l + 0.07 + ((g.seed >>> 6) % 2 ? wide / 2 + 0.14 : 0.1),
      x1 = x0 + Math.min(0.72, wide / 2 - 0.24),
      z1 = Math.min(1.75, head - 0.3);
    for (const [a, b, c, d] of [
      [x0, x0 + 0.02, 0.2, z1],
      [x1 - 0.02, x1, 0.2, z1],
      [x0, x1, z1 - 0.02, z1],
      [x0, x1, 0.2, 0.22],
    ])
      flat(a, b, c, d, 0.02, seamed);
    for (const z of [0.16, head * 0.55]) g.box(l + 0.07, r - 0.07, y + 0.012, y + 0.045, z, z + 0.13, paint);
  }
  if (light) for (const t of [1 / 3, 2 / 3]) flat(l + 0.07 + t * wide - 0.01, l + 0.07 + t * wide + 0.01, head + 0.06, top, 0.01, lead);
}

const RISER = 0.18,
  TREAD = 0.28;
/** The step at a door, and as many under it as the street lies below the floor there: straight down while they keep clear of
 * the way, along the wall from a landing when the fall is higher. */
export function doorsteps(g: Kit, h: HouseLayout, o: Opening): void {
  const falls = h.record.falls ?? [0, 0],
    d = planeOf(o, h),
    fall = (x: number): number => falls[0] + (falls[1] - falls[0]) * Math.max(0, Math.min(1, x / h.width + 0.5)),
    low = fall(o.x),
    l = o.x - o.width / 2 - 0.15,
    r = o.x + o.width / 2 + 0.15,
    count = Math.round(low / RISER),
    // Each block runs down into the ground, which is drawn a little apart from the measured one.
    foot = -low - 0.5;
  if (count < 1) return g.box(l, r, d, d + 0.34, Math.min(foot, -0.3), 0.03, stone);
  if (count <= 4) {
    for (let k = 0; k < count; k++) g.box(l, r, d, d + 0.34 + k * TREAD, foot, -k * (low / (count + 1)), stone);
    return;
  }
  const way = falls[1] > falls[0] ? 1 : -1,
    out = d + 0.95,
    from = way > 0 ? r : l;
  g.box(l, r, d, out, foot, 0, stone);
  for (let k = 1; k <= count; k++) {
    const x = from + way * (k - 1) * TREAD;
    g.box(Math.min(x, x + way * TREAD), Math.max(x, x + way * TREAD), d, out, -Math.max(low, fall(x)) - 0.5, -k * (low / (count + 1)), stone);
  }
}

const CLOTHS = ['8d3b34', '3f5d7d', 'a98a3c', '5d6b43'].map(c => 'city3d:wall:plaster@' + c),
  gilt = 'city3d:wall:plaster@d9bd73';
/** What hangs on the sign of a trade, as bars in a unit square: along the board, then up it. */
const EMBLEMS: Readonly<Record<string, readonly (readonly [number, number, number, number])[]>> = {
  // Scales.
  shopkeeper: [
    [0.46, 0.54, 0.2, 0.85],
    [0.15, 0.85, 0.72, 0.79],
    [0.1, 0.36, 0.38, 0.46],
    [0.64, 0.9, 0.38, 0.46],
    [0.21, 0.25, 0.46, 0.72],
    [0.75, 0.79, 0.46, 0.72],
  ],
  // A ship.
  merchant: [
    [0.15, 0.85, 0.24, 0.38],
    [0.22, 0.78, 0.18, 0.24],
    [0.47, 0.53, 0.38, 0.86],
    [0.28, 0.72, 0.5, 0.78],
  ],
  // A hammer.
  craftsman: [
    [0.45, 0.55, 0.15, 0.62],
    [0.24, 0.76, 0.62, 0.82],
  ],
  // A horseshoe.
  smith: [
    [0.22, 0.36, 0.2, 0.7],
    [0.64, 0.78, 0.2, 0.7],
    [0.28, 0.72, 0.66, 0.82],
  ],
  // A shuttle.
  weaver: [
    [0.12, 0.88, 0.45, 0.55],
    [0.25, 0.75, 0.38, 0.62],
  ],
  // A jug.
  potter: [
    [0.3, 0.62, 0.18, 0.58],
    [0.36, 0.56, 0.58, 0.82],
    [0.62, 0.76, 0.34, 0.4],
    [0.62, 0.76, 0.6, 0.66],
    [0.72, 0.78, 0.38, 0.62],
  ],
  // A fish.
  fisher: [
    [0.2, 0.68, 0.38, 0.62],
    [0.12, 0.2, 0.45, 0.55],
    [0.68, 0.76, 0.46, 0.54],
    [0.76, 0.86, 0.34, 0.66],
  ],
  // A boot.
  tanner: [
    [0.34, 0.56, 0.3, 0.85],
    [0.34, 0.8, 0.18, 0.34],
  ],
};
/** What tells the trade from the street. */
export function sign(g: Kit, h: HouseLayout): void {
  const { who, walk, shop } = h.record,
    half = h.width / 2;
  if (who === 'dyer' && h.levels.length > 2) {
    // Lengths of cloth dry on poles out of the upper windows.
    const z = h.levels[h.record.floors] - 0.35;
    for (let i = 0; i < Math.min(3, h.bays); i++) {
      const x = ((i + 0.5) / Math.min(3, h.bays) - 0.5) * (h.width - 1) + 0.6;
      g.beam([x, 0, z], [x, 1.5, z + 0.1], 0.06, oak);
      const cloth: BuildingVector[] = [
        [x, 0.3, z - 1.7],
        [x, 1.35, z - 1.6],
        [x, 1.35, z + 0.06],
        [x, 0.3, z - 0.02],
      ];
      g.face(cloth, CLOTHS[(g.seed + i) % CLOTHS.length]);
      g.face([...cloth].reverse(), CLOTHS[(g.seed + i) % CLOTHS.length]);
    }
  } else if (shop && !walk && !h.style.filling && g.seed % 3) {
    // Over the shop, on the wall of the first floor; under the eaves of a house without one.
    const z = h.record.floors > 1 ? h.levels[1] + 0.35 : h.levels[1] - 0.6,
      x = (g.seed & 8 ? 1 : -1) * (half - 0.45);
    // The bracket is fixed to the wall of its own floor, and the board hangs from it by two irons.
    g.beam([x, -(h.insets[h.record.floors > 1 ? 1 : 0] ?? 0) - 0.03, z + 0.5], [x, 0.95, z + 0.5], 0.05, lead);
    for (const y of [0.4, 0.8]) g.box(x - 0.008, x + 0.008, y - 0.008, y + 0.008, z + 0.41, z + 0.48, lead);
    g.box(x - 0.02, x + 0.02, 0.3, 0.9, z - 0.15, z + 0.42, oak);
    g.box(x - 0.028, x + 0.028, 0.34, 0.86, z - 0.11, z + 0.38, CLOTHS[g.seed % CLOTHS.length]);
    for (const [a, b, c, d] of EMBLEMS[who] ?? EMBLEMS.craftsman) g.box(x - 0.04, x + 0.04, 0.34 + a * 0.52, 0.34 + b * 0.52, z - 0.11 + c * 0.49, z - 0.11 + d * 0.49, gilt);
  }
}
