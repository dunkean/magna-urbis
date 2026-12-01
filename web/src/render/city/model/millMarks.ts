import type { Point } from '../../../../../rust/bridge/urban';
import type { CityBuilding } from './contract';

type MarkLine = [Point, Point];
export interface MillMarks {
  shadow: MarkLine[];
  sails: MarkLine[];
  wheels: { axis: MarkLine; width: number }[];
  paddles: MarkLine[];
  cloth: number;
}
const retained = new WeakMap<CityBuilding, MillMarks>();
/** The vertical sails read as a bar on the roof and by their cross-shaped shadow. */
export function millMarkGeometry(item: CityBuilding): MillMarks {
  const held = retained.get(item);
  if (held) return held;
  const out: MillMarks = { shadow: [], sails: [], wheels: [], paddles: [], cloth: 0.5 };
  for (const mark of item.marks ?? []) {
    const ax = Math.cos(mark.angle),
      ay = Math.sin(mark.angle);
    const at = (across: number, along: number): Point => ({ x: mark.x - ay * across + ax * along, y: mark.y + ax * across + ay * along });
    if (mark.kind === 'sails') {
      const cast = (across: number, rise: number): Point => {
        const p = at(across, 0),
          h = mark.z + rise;
        return { x: p.x + 0.55 * h, y: p.y + 0.44 * h };
      };
      const hub = cast(0, 0);
      for (let k = 0; k < 4; k++) {
        const angle = mark.turn + (k * Math.PI) / 2;
        out.shadow.push([hub, cast(Math.cos(angle) * mark.w, Math.sin(angle) * mark.w)]);
      }
      const reach = mark.w * Math.max(Math.abs(Math.cos(mark.turn)), Math.abs(Math.sin(mark.turn)));
      out.sails.push([at(-reach, 0.5), at(reach, 0.5)]);
      out.cloth = Math.max(out.cloth, mark.d, mark.w * 0.16);
    } else {
      const radius = Math.max(0.6, mark.w),
        width = Math.max(0.3, mark.d);
      out.wheels.push({ axis: [at(-radius, 0), at(radius, 0)], width });
      for (let k = 1; k < 6; k++) {
        const across = -radius + (k * radius) / 3;
        out.paddles.push([at(across, -width / 2), at(across, width / 2)]);
      }
    }
  }
  retained.set(item, out);
  return out;
}
