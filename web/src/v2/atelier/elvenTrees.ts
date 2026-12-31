import type { Vertex3 } from '../../../../rust/bridge/housesContract';
import { add, dist, dot, lerp, norm, perp, polygonCentroid, scale, sub } from '../../gen/core/geom';
import { nearestOn } from '../../gen/core/pline';
import { convexHull, inscribed } from '../../gen/geo/poly';
import { Rng } from '../../gen/core/rng';
import { TREE_CROWNS } from '../../render/city3d/materials';
import { RoofBuilder } from '../../render/city3d/roofGeometry';
import { treeCrownFaces, treeDwelling } from '../../render/cityTrees';
import { rgb, type HouseModel } from '../interiors/model';
import { area, has } from './geometry';
import type { Design, PlanStorey, Point, Shape } from './types';

const bark = 'city3d:tree:trunk@725a42',
  cedar = 'city3d:detail:cedar@926a44',
  rim = 'city3d:detail:willow@ba925e';
const at = (p: Point, z: number): Vertex3 => ({ ...p, z });
const shift = (p: Point, axis: Point, n: number) => add(p, scale(axis, n));

// Loft each fork along its own axis. A horizontal section would flatten a
// spreading branch or a root almost to a sheet at the end of its run.
function limb(mesh: RoofBuilder, path: Vertex3[], widths: number[], material = bark) {
  const rings = path.map((p, i) => {
    const a = path[Math.max(0, i - 1)],
      b = path[Math.min(i + 1, path.length - 1)];
    const run = dist(a, b),
      rise = b.z - a.z,
      length = Math.hypot(run, rise) || 1;
    const axis = run ? norm(sub(b, a)) : { x: 1, y: 0 };
    return Array.from({ length: 8 }, (_, j) => {
      const t = (j * Math.PI) / 4,
        u = widths[i] * Math.cos(t),
        v = widths[i] * Math.sin(t);
      if (p.z === 0) return at(shift(shift(p, perp(axis), u), axis, -v), 0);
      return at(shift(shift(p, perp(axis), u), axis, (-v * rise) / length), p.z + (v * run) / length);
    });
  });
  for (let i = 1; i < rings.length; i++) {
    for (let j = 0; j < 8; j++) {
      const k = (j + 1) % 8;
      mesh.face([rings[i - 1][j], rings[i - 1][k], rings[i][k], rings[i][j]], material);
    }
  }
  mesh.face(rings[rings.length - 1], material);
}

// A projecting timber sill underneath the habitable floor and a fine upper
// moulding. Both follow the edited outline, including the point of each leaf.
function gallery(mesh: RoofBuilder, shape: Shape, base: number, top: number) {
  const c = polygonCentroid(shape.outer);
  for (const [i, p] of shape.outer.entries()) {
    const q = shape.outer[(i + 1) % shape.outer.length];
    const a = shift(p, norm(sub(p, c)), 0.26),
      b = shift(q, norm(sub(q, c)), 0.26);
    mesh.face([at(p, base - 0.12), at(a, base - 0.12), at(b, base - 0.12), at(q, base - 0.12)], bark);
    mesh.face([at(a, base - 0.12), at(b, base - 0.12), at(b, base + 0.04), at(a, base + 0.04)], cedar);
    mesh.face([at(p, base + 0.04), at(a, base + 0.04), at(b, base + 0.04), at(q, base + 0.04)], rim);
    limb(mesh, [at(p, top - 0.08), at(q, top - 0.08)], [0.105, 0.105], cedar);
  }
}

/** The wall is the trunk. Roots flare directly from its facets, pairs of
 * boughs bear the projecting rooms and the leaders continue into foliage.
 * No extra houses or freestanding trees are inserted into the design. */
