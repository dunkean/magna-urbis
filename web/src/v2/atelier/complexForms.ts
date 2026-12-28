/** Large-lot variants use the same editable parts, programme hints and
 * culture-dependent automatic finishes as the MU standalone workshop.
 * Positions below are percentages of a common building frame. Ranges abut
 * on shared edges and always start on the ground, including their galleries. */
import type { Rng } from '../../gen/core/rng';
import { level, part } from './document';
import { polygon } from './geometry';
import type { Level, Part, Point, Roof } from './types';
import type { ComplexVariant } from './variants';

type Style = { roof?: Roof; extra?: number; program?: Part['program']; pitch?: number; bevel?: number };
export function complexForm(variant: ComplexVariant, width: number, depth: number, rng: Rng, wealth: number): { levels: Level[]; entrance: Point } {
  // Limit the individual spans on very large parcels. Beyond this envelope
  // extra land becomes garden or parade ground rather than wider roofs.
  const w = Math.min(width, 64) * rng.range(0.82, 0.96);
  const d = Math.min(depth, 74) * rng.range(0.82, 0.96);
  const dx = (width - w) * rng.range(-0.25, 0.25);
  const dy = (depth - d) * rng.range(-0.06, 0.42);
  const mirror = rng.chance(0.5) ? 1 : -1;
  const point = (x: number, y: number): Point => ({ x: dx + mirror * w * (x / 100 - 0.5), y: dy + d * (y / 100 - 0.5) });
  const levels: Level[] = [];
  const rich = rng.chance(wealth);
  function range(x0: number, y0: number, x1: number, y1: number, floors = 1, style: Style = {}) {
    const b = style.bevel ?? 0;
    const ring = b ? [point(x0 + b, y0), point(x1 - b, y0), point(x1, y0 + b), point(x1, y1 - b), point(x1 - b, y1), point(x0 + b, y1), point(x0, y1 - b), point(x0, y0 + b)] : [point(x0, y0), point(x1, y0), point(x1, y1), point(x0, y1)];
    const shape = polygon(ring);
    for (let i = 0; i < floors; i++) {
      const current = (levels[i] ??= level([], i === 0 ? (rich ? 4.2 : 3.8) : 3.2));
      const p = part(structuredClone(shape));
      if (style.program) p.program = style.program;
      if (i === floors - 1) {
        if (style.extra) p.extra = style.extra;
        if (style.roof) p.roof = style.roof;
        if (style.roof) p.pitch = style.pitch ?? (style.roof === 'flat' ? 0 : style.roof === 'dome' ? 42 : style.roof === 'shed' ? 18 : 34);
      }
      current.parts.push(p);
    }
  }

  let entrance: Point;
  switch (variant) {
    case 'campus.dormitories': {
      // The long residential range shares the head of the court with the
      // teaching block. A second walk may enclose a garden behind the hall.
      const west = rng.int(17, 24),
        east = rng.int(76, 82),
        hall = rng.int(19, 26);
      const plan = rng.int(0, 3);
      range(0, 0, 100, hall, rich ? 3 : 2);
      range(0, hall, west, 100, rng.int(2, 3));
      range(east, hall, 100, plan === 0 ? rng.int(61, 86) : 100, rich ? 2 : 1);
      if (plan >= 2) range(west, 48, east, 60, plan === 3 ? 2 : 1, { roof: 'gable' });
      if (plan === 1 || plan === 3) {
        range(west, 85, east, 100, 1, { roof: 'hip' });
        entrance = point(50, 100);
      } else {
        const front = plan === 2 ? 60 : hall;
        const x = rng.int(39, 57);
        range(x - 9, front, x + 9, front + 12, 1, { roof: 'gable', program: 'porch' });
        entrance = point(x, front + 12);
      }
      break;
    }
    case 'church.rectory': {
      // Choir, nave, transept and belfry retain MU labels. The presbytery
      // beyond the sacristy has its own ordinary, divisible residential rooms.
      const west = rng.int(17, 22),
        east = rng.int(45, 50),
        choir = rng.int(17, 22);
      const rectory = rng.int(72, 78);
      const link = rng.chance(0.5) ? choir + 2 : 43;
      const second = rng.chance(0.45);
      range(west, choir, east, 100, 1, { program: 'nave', roof: 'gable', pitch: 44, extra: rng.int(6, 10) });
      range(west + 2, 0, east - 2, choir, 1, { program: 'choir', roof: 'hip', extra: 5, bevel: rng.int(3, 5) });
      range(0, 80, west, 100, rng.int(4, 6), { program: 'tower', roof: 'pyramid', pitch: 63 });
      if (second) range(east, 80, east + west, 100, 4, { program: 'tower', roof: 'pyramid', pitch: 63 });
      if (rng.chance(0.68)) range(0, choir + 2, west, choir + 21, 1, { program: 'nave', roof: 'gable', extra: 4 });
      range(east, link, rectory, link + 13, 1);
      range(rectory, 4, 100, 58, rich ? 2 : 1);
      if (rng.chance(0.6)) range(rectory - 10, 58, 100, 73, 1);
      if (rich && rng.chance(0.5)) range(east, link === 43 ? choir + 2 : 43, rectory, link === 43 ? choir + 15 : 56);
      entrance = point((east + west) / 2, 100);
      break;
    }
    case 'palace.courts': {
      const side = rng.int(17, 23),
        rear = rng.int(20, 25);
      const outer = 100 - side;
      const double = rng.chance(0.55);
      const closed = rng.chance(0.65);
      const pavilion: Style = { roof: 'pyramid', pitch: 46 };
      range(0, 0, 100, rear, rich ? 3 : 2, { roof: 'hip', extra: 1.5 });
      for (const x of [0, outer]) {
        range(x, rear, x + side, 80, rng.int(1, 2));
        range(x, 80, x + side, 100, rich ? 3 : 2, pavilion);
      }
      if (double) range(side, 47, outer, 60, rng.int(1, 2));
      if (closed) {
        range(side, 84, 40, 100);
        range(60, 84, outer, 100);
        range(40, 84, 60, 100, 2, { roof: 'hip' });
        entrance = point(50, 100);
      } else {
        const front = double ? 60 : rear;
        range(36, front, 64, front + 12, 1, { program: 'porch', roof: 'gable' });
        entrance = point(50, front + 12);
      }
      if ((double || closed) && rng.chance(0.5)) range(40, rear, 60, rear + 12, 2, { roof: 'dome' });
      break;
    }
    case 'fort.bailey': {
      const t = rng.int(15, 19),
        far = 100 - t;
      const wall = rng.int(7, 9);
      const gate = rng.int(43, 57);
      const curtain: Style = { program: 'rampart', roof: 'flat', extra: 1.5 };
      const bastion: Style = { program: 'tower', roof: rng.chance(0.5) ? 'pyramid' : 'flat' };
      const rearTowers = rng.chance(0.65);
      for (const x of [0, far]) {
        range(x, far, x + t, 100, rng.int(2, 3), bastion);
        if (rearTowers) range(x, 0, x + t, t, rng.int(2, 3), bastion);
        const edge = x === 0 ? 0 : 100 - wall;
        range(edge, rearTowers ? t : wall, edge + wall, far, 1, curtain);
      }
      range(rearTowers ? t : 0, 0, rearTowers ? far : 100, wall, 1, curtain);
      range(t, 100 - wall, gate - 7, 100, 1, curtain);
      range(gate + 7, 100 - wall, far, 100, 1, curtain);
      range(gate - 7, far, gate + 7, 100, 1, { program: 'gate', roof: 'hip', extra: 2 });
      const keep = rng.int(29, 42);
      range(keep, wall, keep + 29, rng.int(31, 40), rich ? 4 : 3, { program: 'keep', roof: 'hip' });
      range(wall, t, wall + 18, rng.int(47, 63), 2);
      if (rng.chance(0.6)) range(100 - wall - 17, t, 100 - wall, rng.int(50, 76));
      if (rng.chance(0.4)) range(wall, far - 13, gate - 11, far, 1, { roof: 'shed' });
      entrance = point(gate, 100);
      break;
    }
    case 'tomb.galleries': {
      const cut = rng.int(5, 10),
        top = rng.int(23, 28);
      range(28, top, 72, 70, 1, { roof: 'dome', extra: rng.int(4, 8), bevel: cut });
      const paired = rng.chance(0.65);
      for (const x of paired ? [0, 82] : [0]) {
        range(x, rng.int(16, 29), x + 18, rng.int(64, 82), 1, { roof: 'barrel' });
        range(x === 0 ? 18 : 72, 39, x === 0 ? 28 : 82, 56);
      }
      range(39, 70, 61, 94, 1, { roof: 'gable', program: 'porch' });
      if (rng.chance(0.62)) range(39, 0, 61, top, 1, { roof: 'pyramid' });
      if (rng.chance(0.5)) {
        range(22, 76, 39, 94, 1, { roof: 'hip' });
        range(61, 76, 78, 94, 1, { roof: 'hip' });
      }
      entrance = point(50, 94);
      break;
    }
  }
  return { levels, entrance };
}
