/**
 * Halls without walls: pillared halls, loggias, arcaded fronts and pavilions, and the battlements of a flat roof.
 * Reads/writes: Reads a resolved volume; appends faces to the supplied RoofBuilder.
 */
import type { Point, Vertex3 } from '../../../../rust/bridge/housesContract';
import type { ResolvedVolume } from '../cityMassing';
import { featureBox } from './features';
import { inRing, orientedBox, ringArea, type RoofBuilder } from './roofGeometry';

export type OpenKind = 'posts' | 'arches';
export const openKind = (v: ResolvedVolume): OpenKind | undefined => (v.detail?.openings === 'posts' || v.detail?.openings === 'arches' ? v.detail.openings : undefined);

const ARCH_STEPS = 6;

/** The corners that bear the roof: on a round hall, those about a bay apart. */
export function hallRing<P extends Point>(ring: readonly P[]): P[] {
  const gap = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);
  if (ring.length < 7 || ring.some((p, i) => gap(p, ring[(i + 1) % ring.length]) > 2.4)) return [...ring];
  const around = ring.reduce((sum, p, i) => sum + gap(p, ring[(i + 1) % ring.length]), 0),
    n = Math.max(5, Math.min(ring.length, Math.round(around / 2.9)));
  return Array.from({ length: n }, (_, i) => ring[Math.floor((i * ring.length) / n)]);
}
/** Bays of a side of a hall, and the thickness of its posts or piers. */
export const hallBays = (kind: OpenKind, length: number, storey: number): number => Math.max(1, Math.min(24, Math.round(length / (kind === 'arches' ? Math.max(2.6, 0.78 * storey) : 2.9))));

/** Posts or arches along every side from `base` to `eave`, a floor, and the posts inside that carry a wide roof. */
export function openHall(mesh: RoofBuilder, v: ResolvedVolume, base: number, eave: number, material: string): void {
  const kind = openKind(v),
    ring = ringArea(v.shape.outer) < 0 ? [...v.shape.outer].reverse() : v.shape.outer,
    box = orientedBox(ring);
  if (!kind || !box || eave - base < 1.2) return;
  const floors = kind === 'arches' ? Math.max(1, Math.min(4, v.floors)) : 1,
    storey = (eave - base) / floors,
    post = kind === 'posts' ? (material.includes('stone') ? 0.42 : 0.24) : 0.62,
    floor = base + 0.14;
  mesh.face(
    ring.map(p => ({ ...p, z: floor })),
    material,
  );
  const corners = hallRing(ring);
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i],
      b = corners[(i + 1) % corners.length],
      length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.6) continue;
    const ux = (b.x - a.x) / length,
      uy = (b.y - a.y) / length,
      angle = Math.atan2(uy, ux),
      bays = hallBays(kind, length, storey),
      bay = length / bays;
    // `out` is measured from the edge towards the inside.
    const at = (s: number, out: number, z: number): Vertex3 => ({ x: a.x + ux * s - uy * out, y: a.y + uy * s + ux * out, z });
    for (let f = 0; f < floors; f++) {
      const z0 = base + f * storey,
        z1 = z0 + storey;
      for (let k = 0; k < bays; k++) {
        const foot = at(k * bay + (k ? 0 : post / 2), post / 2, 0);
        if (kind === 'posts') {
          featureBox(mesh, foot.x, foot.y, post, post, storey - 0.25, angle, z0, material);
          featureBox(mesh, foot.x, foot.y, post * 1.7, post * 1.7, 0.16, angle, z1 - 0.44, material);
          continue;
        }
        arch(mesh, at, k * bay, bay, post, z0, z1, material);
      }
      if (kind === 'posts') {
        const mid = at(length / 2, post / 2, 0);
        featureBox(mesh, mid.x, mid.y, length, post * 0.9, 0.28, angle, z1 - 0.28, material);
      } else if (f) {
        // The gallery's floor and its breast wall.
        const mid = at(length / 2, post * 0.3, 0);
        featureBox(mesh, mid.x, mid.y, length, 0.16, 0.95, angle, z0, material);
      }
    }
  }
  if (floors > 1)
    for (let f = 1; f < floors; f++)
      mesh.face(
        ring.map(p => ({ ...p, z: base + f * storey })),
        material,
      );
  if (kind === 'posts' && box.halfWidth > 3.4) inner(mesh, ring, box, post, base, eave, material);
}

