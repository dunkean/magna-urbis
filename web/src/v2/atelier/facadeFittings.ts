import type { EntranceLight } from './facadeProgramme';
import { pointInRing, segSegT } from '../../gen/geo/poly';
import type { Rng } from '../../gen/core/rng';
import { featureBox } from '../../render/city3d/features';
import type { RoofBuilder } from '../../render/city3d/roofGeometry';
import { alongWall, type Wall } from '../interiors/walls';
import type { Point, Shape } from './types';

export const material = (name: string, tint: string) => `city3d:detail:${name}@${tint}`;
export const iron = material('forged-iron', '3b3730');
export const oak = material('oiled-oak', '77563a');
export const stone = material('dressed-stone', 'aa9780');
export const zinc = material('anodized-metal', '747d7d');
const leaves = ['405635', '5c7040', '6e7c45', '879452'].map(tint => material('leaf', tint));
const flowers = ['b34651', 'd67f85', 'ebc599', 'e2d9bf', '926b9f'].map(tint => material('flower', tint));

export function facade(mesh: RoofBuilder, wall: Wall, base: number, parts: readonly Shape[], approaches: Point[][]) {
  const angle = Math.atan2(wall.along.y, wall.along.x);
  const inside = (p: Point) => parts.some(part => pointInRing(part.outer, p) && !part.holes.some(hole => pointInRing(hole, p)));
  const rings = parts.flatMap(part => [part.outer, ...part.holes]);
  const p = (s: number, z: number, out: number) => ({ ...alongWall(wall, s, -out), z: base + z });
  const box = (s: number, width: number, out: number, depth: number, z: number, height: number, mat: string) => {
    const at = p(s, z, out);
    featureBox(mesh, at.x, at.y, width, depth, height, angle, at.z, mat);
  };
  const front = (s: number, out: number, points: [number, number][], mat: string) =>
    mesh.gable(
      points.map(([u, z]) => p(s + u, z, out)),
      mat,
      p(s, 0, out - 1),
    );

  // A plan wall can face a terrace, gap in a layout, or another wing. Anchor
  // each fitting to a continuous physical edge and keep its projection clear.
  const supported = (lo: number, hi: number, depth: number, overhead = false) => {
    if (lo < 0.12 || hi > wall.length - 0.12) return false;
    const eps = 0.018;
    const onEdge = (ring: Point[]) =>
      ring.some((a, i) => {
        const b = ring[(i + 1) % ring.length];
        const project = (q: Point) => (q.x - wall.a.x) * wall.along.x + (q.y - wall.a.y) * wall.along.y;
        const offset = (q: Point) => (q.x - wall.a.x) * wall.inward.x + (q.y - wall.a.y) * wall.inward.y;
        if (Math.max(Math.abs(offset(a)), Math.abs(offset(b))) > eps) return false;
        const u = project(a),
          v = project(b);
        return Math.min(u, v) <= lo + eps && Math.max(u, v) >= hi - eps;
      });
    if (!rings.some(onEdge)) return false;
    const outer = [p(lo, 0, 0.025), p(hi, 0, 0.025), p(hi, 0, depth), p(lo, 0, depth)];
    if ([lo, (lo + hi) / 2, hi].some(s => !inside(p(s, 0, -0.024))) || outer.some(inside)) return false;
    const crosses = (ring: Point[]) => ring.some((a, i) => outer.some((b, j) => segSegT(a, ring[(i + 1) % ring.length], b, outer[(j + 1) % outer.length])));
    return !rings.some(crosses) && (overhead || !approaches.some(path => crosses(path) || path.some(q => pointInRing(outer, q)) || outer.some(q => pointInRing(path, q))));
  };
  return { p, box, front, supported };
}
export type Facade = ReturnType<typeof facade>;

