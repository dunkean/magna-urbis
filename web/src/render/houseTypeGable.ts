/** The gables of a documented house: the frame of a timber one, and the blind niches of a brick one. */
import type { HouseFront } from './houseFrontKit';
import { arcade } from './houseTypeWall';
import type { HouseLayout } from './houseTypes';

type Kit = Pick<HouseFront, 'box' | 'face' | 'post' | 'wall' | 'cover'>;
const oak = 'city3d:wall:wood@4f3b2b';

/** The framed gable: a tie beam, a rail under each floor of the roof, and posts between them that leave its windows free. */
export function gable(g: Kit, h: HouseLayout, eave: number, rise: number): void {
  const half = h.width / 2,
    high = h.style.loft ?? 2.2,
    studs = h.style.studs ?? 1.1,
    windows = h.openings.filter(o => o.floor >= h.record.floors),
    reach = (z: number) => half * (1 - (z - eave) / rise);
  const rails = [eave, ...Array.from({ length: 4 }, (_, k) => eave + (k + 1) * high).filter(z => z < eave + rise - 0.7)];
  rails.forEach((z, k) => {
    g.box(-reach(z + 0.18), reach(z + 0.18), 0, 0.06, z, z + 0.18, oak);
    const above = rails[k + 1] ?? eave + rise,
      row = windows.filter(o => o.bottom > z && o.bottom < above),
      foot = z + 0.18;
    for (const o of row) for (const [low, top] of [[o.bottom - 0.16, o.bottom - 0.04]]) g.box(-reach(top), reach(top), 0, 0.055, low, top, oak);
    const marks = new Set(row.flatMap(o => [o.x - o.width / 2 - 0.09, o.x + o.width / 2 + 0.09]));
    for (let x = 0; x < half; x += studs) for (const side of x ? [-1, 1] : [1]) if (![...marks].some(m => Math.abs(m - side * x) < 0.3)) marks.add(side * x);
    for (const x of marks) {
      const top = Math.min(above, eave + rise * (1 - (Math.abs(x) + 0.07) / half)),
        cut = row.find(o => Math.abs(o.x - x) < o.width / 2 + 0.05);
      const stop = cut ? cut.bottom - 0.16 : top;
      if (stop > foot + 0.15) g.box(x - 0.07, x + 0.07, 0, 0.055, foot, stop, oak);
      if (cut && top > cut.top + 0.2) g.box(x - 0.07, x + 0.07, 0, 0.055, cut.top + 0.06, top, oak);
    }
  });
}

/** Blind niches of a brick gable: pilasters from the first floor to the steps, joined by round heads. */
export function niches(g: Kit, h: HouseLayout, eave: number): void {
  const rise = h.record.rise!,
    half = h.width / 2,
    low = h.levels[1] + 0.12,
    steps = Math.max(4, Math.min(7, Math.round(rise / 1.25))),
    count = 2 * Math.round(h.bays / 2) + 1,
    span = h.width / count,
    pier = 0.3;
  // The top of the stepped wall over a point of the front.
  const top = (x: number) => eave + (rise * Math.min(steps, Math.floor((1 - Math.abs(x) / half) * steps) + 1)) / steps;
  for (let i = 0; i < count; i++) {
    const l = -half + i * span,
      r = l + span,
      head = Math.min(top(l + 0.05), top(r - 0.05)) - 0.15,
      w = (span - pier) / 2;
    for (const [x0, x1] of [
      [l, l + pier / 2],
      [r - pier / 2, r],
    ])
      g.box(x0, x1, 0.05, 0.17, low, head, g.wall);
    if (head - w - 0.4 > low) arcade(g, l + pier / 2, r - pier / 2, 0.06, 0.17, head - w - 0.3, head, g.wall);
    // The pilasters rise over the steps and end in a small cap.
    if (i) {
      const z = Math.max(top(l - 0.05), top(l + 0.05)) + 0.45;
      g.box(l - pier / 2, l + pier / 2, -0.08, 0.17, head, z + 0.75, g.wall);
      g.post(l, 0.045, z + 0.75, z + 1.3, 0.17, g.cover, 4);
    }
  }
}
