import { OPENING } from '../../render/city3d/materials';
import { featureBox, facadeDoor, facadeQuad } from '../../render/city3d/features';
import { RoofBuilder } from '../../render/city3d/roofGeometry';
import { alongWall, wallsOf, type Wall } from '../interiors/walls';
import { familyOf } from '../interiors/families';
import type { Design, InteriorPlan } from './types';

const trim = 'wall@97836c';

// MU's free-plot openings belong to its own plan. A projected editable
// building instead takes each threshold and jamb from the measured wall.
export function facadeDetails(d: Design, plan: InteriorPlan, lift?: (wall: Wall) => number) {
  const mesh = new RoofBuilder();
  if (d.culture === 'necropolis') return mesh;
  const fort = familyOf(d.role) === 'fort';
  let floor = 0;
  for (let i = d.basements ?? 0; i < d.levels.length; i++) {
    const level = d.levels[i],
      s = plan.storeys[i];
    if (!s) break;
    const masonry = level.wallMaterial === 'ashlar' || level.wallMaterial === 'stone';
    for (const wall of wallsOf(s)) {
      if (!wall.outer || wall.loose) continue;
      const base = floor + (lift?.(wall) ?? 0);
      const { along, inward, a, b, length } = wall;
      const sign = along.y * inward.x - along.x * inward.y < 0 ? 1 : -1;
      const angle = Math.atan2(along.y, along.x);
      function box(at: number, width: number, offset: number, depth: number, z: number, height: number, color: string) {
        const p = alongWall(wall, at, -offset);
        featureBox(mesh, p.x, p.y, width, depth, height, angle, base + z, color);
      }
      function panel(lo: number, hi: number, z: number, top: number, offset: number, color: string) {
        facadeQuad(mesh, a, b, sign, lo, hi, base + z, base + top, offset, color);
      }
      if (fort && masonry && length > 3.5) {
        // Horizontal string course and alternating dressed corner stones.
        box(length / 2, length, 0.038, 0.15, level.height - 0.27, 0.17, trim);
        for (const end of [0, length]) {
          if (wall.openings.some(o => o.from < end + 0.56 && o.to > end - 0.56)) continue;
          const rows = Math.round(level.height / 0.5);
          for (let k = 0; k < rows; k++) {
            const wide = k % 2 ? 0.46 : 0.31;
            panel(
              end ? end - wide : 0,
              end ? end : wide,
              (k * level.height) / rows,
              ((k + 1) * level.height) / rows - 0.03,
              0.042,
              k % 2 ? 'wall@c3af93' : 'wall@bba385',
            );
          }
        }
      }
      for (const { from, to, door, window } of wall.openings) {
        const width = to - from;
        if (width < 0.12 || (!door && !window)) continue;
        const gate = !!door && width > 2.1,
          narrow = !door && width < 0.55;
        const low = door ? 0.01 : narrow ? 1.32 : 0.93;
        const high = Math.min(level.height - 0.24, gate ? 3.12 : door ? 2.36 : narrow ? 2.38 : 2.28);
        if (high - low < 0.25) continue;
        // Supply exactly the same four corners as MU volumeDetails. Only the
        // plan supplies positions. MU's joinery fits sills, jambs and leaves.
        const draw = door ? facadeDoor : facadeQuad;
        if(sign > 0) draw(mesh, a, b, 1, from, to, base + low, base + high, .04, OPENING);
        else draw(mesh, b, a, 1, length-to, length-from, base + low, base + high, .04, OPENING);
      }
    }
    floor += level.height;
  }
  return mesh;
}