/** A solid, bevelled section bonded into the wall, with individually closed ends. */
export function lantern(mesh: RoofBuilder, f: Facade, x: number, z: number, kind: EntranceLight) {
  if (kind === 'none') return;
  // Sweep a closed section about the local vertical. Torches lean away
  // from the wall. The other forms hang or sit on a projecting shelf.
  const body = (levels: number[][], finish: string, facets = 8) => {
    let last: ReturnType<Facade['p']>[] = [];
    for (const [height, radius, out] of levels) {
      const ring = Array.from({ length: facets }, (_, i) => {
        const a = (i * 2 * Math.PI) / facets;
        return f.p(x + radius * Math.cos(a), z + height, out + radius * Math.sin(a));
      });
      if (last.length)
        for (let i = 0; i < facets; i++) {
          const j = (i + 1) % facets;
          mesh.gable([last[i], last[j], ring[j], ring[i]], finish, f.p(x, z, out));
        }
      else mesh.face(ring.slice().reverse(), finish);
      last = ring;
    }
    mesh.face(last, finish);
  };
  if (kind === 'torch') {
    const cord = material('torch-binding', '77532f');
    f.box(x, 0.085, 0.052, 0.14, z - 0.23, 0.24, oak);
    body(
      [
        [-0.38, 0.026, 0.057],
        [0.08, 0.042, 0.254],
      ],
      material('torch-shaft', '704224'),
    );
    body(
      [
        [0.01, 0.045, 0.224],
        [0.19, 0.084, 0.307],
        [0.23, 0.068, 0.32],
      ],
      material('torch-fibre', 'ab793e'),
    );
    for (const y of [-0.19, -0.13, 0.052, 0.106, 0.157]) {
      const out = 0.22 + y * 0.44,
        width = y < 0 ? 0.042 : 0.077;
      body(
        [
          [y, width, out],
          [y + 0.021, width, out + 0.009],
        ],
        cord,
      );
    }
    body(
      [
        [0.223, 0.071, 0.32],
        [0.25, 0.056, 0.332],
      ],
      material('charred-wick', '362923'),
    );
    return;
  }
  if (kind === 'strip') {
    f.box(x, 0.16, 0.053, 0.155, z - 0.37, 0.57, material('light-housing', '243541'));
    f.box(x, 0.058, 0.14, 0.026, z - 0.31, 0.46, material('light-strip', '4af8fa'));
    f.box(x - 0.052, 0.021, 0.14, 0.03, z + 0.02, 0.13, material('status-light', 'ff578a'));
    return;
  }
  if (kind === 'living' || kind === 'crystal') {
    const plant = kind === 'living';
    f.box(x, 0.055, 0.15, 0.34, z + 0.17, 0.041, plant ? oak : iron);
    body(
      [
        [-0.29, 0.017, 0.284],
        [-0.07, 0.116, 0.284],
        [0.081, 0.084, 0.284],
        [0.175, 0.021, 0.284],
      ],
      plant ? material('luminous-pod', 'aade8c') : material('crystal-lamp', '81addf'),
      plant ? 9 : 5,
    );
    return;
  }
  if (kind === 'oil' || kind === 'basket' || kind === 'forge') {
    const shelf = kind === 'oil' ? material('clay-shelf', '926042') : iron;
    f.box(x, 0.086, 0.14, 0.32, z - 0.132, 0.067, shelf);
    if (kind === 'oil') {
      body(
        [
          [-0.09, 0.058, 0.22],
          [-0.047, 0.138, 0.22],
          [0.01, 0.102, 0.22],
        ],
        material('oil-cup', 'b16f39'),
      );
      f.box(x, 0.04, 0.32, 0.052, z - 0.01, 0.063, material('wick', '53351f'));
    } else {
      body(
        [
          [-0.09, 0.055, 0.245],
          [0.125, 0.144, 0.245],
        ],
        material('brazier', '483730'),
      );
      for (let j = 0; j < 7; j++) {
        const y = -0.067 + j * 0.031,
          r = 0.078 + j * 0.012;
        body(
          [
            [y, r, 0.245],
            [y + 0.013, r, 0.245],
          ],
          iron,
        );
      }
      if (kind === 'forge') f.box(x, 0.28, 0.244, 0.27, z + 0.155, 0.056, material('forge-hood', '625045'));
    }
    return;
  }
  if (kind === 'electric') {
    f.box(x, 0.25, 0.045, 0.14, z - 0.2, 0.31, zinc);
    f.box(x, 0.19, 0.105, 0.028, z - 0.145, 0.18, material('opal-diffuser', 'f3e0ac'));
    return;
  }
  f.box(x, 0.12, 0.022, 0.084, z - 0.12, 0.37, iron);
  f.box(x, 0.052, 0.225, 0.49, z + 0.21, 0.055, iron);
  mesh.gable([f.p(x - 0.018, z - 0.11, 0.045), f.p(x - 0.018, z + 0.21, 0.37), f.p(x - 0.018, z + 0.15, 0.37)], iron, f.p(x + 0.1, z, 0.2));
  f.box(x, 0.036, 0.415, 0.04, z + 0.11, 0.11, iron);
  if (kind === 'pierced' || kind === 'gas') {
    const brass = material('brass-shade', '986031');
    const faceted = kind === 'pierced';
    body(
      [
        [-0.265, 0.034, 0.415],
        [-0.19, 0.119, 0.415],
        [0.018, 0.12, 0.415],
        [0.108, 0.033, 0.415],
      ],
      faceted ? brass : material('gas-glass', 'f2d59b'),
      6,
    );
    if (faceted)
      for (const y of [-0.135, -0.058])
        for (const offset of [-0.045, 0.045])
          f.front(
            x + offset,
            0.522,
            [
              [-0.024, z + y],
              [0, z + y + 0.029],
              [0.024, z + y],
              [0, z + y - 0.029],
            ],
            material('lamp-cutout', 'f6b451'),
          );
    body(
      [
        [0.012, 0.133, 0.415],
        [0.12, 0.044, 0.415],
      ],
      faceted ? brass : iron,
      6,
    );
    return;
  }
  if (kind === 'paper') {
    const ring = (u: number, r: number) =>
      Array.from({ length: 8 }, (_, j) => {
        const a = (j * Math.PI) / 4;
        return f.p(x + Math.cos(a) * r, z + u, 0.415 + Math.sin(a) * r);
      });
    const foot = ring(-0.25, 0.067),
      waist = ring(-0.09, 0.123),
      cap = ring(0.09, 0.068);
    for (let j = 0; j < 8; j++) {
      const k = (j + 1) % 8;
      const mat = material('lantern-paper', j % 2 ? 'dba66a' : 'e8bd7d');
      mesh.gable([foot[j], foot[k], waist[k], waist[j]], mat, f.p(x, z, 0.415));
      mesh.gable([waist[j], waist[k], cap[k], cap[j]], mat, f.p(x, z, 0.415));
    }
    f.box(x, 0.12, 0.415, 0.12, z + 0.085, 0.044, iron);
    f.box(x, 0.12, 0.415, 0.12, z - 0.29, 0.045, iron);
    return;
  }
  f.box(x, 0.2, 0.415, 0.19, z - 0.23, 0.27, material('lantern-horn', 'd7ad60'));
  f.box(x, 0.24, 0.415, 0.23, z - 0.26, 0.045, iron);
  f.box(x, 0.25, 0.415, 0.24, z + 0.026, 0.04, iron);
  f.box(x, 0.137, 0.415, 0.14, z + 0.066, 0.051, iron);
  for (const shift of [-0.093, 0.093]) {
    f.box(x + shift, 0.021, 0.415, 0.204, z - 0.227, 0.254, iron);
    f.box(x + shift, 0.025, 0.517, 0.025, z - 0.227, 0.254, iron);
  }
}

