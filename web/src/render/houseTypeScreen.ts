/** Windows and doors of the houses that never had glass in lead between dressed stones: what closes them, what goes round them, the
 * slab that shades them and the bench at the door. All of it is told by the type (`FrontStyle.filling`, `surround`, `hood`, `bench`). */
import type { HouseFront } from './houseFrontKit';
import type { BuildingVector } from './urbanBuildingGeometry';
import { arched, spring } from './houseTypeWall';
import { planeOf } from './houseTypeWindow';
import type { FrontStyle, HouseLayout, Opening } from './houseTypes';

type Kit = Pick<HouseFront, 'box' | 'face' | 'wall' | 'seed'>;
const iron = 'city3d:detail:iron@3b3a39',
  paper = 'city3d:wall:plaster@ddd5c0',
  dark = 'city3d:detail:room@1d1a17';
const WOODS = ['5a4330', '4c382a', '6b523a', '755f47'].map(c => 'city3d:wall:wood@' + c);
/** The wood of a house: all its joinery is of one. */
export const woodOf = (seed: number): string => WOODS[(seed >>> 6) % WOODS.length];

/** The bars of a filling in a light `wide` by `tall`: from and to across it, then up it. */
export function grid(filling: NonNullable<FrontStyle['filling']>, wide: number, tall: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = [],
    [across, up, thick] = filling === 'bars' ? [0.13, 0.55, 0.022] : filling === 'screen' ? [0.17, 0.34, 0.024] : [0.14, 0.14, 0.04];
  if (filling === 'open' || filling === 'leaves') return out;
  for (let n = Math.max(2, Math.round(wide / across)), i = 1; i < n; i++) out.push([(i * wide) / n - thick / 2, (i * wide) / n + thick / 2, 0, tall]);
  for (let n = Math.max(1, Math.round(tall / up)), i = 1; i < n; i++) out.push([0, wide, (i * tall) / n - thick / 2, (i * tall) / n + thick / 2]);
  return out;
}

/** What closes a window, at the back of its reveal. `full`: its bars as bodies. */
export function screen(g: Kit, h: HouseLayout, o: Opening, i: number, depth: number, full = false): void {
  const filling = h.style.filling ?? 'open',
    wood = woodOf(g.seed),
    face = planeOf(o, h),
    y = face - depth,
    l = o.x - o.width / 2,
    r = o.x + o.width / 2,
    top = arched(o, h) ? spring(o) : o.top,
    flat = (x0: number, x1: number, z0: number, z1: number, out: number, material: string) =>
      g.face(
        [
          [x1, y + out, z0],
          [x0, y + out, z0],
          [x0, y + out, z1],
          [x1, y + out, z1],
        ],
        material,
      );
  if (filling === 'open' && !o.closed) return;
  if (filling === 'leaves' || o.closed) {
    // Two board leaves: both shut, or one folded back into the room.
    const shut = o.closed ? 3 : [1, 2, 3, 1][(g.seed + i * 5) % 4];
    for (const [bit, x0, x1] of [
      [1, l, o.x - 0.006],
      [2, o.x + 0.006, r],
    ])
      if (shut & bit) {
        g.box(x0, x1, y, y + 0.035, o.bottom, top, wood);
        for (const t of [0.14, 0.86]) flat(x0 + 0.03, x1 - 0.03, o.bottom + t * (top - o.bottom) - 0.035, o.bottom + t * (top - o.bottom) + 0.035, 0.04, dark);
      }
    return;
  }
  if (filling === 'screen') flat(l, r, o.bottom, top, 0.02, paper);
  // A lattice in a masonry wall without any wood round it is cut in stone or cast in plaster.
  const bar = filling === 'bars' ? (h.style.surround === 'plain' ? iron : wood) : h.style.surround === 'plain' && filling === 'lattice' ? g.wall : wood;
  for (const [x0, x1, z0, z1] of grid(filling, o.width, top - o.bottom)) {
    if (full) g.box(l + x0, l + x1, y + 0.01, y + 0.045, o.bottom + z0, o.bottom + z1, bar);
    else flat(l + x0, l + x1, o.bottom + z0, o.bottom + z1, 0.035, bar);
  }
}

/** What goes round an opening, and the slab over it. */
export function surround(g: Kit, h: HouseLayout, o: Opening, depth: number): void {
  const { surround: way, hood } = h.style,
    d = planeOf(o, h),
    wood = woodOf(g.seed),
    l = o.x - o.width / 2,
    r = o.x + o.width / 2,
    round = arched(o, h),
    window = o.kind === 'window';
  if (way !== 'plain' && !round) {
    const rich = way === 'carved',
      side = rich ? 0.13 : 0.07,
      out = rich ? 0.07 : 0.035,
      reach = rich ? 0.3 : 0.12;
    for (const x of [l - side, r]) g.box(x, x + side, d - (window ? depth : 0), d + out, window ? o.bottom : 0, o.top, wood);
    // The lintel runs on into the wall on both sides; over a carved frame, a second one stands out farther.
    g.box(l - reach, r + reach, d - 0.02, d + out + 0.01, o.top, o.top + (rich ? 0.16 : 0.11), wood);
    if (rich) g.box(l - reach - 0.06, r + reach + 0.06, d - 0.02, d + 0.14, o.top + 0.16, o.top + 0.22, wood);
    if (window) g.box(l - reach * 0.7, r + reach * 0.7, d - depth, d + out + 0.02, o.bottom - 0.08, o.bottom, wood);
  }
  if (!hood || (window && o.floor < 1) || o.floor >= h.record.floors || (!window && o.kind !== 'door')) return;
  const z = o.top + (round ? 0.1 : 0.26),
    [a, b] = [l - 0.2, r + 0.2],
    plate: BuildingVector[] = [
      [a, d + hood, z - 0.1],
      [b, d + hood, z - 0.1],
      [b, d, z + 0.06],
      [a, d, z + 0.06],
    ];
  g.face([...plate].reverse(), g.wall);
  g.face(
    plate.map(([x, y, h]): BuildingVector => [x, y, h - 0.06]),
    g.wall,
  );
  g.box(a, b, d + hood - 0.02, d + hood, z - 0.16, z - 0.1, g.wall);
  for (const x of [a + 0.08, b - 0.2]) g.box(x, x + 0.12, d, d + hood * 0.6, z - 0.26, z - 0.1, g.wall);
}

/** The bench of masonry along the foot of the street wall, on both sides of the door, where nothing opens to the ground. */
export function bench(g: Kit, h: HouseLayout): void {
  const deep = h.style.bench;
  if (!deep || h.record.walk || h.side || Math.max(...(h.record.falls ?? [0, 0])) > 0.25) return;
  const foot = -(h.insets[0] ?? 0),
    half = h.width / 2;
  for (const door of h.openings.filter(o => o.kind === 'door' || o.kind === 'portal'))
    for (const way of [-1, 1]) {
      const from = door.x + way * (door.width / 2 + 0.3);
      let long = Math.min(2.4, half - 0.1 - way * from);
      for (const o of h.openings) if (o !== door && o.floor === 0 && o.bottom < 0.5 && way * (o.x - from) > 0) long = Math.min(long, way * (o.x - from) - o.width / 2 - 0.15);
      if (long > 0.6) g.box(Math.min(from, from + way * long), Math.max(from, from + way * long), foot, foot + deep, -0.3, 0.46, g.wall);
    }
}
