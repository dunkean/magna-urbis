import { add, dist, lerp, norm, scale, sub } from '../../gen/core/geom';
import { nearestOn } from '../../gen/core/pline';
import { convexHull } from '../../gen/geo/poly';
import { RoofBuilder } from '../../render/city3d/roofGeometry';
import { treeDwelling } from '../../render/cityTrees';
import { craftedElvenTree } from '../../render/craftedElvenTree';
import { area } from './geometry';
import { rgb, type HouseModel } from '../interiors/model';
import type { Design, PlanStorey, Point, Shape } from './types';

/** Root the city's living trees against the actual envelope. The edited house
 * takes the place of the extra huts that MU normally builds in the branches. */
export function elvenTrees(out: number[], house: HouseModel, design: Design, footprints: Shape[][], ground: PlanStorey, eave: number) {
  const { centre, facing, radius } = house,
    walls = footprints.flatMap((level, i) => level.map(({ outer }) => ({ line: [...outer, outer[0]], level: i }))),
    doors = ground.doors.filter(d => d.front || d.rooms[1] === null).map(d => ({ at: d.at, width: d.width })),
    roots: Point[] = [],
    points: Point[] = [];
  if (design.entrance) doors.push({ at: design.entrance, width: 1.4 });
  if (!walls.length || ground.wall === 0) return;

  // Project from outside the bounding circle onto the nearest wall. Moving
  // back along that segment keeps the trunk outside even on concave lots.
  const front = design.entrance ? Math.atan2(design.entrance.x - centre.x, design.entrance.y - centre.y) : facing;
  const main=footprints[0].reduce((a,b)=>area(a)>area(b)?a:b);
  const canopyWalls=walls.filter(w=>w.level===0&&w.line[0]===main.outer[0]);
  const spread = Math.max(2.6, Math.min(9.5, radius * 0.57));
  for (const turn of [-1.54, 1.68, -2.72, 2.62, Math.PI, 1.23]) {
    const angle = front + turn,
      far = add(centre, scale({ x: Math.sin(angle), y: Math.cos(angle) }, radius + 3)),
      { pt, i, line, level } = (canopyWalls.length ? canopyWalls : walls).map(wall => ({ ...wall, ...nearestOn(wall.line, far) })).reduce((a, b) => (a.d < b.d ? a : b)),
      outward = norm(sub(far, pt)),
      size = spread * (roots.length ? 0.78 : 1),
      trunk = size * 0.19,
      center = add(pt, scale(outward, trunk * 2.05));
    if(walls.some(w=>nearestOn(w.line,center).d<trunk*1.08))continue;
    if (roots.some(p => dist(p, center) < spread * 1.8)) continue;
    if (doors.some(({ at, width }) => dist(at, center) < width / 2 + trunk * 2 + 0.8)) continue;

    // Retain the seeded MU family, lobe shapes and bark/leaf palette. Scale
    // the crown separately from the stem so tall houses don't get tall, thin leaves.
    const tree = treeDwelling(house.corners, eave, 0, 'atelier:' + design.seed + ':' + roots.length),
      height = eave + size * 1.05,
      lean = scale(outward, -trunk * 2.28),
      origin = add(tree.center, tree.lean),
      crown = add(center, lean),
      k = size / tree.radius;
    const crowns = tree.crowns.map(c => {
      const h = c.height * k;
      return { ...c, ...add(crown, scale(sub(c, origin), k)), rx: c.rx * k, ry: c.ry * k, height: h, z: Math.max(eave + 0.22 + h * c.skirt, height + (c.z - tree.height) * k) };
    });
    const mesh = craftedElvenTree({ ...tree, center, radius: size, height, lean, trunkRadius: trunk, crowns, platforms: [] }, 0);
    // At the highest matching wall, fork into the actual cornice. Keep the
    // tips on this edge so a branch never spans a courtyard or a setback.
    const fork = new RoofBuilder(),
      ledge = design.levels.slice(0, level + 1).reduce((z, l) => z + l.height, 0.15),
      base = ledge - Math.min(1.7, ledge * 0.41),
      joint = lerp(center, crown, base / height);
    for (const end of [line[i], line[i + 1]]) {
      const length = dist(pt, end);
      if (length < 0.35) continue;
      const tip = lerp(pt, end, Math.min(0.85, (size * 0.48) / length));
      if (level === 0 && doors.some(({ at, width }) => dist(at, tip) < width / 2 + 0.45)) continue;
      const ring = (p: Point, z: number, r: number) => Array.from({ length: 6 }, (_, j) => ({ x: p.x + r * Math.cos((j * Math.PI) / 3), y: p.y + r * Math.sin((j * Math.PI) / 3), z }));
      const foot = ring(joint, base, trunk * 0.53),
        top = ring(tip, ledge - 0.06, trunk * 0.23);
      fork.face(top, mesh.faces[0].material);
      for (let j = 0; j < 6; j++) {
        const next = (j + 1) % 6;
        fork.face([foot[j], foot[next], top[next], top[j]], mesh.faces[0].material);
      }
    }
    for (const part of [mesh, fork])
      for (const {
        material,
        vertices,
        normal: [nx, ny, nz],
      } of part.faces) {
        const colour = rgb('#' + material.slice(-6));
        for (let i = 2; i < vertices.length; i++)
          for (const index of [vertices[0], vertices[i - 1], vertices[i]]) {
            const { x, y, z } = part.vertices[index];
            out.push(x - centre.x, z, y - centre.y, nx, nz, ny, ...colour, 0, 0, 0);
          }
      }
    points.push(...convexHull([...mesh.vertices, ...fork.vertices]));
    roots.push(center);
    if (roots.length === (radius < 6 ? 1 : radius<20 ? 2 : 4)) break;
  }
  if (!roots.length) return;
  return { corners: [...house.corners, ...points], radius: Math.max(radius, ...points.map(p => dist(p, centre))) };
}