function leaf(f: Facade, s: number, z: number, out: number, size: number, rng: Rng, pigment: string) {
  const turn = rng.range(-2.2, 2.2);
  const dx = Math.cos(turn) * size,
    dz = Math.sin(turn) * size;
  f.front(
    s,
    out,
    [
      [-dx, z - dz],
      [-dz * 0.52, z + dx * 0.52],
      [dx, z + dz],
      [dz * 0.52, z - dx * 0.52],
    ],
    pigment,
  );
}

export function planter(f: Facade, x: number, w: number, z: number, rng: Rng, modern: boolean, dry: boolean) {
  const body = modern ? zinc : dry ? material('unglazed-terracotta', 'a76443') : oak;
  const trim = modern ? material('planter-rim', '939a95') : dry ? material('terracotta-rim', 'b77a51') : material('planter-rim', '8c6342');
  for (const end of [-0.35, 0.35]) f.box(x + end * w, 0.075, 0.095, 0.24, z - 0.092, 0.1, modern ? zinc : iron);
  f.box(x, w - 0.06, 0.145, 0.32, z, 0.16, body);
  f.box(x, w, 0.148, 0.35, z + 0.135, 0.047, trim);
  f.box(x, w - 0.095, 0.148, 0.26, z + 0.171, 0.022, material('potting-soil', '514336'));
  const blooms = [rng.pick(flowers), rng.pick(flowers)];
  for (let j = 0; j < 8; j++) {
    const s = x + w * ((j + 0.55) / 8 - 0.5);
    const top = z + rng.range(0.24, 0.37),
      out = rng.range(0.18, 0.34);
    f.box(s, 0.013, out, 0.013, z + 0.18, top - z - 0.18, leaves[0]);
    leaf(f, s - 0.015, top - 0.037, out + 0.015, rng.range(0.045, 0.083), rng, rng.pick(leaves));
    leaf(f, s + 0.021, top - 0.073, out + 0.025, rng.range(0.042, 0.067), rng, rng.pick(leaves));
    if (dry && j % 2) continue;
    leaf(f, s, top, out + 0.035, rng.range(0.027, 0.05), rng, rng.pick(blooms));
    leaf(f, s, top + 0.015, out + 0.036, 0.014, rng, blooms[1]);
  }
}

export function ivy(f: Facade, x: number, height: number, rng: Rng) {
  const stem = material('ivy-stem', '5c563c');
  let prev = x;
  let low = 0.025;
  const steps = Math.ceil(height / 0.17);
  for (let j = 1; j <= steps; j++) {
    const z = (j * height) / steps;
    const s = x + Math.sin(j * 0.89) * 0.14;
    f.front(
      x,
      0.045,
      [
        [prev - x - 0.013, low],
        [prev - x + 0.013, low],
        [s - x + 0.013, z],
        [s - x - 0.013, z],
      ],
      stem,
    );
    const spread = 0.13 + 0.21 * Math.sin((j / (steps + 3)) * Math.PI);
    for (const dir of [-1, 1]) {
      const u = s + dir * rng.range(0.08, spread);
      f.front(
        s,
        0.047,
        [
          [0, z - 0.025],
          [u - s, z + 0.035],
          [u - s, z + 0.047],
          [0, z - 0.008],
        ],
        stem,
      );
      leaf(f, u, z + 0.047, rng.range(0.057, 0.098), rng.range(0.072, 0.129), rng, rng.pick(leaves));
      leaf(f, u + dir * 0.04, z - 0.026, rng.range(0.1, 0.16), rng.range(0.05, 0.088), rng, rng.pick(leaves));
    }
    prev = s;
    low = z;
  }
}

// A visible butt belongs to a perpendicular exterior log, never a
// partition. Alternate the lap direction and leave every opening clear.
