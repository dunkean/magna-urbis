/** The smallest parts of a documented street wall, for Ultra: leads, pegs, rings and the holes of the scaffold. */
import { OPENING } from './city3d/materials';
import type { HouseFront } from './houseFrontKit';
import { arched } from './houseTypeWall';
import { leads, planeOf } from './houseTypeWindow';
import type { HouseLayout } from './houseTypes';
import type { BuildingVector } from './urbanBuildingGeometry';

type Kit = Pick<HouseFront, 'box' | 'face' | 'post' | 'wall' | 'seed'>;
const board = 'city3d:wall:wood@6b5038',
  iron = 'city3d:detail:iron@3b3a39';

/** The holes left by the scaffold of a tall masonry wall, in rows of a working height; some were filled since. */
function putlogs(g: Kit, h: HouseLayout): void {
  const span = h.width - 1,
    columns = Math.max(2, Math.round(span / 1.9)),
    top = h.levels[h.record.floors] - 0.5;
  for (let z = h.levels[1] + 0.5, row = 0; z < top; z += 1.45, row++)
    for (let i = 0; i < columns; i++) {
      const x = (i / (columns - 1) - 0.5) * span,
        floor = h.levels.filter(level => level <= z).length - 1,
        d = 0.004 - (h.insets[floor] ?? 0);
      if (((g.seed >>> (row % 11)) + i * 5) % 7 === 0 || h.openings.some(o => Math.abs(o.x - x) < o.width / 2 + 0.35 && z > o.bottom - 0.4 && z < o.top + 0.5)) continue;
      g.face(
        [
          [x + 0.07, d, z],
          [x - 0.07, d, z],
          [x - 0.07, d, z + 0.15],
          [x + 0.07, d, z + 0.15],
        ] as BuildingVector[],
        OPENING,
      );
    }
}

/** The smallest parts: pegs, sills, dripstones, a step at the door, rings beside an arch. */
export function trimmings(g: Kit, h: HouseLayout, depth: number): void {
  const framed = g.wall.includes(':timber');
  if (h.style.sparse) putlogs(g, h);
  for (const o of h.openings) {
    const d = planeOf(o, h),
      l = o.x - o.width / 2,
      r = o.x + o.width / 2;
    if (o.kind === 'window' && !o.closed && !h.style.joinery && !h.style.filling) leads(g, h, o, o.floor < h.record.floors && !o.out ? depth : 0);
    if (arched(o, h) && o.kind !== 'window') for (const x of [l - 0.32, r + 0.32]) g.post(x, d + 0.1, 1.5, 1.56, 0.07, iron, 8);
  }
  if (framed && (h.record.jetty || h.record.insets))
    for (let k = 1; k < h.record.floors; k++) {
      const y = -(h.insets[k] ?? 0) + 0.06;
      for (let i = 0; i <= 2 * h.bays; i++) {
        const x = (i / (2 * h.bays) - 0.5) * (h.width - 0.3);
        g.box(x - 0.02, x + 0.02, y, y + 0.03, h.levels[k] + 0.08, h.levels[k] + 0.12, board);
      }
    }
}
