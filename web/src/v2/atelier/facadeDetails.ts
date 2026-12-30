import { featureBox, facadeQuad } from '../../render/city3d/features';
import { RoofBuilder } from '../../render/city3d/roofGeometry';
import { alongWall, wallsOf } from '../interiors/walls';
import { familyOf } from '../interiors/families';
import type { Design, InteriorPlan } from './types';

const oak = 'wall@62432c',
  shadow = 'wall@30251f',
  sill = 'wall@dcc9a6',
  trim = 'wall@97836c',
  iron = 'wall@413d34';
const glass = 'wall@28333a';

// MU's free-plot openings belong to its own plan. A projected editable
// building instead takes each threshold and jamb from the measured wall.
export function facadeDetails(d: Design, plan: InteriorPlan) {
  const mesh = new RoofBuilder();
  const fort = familyOf(d.role) === 'fort';
  let base = 0;
  for (let i = d.basements ?? 0; i < d.levels.length; i++) {
    const level = d.levels[i],
      s = plan.storeys[i];
    if (!s) break;
    const masonry = level.wallMaterial === 'ashlar' || level.wallMaterial === 'stone';
    for (const wall of wallsOf(s)) {
      if (!wall.outer || wall.loose) continue;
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
        const width = to - from,
          mid = (from + to) / 2;
        if (width < 0.12 || (!door && !window)) continue;
        const gate = !!door && width > 2.1,
          narrow = !door && width < 0.55;
        const low = door ? 0.01 : narrow ? 1.32 : 0.93;
        const high = Math.min(level.height - 0.24, gate ? 3.12 : door ? 2.36 : narrow ? 2.38 : 2.28);
        if (high - low < 0.25) continue;
        const stone = masonry || fort,
          frame = stone ? sill : oak;
        const bevel = gate ? 0.26 : narrow ? 0.085 : 0.13;
        panel(from - bevel, to + bevel, Math.max(0, low - bevel), high + bevel, 0.045, shadow);
        panel(from, to, low, high, 0.064, door ? oak : glass);
        for (const edge of [from - bevel / 2, to + bevel / 2]) box(edge, bevel, 0.092, 0.13, low, high - low, stone ? trim : oak);
        box(mid, width + bevel * 2 + 0.14, 0.12, 0.25, high, bevel, frame);
        if (window) {
          box(mid, width + bevel * 2 + 0.12, 0.13, 0.29, low - 0.11, 0.12, frame);
          if (!narrow) {
            box(mid, 0.06, 0.085, 0.09, low, high - low, oak);
            box(mid, width, 0.083, 0.09, high - 0.48, 0.06, oak);
          }
        } else {
          for (const fraction of [0.2, 0.78]) box(mid, width, 0.093, 0.07, high * fraction, gate ? 0.13 : 0.075, iron);
          if (gate) {
            box(mid, 0.09, 0.08, 0.08, 0, high, shadow);
            for (let k = 0; k < 7; k++) box(from + ((k + 0.5) * width) / 7, 0.055, 0.11, 0.08, 0, high, iron);
            for (const sign of [-1, 1]) box(mid + sign * (width / 2 + 0.24), 0.4, 0.19, 0.52, 0, high + 0.48, trim);
            box(mid, width + 1, 0.22, 0.62, high + 0.39, 0.21, sill);
          } else if (door?.front && level.height > 2.85 && length > width + 1.25) {
            // A shallow timber hood projects out from the actual door.
            for (const sign of [-1, 1]) box(mid + sign * (width / 2 + 0.19), 0.14, 0.86, 0.14, 0, 2.4, oak);
            box(mid, width + 0.86, 0.57, 1.22, 2.4, 0.18, oak);
            box(mid, width + 0.98, 0.57, 1.32, 2.58, 0.13, 'wall@544c48');
          }
        }
      }
    }
    base += level.height;
  }
  return mesh;
}