export function elvenTrees(out: number[], house: HouseModel, design: Design, footprints: Shape[][], ground: PlanStorey, eave: number) {
  if (!footprints[0]?.length || ground.wall === 0) return;
  const { centre, facing, radius } = house,
    mesh = new RoofBuilder();
  const seed = 'arbour/' + design.role + '/' + (design.massingSeed ?? design.seed);
  const rng = new Rng(seed);
  const core = design.levels[0].parts[0];
  const main = core?.outer.length === 12 ? core : footprints[0].reduce((a, b) => (area(a) > area(b) ? a : b));
  const line = [...main.outer, main.outer[0]];
  const centreOfMass = polygonCentroid(main.outer);
  const heart = has(main, centreOfMass) ? centreOfMass : inscribed(main.outer, main.holes).c;
  const girth = Math.max(2, Math.min(7, Math.sqrt(area(main) / Math.PI)));
  const doors = ground.doors.filter(d => d.front || d.rooms[1] === null).map(d => ({ at: d.at, width: d.width }));
  if (design.entrance) doors.push({ at: design.entrance, width: 1.4 });
  const free = (p: Point, gap: number) => doors.every(d => dist(d.at, p) > d.width / 2 + gap + 0.4);
  const first = design.levels[0].height + 0.15;
  const front = design.entrance ?? ground.doors.find(d => d.front)?.at;
  const forward = front && dist(front, heart) > 0.1 ? norm(sub(front, heart)) : { x: Math.sin(facing), y: Math.cos(facing) };
  const across = perp(forward);

  // Exposed flutes taper up the bark. Keep the approach clear even when
  // a side door is added after generation.
  const stride = Math.max(1, Math.ceil(main.outer.length / 16));
  for (let i = 0; i < main.outer.length; i += stride) {
    const p = main.outer[i],
      axis = norm(sub(p, heart)),
      w = girth * rng.range(0.095, 0.145);
    const toe = shift(p, axis, w * 4.3);
    if (!free(p, w * 1.35) || !free(toe, w) || footprints[0].some(s => has(s, toe))) continue;
    limb(mesh, [at(toe, 0), at(shift(p, axis, w * 1.2), w), at(p, first * 0.53), at(p, first)], [0.06, w * 1.32, w * 0.75, w * 0.42], i % 3 ? bark : cedar);
  }

  function fork(foot: Point, seat: Point, span: number, base: number) {
    const run = dist(foot, seat);
    if (run < 0.3 || run > girth * 2.5) return;
    const axis = norm(sub(seat, foot)),
      lateral = perp(axis);
    const width = Math.min(girth * 0.21, span * 0.38, run * 0.52);
    // Over a door the two limbs rise on either jamb, leaving full height
    // and width along the approach. Otherwise they share a heavy elbow.
    const arch = !free(foot, width * 1.35);
    const start = base - Math.min(base * 0.78, run + 2.1);
    const elbow = base - Math.min(1.7, base * 0.29);
    const joint = at(lerp(foot, seat, 0.48), elbow);
    if (!arch) limb(mesh, [at(foot, start), joint, at(shift(seat, axis, run * 0.76), base - 0.1)], [width * 1.2, width * 0.91, width * 0.36]);
    for (const side of [-1, 1]) {
      const end = shift(seat, lateral, side * span * 0.73);
      if (arch) {
        const offset = Math.max(1.4, width + 1.06);
        const jamb = nearestOn(line, shift(foot, lateral, side * offset)).pt;
        const shoulder = shift(joint, lateral, side * offset);
        limb(mesh, [at(jamb, start), at(shoulder, elbow), at(end, base - 0.08)], [width * 0.86, width * 0.7, width * 0.35]);
      } else {
        limb(mesh, [joint, at(lerp(joint, end, 0.59), joint.z + 0.54), at(end, base - 0.08)], [width * 0.79, width * 0.52, width * 0.33], cedar);
      }
    }
  }

  let base = first;
  for (const level of design.levels.slice(1)) {
    for (const part of level.parts) {
      const c = polygonCentroid(part.outer);
      if (part.holes.length) continue;
      if (has(main, c)) {
        if (part.outer.length >= 8) gallery(mesh, part, base, base + level.height);
        // A broad oval hall cantilevers in both directions. Seat it on the
        // opposing pairs of limbs, not just on the narrower shaft below.
        if (part.outer.length === 12 && area(part) > area(main) * 1.08) {
          for (const axis of [
            { x: 1, y: 0 },
            { x: -1, y: 0 },
            { x: 0, y: 1 },
            { x: 0, y: -1 },
          ]) {
            const extent = Math.max(...part.outer.map(p => dot(sub(p, c), axis)));
            const edge = shift(c, axis, extent),
              foot = nearestOn(line, edge).pt;
            fork(foot, lerp(foot, edge, 0.52), girth * 0.78, base);
          }
        }
        continue;
      }
      const foot = nearestOn(line, c).pt,
        run = dist(foot, c);
      if (run < 0.45 || run > girth * 2.5) continue;
      const lateral = perp(norm(sub(c, foot)));
      const width = Math.min(...[-1, 1].map(side => Math.max(...part.outer.map(p => side * dot(sub(p, c), lateral)))));
      fork(foot, c, width, base);
      gallery(mesh, part, base, base + level.height + (part.extra ?? 0));
    }
    base += level.height;
  }

  // Seed the same broadleaf lobes as city tree dwellings. Fan them behind
  // the roofline rather than filling the inhabited core with a solid canopy.
  const tree = treeDwelling(main.outer, eave, 0, seed);
  const reach = Math.min(girth * 2.25, Math.max(girth * 1.42, radius * 0.83));
  const size = Math.min(7.5, Math.max(girth * 0.94, reach * 0.57));
  for (const side of [-1, 1]) {
    const angle = rng.range(0.47, 0.83);
    const axis = add(scale(across, side * Math.cos(angle)), scale(forward, -Math.sin(angle)));
    const root = nearestOn(line, shift(heart, axis, radius * 2.5)).pt;
    if (!free(root, girth * 0.15)) continue;
    const tip = shift(heart, axis, reach * rng.range(0.99, 1.17));
    const joint = at(lerp(root, tip, 0.62), eave * 0.75);
    const y = eave + size * rng.range(0.42, 0.83);
    limb(mesh, [at(root, first * 0.38), at(lerp(root, tip, 0.31), Math.min(first * 0.86, eave * 0.55)), joint, at(tip, y)], [girth * 0.21, girth * 0.18, girth * 0.12, girth * 0.06]);
    for (const [i, c] of tree.crowns.entries()) {
      const phase = c.phase + side,
        offset = i === 0 ? 0 : size * rng.range(0.46, 0.85);
      const p = shift(tip, { x: Math.cos(phase), y: Math.sin(phase) }, offset);
      const z = y + size * (i === 0 ? 0.31 : rng.range(-0.33, 0.21));
      const lobe = { ...c, ...p, z, rx: (c.rx * size) / tree.radius, ry: (c.ry * size) / tree.radius, height: (c.height * size * 0.77) / tree.radius };
      if (i) limb(mesh, [joint, at(p, z + 0.1)], [girth * 0.062, 0.06]);
      const shade = Math.min(3, Math.floor(c.tone * 4));
      for (const face of treeCrownFaces(tree, lobe)) {
        const upper = face[0].z > z + lobe.height * 0.3;
        mesh.face(face, upper ? 'city3d:tree:crown@849e6a' : TREE_CROWNS[shade]);
      }
    }
  }

  for (const {
    material,
    vertices,
    normal: [nx, ny, nz],
  } of mesh.faces) {
    const colour = rgb('#' + material.slice(-6));
    for (let i = 2; i < vertices.length; i++)
      for (const index of [vertices[0], vertices[i - 1], vertices[i]]) {
        const { x, y, z } = mesh.vertices[index];
        out.push(x - centre.x, z, y - centre.y, nx, nz, ny, ...colour, 0, 0, 0);
      }
  }
  const points = convexHull(mesh.vertices);
  return { corners: [...house.corners, ...points], radius: Math.max(radius, ...points.map(p => dist(p, centre))) };
}
