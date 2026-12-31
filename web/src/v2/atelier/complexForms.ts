/** Large-lot variants use the same editable parts, programme hints and
 * culture-dependent automatic finishes as the MU standalone workshop.
 * Positions below are percentages of a common building frame. Ranges abut
 * on shared edges and always start on the ground, including their galleries. */
import type { Rng } from '../../gen/core/rng';
import { level, part } from './document';
import { polygon } from './geometry';
import { habitat } from './habitat';
import type { Level, Part, Point, Roof } from './types';
import type { ComplexVariant } from './variants';

type Style = { roof?: Roof; extra?: number; program?: Part['program']; pitch?: number; bevel?: number };
export function complexForm(variant: ComplexVariant, width: number, depth: number, rng: Rng, wealth: number, culture?: string): { levels: Level[]; entrance: Point } {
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
  function block(ring: Point[], floors: number, style: Style) {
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
  function range(x0: number, y0: number, x1: number, y1: number, floors = 1, style: Style = {}) {
    // A corner tower touching perpendicular ranges cannot have a
    // clipped corner opening a pinhole into an otherwise closed courtyard.
    const b = variant === 'fort.bailey' && style.program === 'tower' ? 0 : (style.bevel ?? 0);
    const ring = b ? [point(x0 + b, y0), point(x1 - b, y0), point(x1, y0 + b), point(x1, y1 - b), point(x1 - b, y1), point(x0 + b, y1), point(x0, y1 - b), point(x0, y0 + b)] : [point(x0, y0), point(x1, y0), point(x1, y1), point(x0, y1)];
    block(ring, floors, style);
  }

  // Keep the catalogue draw independent of MU's established layout sequence.
  const alternate = culture !== undefined && rng.fork('court/' + culture).chance(0.5);
  const dryClimate = culture !== undefined && habitat(culture, wealth).dry;
  const gallery: Style = { roof: dryClimate ? 'flat' : 'hip' };
  const pavilionRoof: Style = dryClimate ? { roof: 'dome' } : { roof: 'pyramid', pitch: culture === 'elven' ? 56 : 42 };
  let entrance: Point;
  switch (variant) {
    case 'campus.dormitories': {
      if (alternate) {
        // A central teaching range serves perpendicular dormitories. Return
        // galleries may enclose a garden on either side of the school.
        const west = rng.int(34, 39);
        const east = 100 - west;
        range(west, 0, east, 83, rich ? 3 : 2, gallery);
        for (const left of [true, false]) {
          const end = left ? 0 : east;
          const start = left ? west : 100;
          const rear = rng.int(2, 12);
          const front = rng.int(53, 65);
          range(end, rear, start, rear + 18, rng.int(1, 2), gallery);
          if (!left && rng.chance(0.4)) continue;
          range(end, front, start, front + 18, 2, gallery);
          if (rng.chance(dryClimate ? 0.8 : 0.35)) range(left ? 0 : 87, rear + 18, left ? 13 : 100, front, 1, gallery);
        }
        range(41, 83, 59, 96, 1, { ...gallery, program: 'porch' });
        entrance = point(50, 96);
        break;
      }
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
      if (alternate) {
        // Cross-shaped church with a lateral bell tower and a presbytery
        // attached to the transept, away from the public entrance.
        const arm = rng.int(29, 39);
        range(25, 18, 48, 86, 1, { program: 'nave', roof: 'gable', pitch: 45, extra: 7 });
        // The bell tower can touch the bottom corner of the choir.
        // Cut the two exposed corners only, keeping a solid nave seam.
        block([point(29, 0), point(44, 0), point(48, 4), point(48, 18), point(25, 18), point(25, 4)], 1, { program: 'choir', roof: 'hip', extra: 5 });
        range(4, arm, 25, arm + 19, 1, { program: 'nave', roof: 'gable', extra: 4 });
        range(48, arm, 69, arm + 19, 1, { program: 'nave', roof: 'gable', extra: 4 });
        const bell = rng.chance(0.5) ? arm + 19 : arm - 18;
        range(7, bell, 25, bell + 18, rng.int(4, 6), { ...pavilionRoof, program: 'tower', bevel: culture === 'elven' ? 4 : 0 });
        range(69, arm - 19, 95, arm + 24, rich ? 2 : 1, gallery);
        if (rng.chance(0.6)) range(69, arm + 24, 95, arm + 40, 1, gallery);
        range(27, 86, 46, 99, 1, { program: 'porch', roof: 'gable' });
        entrance = point(36.5, 99);
        break;
      }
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
      if (alternate) {
        // A private garden beside the apartments and a separate ceremonial
        // forecourt. The reception pavilion faces the approach off centre.
        const spine = rng.int(42, 51);
        const front = rng.int(58, 68);
        range(spine, 0, spine + 20, front, rich ? 3 : 2, gallery);
        range(0, 0, spine, 18, 2, gallery);
        range(0, 18, 16, front - 16, 1, gallery);
        range(0, front - 16, spine, front, 2, gallery);
        range(spine + 20, 10, 100, 30, 2, gallery);
        if (rng.chance(0.65)) range(83, 30, 100, rng.int(63, 81), 1, gallery);
        range(spine, front, spine + 20, front + 18, rich ? 4 : 3, pavilionRoof);
        if (rng.chance(0.7)) range(0, front, 16, 96, 1, gallery);
        entrance = point(spine + 10, front + 18);
        break;
      }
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
      if (culture !== undefined) {
        // The courtyard perimeter joins towers on their flat faces. Oblique
        // curtains terminate on horizontal edges, so the shared seam remains
        // exact when the editor snaps each polygon to millimetres.
        const layout = rng.fork('bailey/' + culture);
        const { dry } = habitat(culture, wealth);
        const elven = culture === 'elven';
        const ridge = width >= 42 && depth >= 50 && layout.fork('ridge').chance(0.38);
        const profile = layout.pick(['shield', 'lozenge', 'spur', 'fan', 'taper', 'wards'] as const);
        const pointed = profile === 'shield' || profile === 'lozenge';
        const narrow = profile === 'lozenge' || profile === 'taper';
        const bevel = dry ? 0 : elven || layout.chance(0.7) ? 3 : 0;
        const height = (wealth >= 0.65 ? 5 : 4) + layout.int(0, 1);
        const watch = layout.int(2, Math.min(4, height - 1));
        const curtain: Style = { program: 'rampart', roof: 'flat', extra: 1.8 };
        const turret: Style = { program: 'tower', bevel, roof: dry ? 'flat' : bevel ? 'cone' : 'pyramid', pitch: dry ? 0 : elven ? 59 : 48 };
        const keep: Style = { program: 'keep', roof: dry ? 'flat' : elven ? 'cone' : 'pyramid', bevel: dry ? 0 : elven ? 4 : 3, pitch: dry ? 0 : elven ? 51 : 36 };
        const hall: Style = { roof: dry ? 'flat' : elven ? 'gable' : 'hip' };
        const gate: Style = { program: 'gate', roof: dry ? 'flat' : 'hip', extra: 1 };
        const tower = (x: number, y: number) => range(x - 9, y - 9, x + 9, y + 9, watch, turret);
        const wall = (x: number, top: number, end: number, bottom: number) => {
          // A horizontal seam of fixed length pinches a diagonal gallery.
          // Keep clearance perpendicular to the wall, within the tower face.
          const skew = ((end - x) * w) / ((bottom - top) * d);
          const half = Math.min(6.5, Math.max(4, (135 * Math.hypot(1, skew)) / w));
          block([point(x - half, top), point(x + half, top), point(end + half, bottom), point(end - half, bottom)], 1, curtain);
        };
        // A long stronghold follows a ridge instead of wrapping a square.
        // Control the approach through two offset gates. Across the inner
        // close the chapel, great hall and keep rise in separate steps.
        if (ridge) {
          const throat = layout.int(37, 44),
            front = layout.int(54, 60);
          const shoulder = layout.int(46, 50);
          const angle = layout.int(5, 11);
          const high = layout.chance(0.62);
          range(5, 0, 35, 24, height, keep);
          range(35, 3, 69, 20, rich ? 3 : 2, { ...hall, extra: 3, roof: dry ? 'flat' : 'gable', pitch: dry ? 0 : 45 });
          range(69, 3, 86, 20, watch, turret);
          wall(14, 24, 9, shoulder - 9);
          wall(77, 20, 91, shoulder - 9);
          tower(9, shoulder);
          tower(91, shoulder);
          range(18, shoulder - 7, throat - 7, shoulder + 7, 1, { ...hall, extra: 1.6 });
          range(throat - 7, shoulder - 7, throat + 7, shoulder + 7, 1, gate);
          range(throat + 7, shoulder - 7, 82, shoulder + 7, 2, { ...hall, extra: 1 });
          if (high) range(0, shoulder + 9, 18, 80, 2, hall);
          else wall(9, shoulder + 9, 9 + angle, 80);
          const left = high ? 9 : 9 + angle;
          tower(left, 89);
          wall(91, shoulder + 9, 86, 80);
          tower(86, 89);
          range(left + 9, 85, front - 7, 93, 1, curtain);
          range(front - 7, 80, front + 7, 100, 2, gate);
          range(front + 7, 85, 77, 93, 1, curtain);
          // The chapel is a single high space accessed from the inner close.
          if (layout.chance(0.72)) range(35, 20, 52, 32, 1, { roof: dry ? 'dome' : 'gable', extra: 3, pitch: 44 });
          entrance = point(front, 100);
          break;
        }
        // Narrow-front wards pull their street towers in towards the gate.
        // A broad front can protect the threshold with one or two turrets.
        const west = narrow ? layout.int(20, 24) : 9;
        const east = 100 - west;
        const centre = layout.int(48, 52);
        const guards = narrow ? 0 : layout.int(0, 2);
        for (const x of [west, east]) tower(x, 91);
        range(centre - 7, 82, centre + 7, 100, guards === 2 ? 1 : 2, gate);
        if (guards >= 1) range(centre - 23, 83, centre - 7, 99, Math.max(watch, 3), turret);
        if (guards === 2) range(centre + 7, 83, centre + 23, 99, Math.max(watch, 3), turret);
        range(west + 9, 87, centre - (guards >= 1 ? 23 : 7), 95, 1, curtain);
        range(centre + (guards === 2 ? 23 : 7), 87, east - 9, 95, 1, curtain);

        const shoulder = layout.int(48, 54);
        const divide = profile === 'wards' || (pointed && layout.chance(dry ? 0.7 : 0.35));
        const wing = (x: number, top: number, bottom: number) => range(x - 9, top, x + 9, bottom, rich ? 2 : 1, hall);
        // The apex of a shield or lozenge is the donjon itself. Other
        // enclosures start with a residential range and a flanking keep.
        const rearWest = profile === 'fan' ? layout.int(22, 27) : 14;
        const rearEast = profile === 'spur' ? layout.int(58, 65) : profile === 'fan' ? 100 - rearWest : 91;
        if (pointed) {
          range(34, 0, 66, 24, height, keep);
        } else {
          range(rearWest - 14, 0, rearWest + 14, 26, height, keep);
          range(rearWest + 14, 4, rearEast - 9, 22, rich ? 3 : 2, hall);
          tower(rearEast, 13);
        }
        for (const left of [true, false]) {
          const x = left ? 9 : 91;
          const end = left ? west : east;
          const start = pointed ? (left ? 42 : 58) : left ? rearWest : rearEast;
          const top = pointed ? 24 : left ? 26 : 22;
          if (!divide && !pointed && (profile !== 'spur' || left) && layout.chance(0.65)) {
            if (left && profile === 'spur') wing(x, top, 82);
            else wall(start, top, end, 82);
            continue;
          }
          tower(x, shoulder);
          if (start === x && layout.chance(0.6)) wing(x, top, shoulder - 9);
          else wall(start, top, x, shoulder - 9);
          if (x === end && (left || layout.chance(0.4))) wing(x, shoulder + 9, 82);
          else wall(x, shoulder + 9, end, 82);
        }
        if (divide) {
          // A transverse range with its own passage separates the two wards.
          const passage = layout.int(37, 63);
          range(18, shoulder - 8, passage - 7, shoulder + 8, 2, hall);
          range(passage - 7, shoulder - 8, passage + 7, shoulder + 8, 1, gate);
          range(passage + 7, shoulder - 8, 82, shoulder + 8, 1, hall);
        } else if (pointed) {
          range(18, shoulder - 8, layout.int(44, 64), shoulder + 8, rich ? 3 : 2, hall);
        }
        entrance = point(centre, 100);
        break;
      }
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
      if (alternate) {
        // An axial processional gallery ends at the burial chamber. Lateral
        // vaults are entered from the gallery, never through the tomb.
        const end = rng.int(29, 36);
        range(30, 0, 70, end, 1, { roof: 'dome', extra: rng.int(5, 8), bevel: 7 });
        range(39, end, 61, 86, 1, { roof: 'barrel', extra: 2 });
        for (const left of [true, false]) {
          const x = left ? 0 : 61;
          range(x, end + 4, x + 39, end + 21, 1, gallery);
          if (left || rng.chance(0.5)) range(left ? 13 : 61, 66, left ? 39 : 87, 82, 1, pavilionRoof);
        }
        range(34, 86, 66, 100, 1, { ...gallery, program: 'porch' });
        entrance = point(50, 100);
        break;
      }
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
