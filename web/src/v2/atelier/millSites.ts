import { bbox } from '../../gen/core/geom';
import { Rng } from '../../gen/core/rng';
import { featureBox, featureWheel } from '../../render/city3d/features';
import { RoofBuilder } from '../../render/city3d/roofGeometry';
import { familyOf } from '../interiors/families';
import { level, part } from './document';
import { rectangle } from './geometry';
import { habitat } from './habitat';
import { disposition } from './sitePlots';
import type { Design, Part, Roof } from './types';

export const millProfiles: Record<string, [string, string]> = {
  'mill.house': ['Halle de mouture', 'Grinding hall'],
  'mill.loft': ['Grenier surélevé', 'Raised granary'],
  'mill.cross': ['Magasin transversal', 'Cross store'],
  'mill.gallery': ['Galerie de chargement', 'Loading gallery'],
  'mill.double': ['Deux moulins en tandem', 'Tandem mills'],
};
export function millRole(role: string) {
  return familyOf(role) === 'mill' && !['wind_gristmill', 'rural.windmill'].includes(role);
}
const hydraulic = (role: string) => !['animal_gristmill', 'hand_grinding_house'].includes(role);
export function millSite(role: string, culture: string, width: number, depth: number, wealth: number, seed: number, variant: string) {
  const k = variant === 'auto' ? disposition(role, culture, seed) : Object.keys(millProfiles).indexOf(variant);
  if (!millRole(role) || k < 0 || width < 8 || depth < 10) return;
  const boat = role === 'boat_gristmill',
    h = habitat(culture, wealth);
  const rng = new Rng('mill/' + role + '/' + culture + '/' + seed);
  const w = Math.min(width, boat ? 15 : 23) * rng.range(0.88, 0.97),
    d = Math.min(depth, boat ? 24 : 28) * rng.range(0.81, 0.94);
  const side = rng.pick([-1, 1]),
    water = hydraulic(role);
  const span = w * (k === 3 ? 0.48 : water ? 0.57 : 0.72),
    rear = -d * 0.38,
    front = d * 0.35;
  const right = span * (water ? 0.36 : 0.5),
    left = right - span;
  const parts: Part[] = [];
  const point = (x: number, y: number) => ({ x: x * side, y });
  function bay(x: number, y: number, x2: number, y2: number, roof: Roof, extra = 0) {
    const p = part(rectangle(point(x, y), point(x2, y2)));
    p.roof = roof;
    p.pitch = roof === 'flat' ? 0 : roof === 'shed' ? 19 : h.row ? 46 : 32;
    if (extra) p.extra = extra;
    if (boat) p.coverMaterial = 'shingle';
    parts.push(p);
  }
  const ridge = h.dry ? 'flat' : h.court ? 'hip' : 'gable';
  let door = front;
  if (k === 0) {
    bay(left, -0.28 * d, right, front, ridge, 0.8);
  } else if (k === 1) {
    bay(left, -0.09 * d, right, front, 'hip', 3.3 + wealth * 2);
    bay(left, -0.36 * d, right, -0.09 * d, 'shed');
  } else if (k === 2) {
    bay(left, -0.13 * d, right, front, ridge, 0.6);
    bay(-w * 0.45, rear, w * 0.45, -0.13 * d, h.dry ? 'flat' : 'gable', 1.8);
  } else if (k === 3) {
    bay(left, rear, right, 0.16 * d, ridge, 1.9);
    bay(-w * 0.45, 0.16 * d, w * 0.43, front, 'shed');
    bay(-w * 0.45, -0.28 * d, left, 0.16 * d, 'shed');
  } else {
    bay(left, rear, right, -0.06 * d, ridge, 1.6);
    bay(left, -0.06 * d, right, 0.06 * d, 'flat');
    bay(left, 0.06 * d, right, front, 'hip', 2.4);
    door = 0.45 * d;
    bay(left * 0.8, front, right * 0.7, door, 'shed');
  }
  const floor = level(parts, boat ? 3.2 : 4.2);
  if (boat) floor.wallMaterial = 'wood';
  return { levels: [floor], entrance: point((left + right) / 2, door) };
}

// Mill machinery is decorative, never an extra room. Anchor the axle to
// the mill wall and carry the boat's deck on two tapered hulls.
export function workingMill(d: Design) {
  const floor = d.levels[d.basements ?? 0];
  if (
    !millRole(d.role) ||
    !hydraulic(d.role) ||
    floor.authored ||
    !floor.parts.length ||
    !(d.variant === 'auto' || d.variant?.startsWith('mill.'))
  )
    return;
  const boat = d.role === 'boat_gristmill';
  const mesh = new RoofBuilder(),
    main = bbox(floor.parts[0].outer);
  const side = main.minX + main.maxX < 0 ? 1 : -1;
  const edge = side > 0 ? main.maxX : main.minX;
  const width = main.maxX - main.minX;
  const timber = 'city3d:wall:wood@60452f',
    boards = 'city3d:wall:wood@98754f';
  const span = Math.min(width * 0.34, 2.1);
  const wheelX = edge + side * (span / 2 + 0.18);
  const both = floor.parts.length === 4;
  const rng = new Rng('wheel/' + (d.massingSeed ?? d.seed));
  for (const p of both ? [floor.parts[0], floor.parts[2]] : [floor.parts[0]]) {
    const b = bbox(p.outer),
      y = (b.minY + b.maxY) / 2;
    const r = Math.min((b.maxY - b.minY) * 0.38, boat ? 1.8 : 2.6);
    featureWheel(mesh, wheelX, y, r, span, r + 0.15, 0, rng.float() * Math.PI, undefined, 0);
    featureBox(mesh, wheelX + side * (span / 2 + 0.14), y, 0.22, 0.28, r + 0.18, 0, 0, timber);
  }
  if (boat) {
    const body = bbox(floor.parts.flatMap(p => p.outer));
    const a = body.minY - 0.65,
      b = body.maxY + 0.65;
    const hull = (x: number, r: number) => {
      const rim = [
        [0, a - 0.95],
        [r, a + 0.6],
        [r, b - 0.45],
        [0.58 * r, b + 0.6],
        [-0.58 * r, b + 0.6],
        [-r, b - 0.45],
        [-r, a + 0.6],
      ];
      const top = rim.map(([u, y]) => ({ x: x + u, y, z: 0.1 }));
      mesh.face(top, boards);
      for (const [i, p] of top.entries()) {
        const q = top[(i + 1) % top.length];
        mesh.face([p, q, { ...q, z: -0.18 }, { ...p, z: -0.18 }], timber);
      }
    };
    hull((main.minX + main.maxX) / 2, width * 0.55);
    const outrigger = wheelX + side * (span / 2 + 0.53);
    hull(outrigger, 0.44);
    const centre = (main.minX + main.maxX) / 2;
    for (const y of [a + 0.24, b - 0.24])
      featureBox(mesh, (centre + outrigger) / 2, y, Math.abs(outrigger - centre) + 0.5, 0.32, 0.19, 0, 0.1, timber);
  }
  return mesh;
}
