/** The balconies of a documented house and the door of its garage, seen close up. Where they stand is the layout's (`houseTypes.ts`). */
import { HIGH_FLOOR, planeOf } from './houseTypeWindow';
import type { HouseFront } from './houseFrontKit';
import type { HouseLayout } from './houseTypes';

type Kit = Pick<HouseFront, 'box' | 'face' | 'wall' | 'seed'>;
const concrete = 'city3d:wall:ashlar@b9b3a8',
  iron = 'city3d:detail:iron@3b3a39',
  glass = 'city3d:detail:glazing@8fa3a3',
  metal = 'city3d:detail:sash@a9aaa4';
/** Height of a rail (m), and from one post of it to the next from afar. */
const HIGH = 1,
  POSTS = 0.9;

/** The floor of each balcony and what closes it. `rich`: with every bar or baluster of a low house. */
export function balconies(g: Kit, h: HouseLayout, rich: boolean): void {
  const rail = h.style.balcony?.rail,
    bars = rich && h.record.floors <= 7;
  for (const { floor, from, to, deep } of h.balconies) {
    const z = h.levels[floor],
      d = -(h.insets[floor] ?? 0),
      out = d + deep;
    g.box(from, to, d, out, z - 0.16, z, rail === 'wall' ? g.wall : concrete);
    if (rail === 'wall') {
      g.box(from, to, out - 0.1, out, z, z + HIGH, g.wall);
      for (const x of [from, to - 0.1]) g.box(x, x + 0.1, d, out - 0.1, z, z + HIGH, g.wall);
      continue;
    }
    const stone = rail === 'stone',
      matter = stone ? concrete : rail === 'glass' ? metal : iron,
      thick = stone ? 0.14 : 0.045,
      head = stone ? 0.12 : 0.045;
    // From the street, a balcony high on a tower is its floor and one line of rail.
    if (floor > HIGH_FLOOR) {
      if (rail === 'glass') g.box(from, to, out - 0.03, out, z + 0.06, z + HIGH, glass);
      else g.box(from, to, out - thick, out, z + HIGH - 0.09, z + HIGH, matter);
      continue;
    }
    // The handrail, on the front and both ends.
    g.box(from, to, out - thick, out, z + HIGH - head, z + HIGH, matter);
    for (const x of [from, to - thick]) g.box(x, x + thick, d, out - thick, z + HIGH - head, z + HIGH, matter);
    if (rail === 'glass') g.box(from + 0.03, to - 0.03, out - 0.03, out - 0.015, z + 0.06, z + HIGH - 0.05, glass);
    const every = rail === 'glass' ? 1.4 : bars ? (stone ? 0.24 : 0.14) : POSTS,
      wide = stone ? 0.1 : rail === 'glass' || !bars ? 0.04 : 0.018,
      n = Math.max(1, Math.round((to - from - thick) / every));
    for (let i = 0; i <= n; i++) {
      const x = from + thick / 2 + (i / n) * (to - from - thick);
      g.box(x - wide / 2, x + wide / 2, out - thick / 2 - wide / 2, out - thick / 2 + wide / 2, z, z + HIGH - head, matter);
    }
    if (!bars && !stone && rail !== 'glass') for (const t of [0.15, 0.55]) g.box(from, to, out - 0.035, out - 0.01, z + t, z + t + 0.03, matter);
  }
}
/** The ribs of a garage door that lifts. */
export function garage(g: Kit, h: HouseLayout, depth: number): void {
  for (const o of h.openings) {
    if (!o.garage) continue;
    const d = planeOf(o, h) - depth,
      [l, r] = [o.x - o.width / 2, o.x + o.width / 2];
    g.box(l, r, d, d + 0.03, 0, o.top, metal);
    for (let k = 0; k < 4; k++) g.box(l + 0.05, r - 0.05, d + 0.03, d + 0.05, ((k + 0.08) / 4) * o.top, ((k + 0.92) / 4) * o.top, metal);
  }
}
