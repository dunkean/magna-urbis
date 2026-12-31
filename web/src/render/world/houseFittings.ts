import { Rng } from '../../gen/core/rng';
import { RoofBuilder } from '../city3d/roofGeometry';
import type { BuildingTriangle } from '../urbanBuildingGeometry';
import type { Shape } from '../../v2/atelier/types';
import { facade, lantern, planter, ivy } from '../../v2/atelier/facadeFittings';
import { facadeProgramme } from '../../v2/atelier/facadeProgramme';
import type { visualEffects } from '../visualEffects';

/** The map has triangles, not storeys. Recover the ground-floor bays on a
 * straight exterior wall and use the workshop's clearance tests and props.
 * At most one of each kind per home, only on the nearest detailed mesh. */
export function houseFittings(faces: BuildingTriangle[], parts: Shape[], culture: string, role: string, seed: number, ground: number, wealth: number, fx: ReturnType<typeof visualEffects>) {
  if (!parts.length || culture === 'necropolis' || !(fx.lamps || fx.ivy || fx.flowers)) return;
  const style = facadeProgramme({ culture, role, lot: { width: 0, depth: 0, wealth } });
  let lamp = fx.lamps && style.count > 0;
  let flowers = fx.flowers && style.plants && seed % 3 !== 0;
  let leaves = fx.ivy && style.ivy && seed % 5 === 0;
  if (!lamp && !flowers && !leaves) return;
  const bays = faces.filter(t => /^city3d:wall:(opening|lit)(@|$)/.test(t.material ?? t.materials.coating) && t.points.some(p => p[2] - (t.ground?.[0] ?? ground) < 1.8));
  if (!bays.length) return;
  const mesh = new RoofBuilder(),
    rng = new Rng('facade/' + seed);
  const shapes = parts.map(p => ({ outer: p.outer, holes: p.holes ?? [] }));
  for (const { outer } of shapes) {
    for (let i = 0; i < outer.length; ++i) {
      if (!lamp && !flowers && !leaves) return mesh;
      const a = outer[i],
        b = outer[(i + 1) % outer.length];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (length < 2) continue;
      const along = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
      const spans: { lo: number; hi: number; door: boolean }[] = [];
      let base = ground,
        side = 1;
      for (const bay of bays) {
        const [nx, ny] = bay.normal;
        if (Math.abs(nx * along.x + ny * along.y) > 0.04) continue;
        const [x, y] = bay.points[0];
        if (Math.abs((x - a.x) * along.y - (y - a.y) * along.x) > 0.18) continue;
        const coords = bay.points.map(([x, y]) => (x - a.x) * along.x + (y - a.y) * along.y);
        const lo = Math.min(...coords),
          hi = Math.max(...coords);
        if (lo < 0 || hi > length || hi - lo < 0.25) continue;
        base = bay.ground?.[0] ?? ground;
        side = Math.sign(nx * along.y - ny * along.x);
        spans.push({ lo, hi, door: !!bay.entrance || bay.points.some(p => p[2] <= base + 0.3) });
      }
      if (!spans.length) continue;
      const inward = { x: -along.y * side, y: along.x * side };
      const f = facade(mesh, { a, b, length, along, inward, openings: [], thick: 0.3, outer: true }, base, shapes, []);
      for (const { lo, hi, door } of spans.slice()) {
        if (!(door ? lamp : flowers || leaves)) continue;
        const half = door ? 0.2 : 0.46;
        for (const x of [hi + half + 0.54, lo - half - 0.54]) {
          if (spans.some(s => s.lo < x + half + 0.2 && s.hi > x - half - 0.2) || !f.supported(x - half, x + half, 0.56)) continue;
          if (door) {
            lantern(mesh, f, x, 2.1, style.light);
            lamp = false;
          } else if (flowers) {
            planter(f, x, 0.82, 0.53, rng, style.urban, false);
            flowers = false;
          } else {
            ivy(f, x, 1.8, rng);
            leaves = false;
          }
          spans.push({ lo: x - half, hi: x + half, door: false });
          break;
        }
      }
    }
  }
  return mesh.faces.length ? mesh : undefined;
}