/** One bay of an arcade: half a pier at each side, the wall over a round arch, and the arch's underside. */
function arch(mesh: RoofBuilder, at: (s: number, out: number, z: number) => Vertex3, s: number, bay: number, thick: number, z0: number, z1: number, material: string): void {
  const pier = Math.min(0.3, bay * 0.14),
    radius = Math.min(bay / 2 - pier, z1 - z0 - 1.0),
    mid = s + bay / 2,
    half = bay / 2 - pier,
    spring = Math.max(z0 + 0.5, z1 - 0.45 - radius);
  const curve = Array.from({ length: ARCH_STEPS + 1 }, (_, k): [number, number] => {
    const t = Math.PI * (1 - k / ARCH_STEPS);
    return [mid + half * Math.cos(t), spring + radius * Math.sin(t)];
  });
  for (const out of [0, thick]) {
    const face = (points: [number, number][]): void =>
      mesh.face(
        (out ? [...points].reverse() : points).map(([u, z]) => at(u, out, z)),
        material,
      );
    face([
      [s, z0],
      [s + pier, z0],
      [s + pier, z1],
      [s, z1],
    ]);
    face([
      [s + bay - pier, z0],
      [s + bay, z0],
      [s + bay, z1],
      [s + bay - pier, z1],
    ]);
    for (let k = 0; k < ARCH_STEPS; k++) face([curve[k], curve[k + 1], [curve[k + 1][0], z1], [curve[k][0], z1]]);
  }
  const jambs: [number, number][] = [[s + pier, z0], ...curve, [s + bay - pier, z0]];
  for (let k = 0; k + 1 < jambs.length; k++) {
    const [p, q] = [jambs[k], jambs[k + 1]];
    mesh.face([at(p[0], 0, p[1]), at(p[0], thick, p[1]), at(q[0], thick, q[1]), at(q[0], 0, q[1])], material);
  }
}

/** The rows of posts under a roof too wide for one beam. */
function inner(mesh: RoofBuilder, ring: readonly Point[], box: NonNullable<ReturnType<typeof orientedBox>>, post: number, base: number, eave: number, material: string): void {
  const long = Math.max(1, Math.min(7, Math.round((2 * box.half) / 4) - 1)),
    wide = Math.max(1, Math.min(4, Math.round((2 * box.halfWidth) / 3.6) - 1)),
    angle = Math.atan2(box.axis.y, box.axis.x);
  for (let i = 1; i <= long; i++)
    for (let j = 1; j <= wide; j++) {
      const s = box.half * ((2 * i) / (long + 1) - 1),
        t = box.halfWidth * ((2 * j) / (wide + 1) - 1),
        p = { x: box.center.x + box.axis.x * s - box.axis.y * t, y: box.center.y + box.axis.y * s + box.axis.x * t };
      if (inRing(ring, p)) featureBox(mesh, p.x, p.y, post, post, eave - base, angle, base, material);
    }
}

/** Merlons round a flat roof, a wall of breast height between them. */
export function battlements(mesh: RoofBuilder, source: readonly Point[], eave: number, material: string): void {
  const ring = ringArea(source) < 0 ? [...source].reverse() : source,
    thick = 0.34;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length],
      length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length < 0.8) continue;
    const ux = (b.x - a.x) / length,
      uy = (b.y - a.y) / length,
      angle = Math.atan2(uy, ux),
      n = Math.max(1, Math.min(40, Math.round(length / 1.5)));
    const box = (s: number, w: number, z: number, h: number): void => featureBox(mesh, a.x + ux * s - (uy * thick) / 2, a.y + uy * s + (ux * thick) / 2, w, thick, h, angle, z, material);
    box(length / 2, length, eave, 0.75);
    for (let k = 0; k < n; k++) box(((k + 0.5) * length) / n, (0.56 * length) / n, eave + 0.75, 0.75);
  }
}
