/**
 * The front of a public building in masonry: even bays of large windows on every side, the tallest on the main floor, a
 * great door in the middle of the front, slits up a tower and a belfry at its top.
 * Reads/writes: Reads a resolved volume; appends faces to the supplied RoofBuilder.
 */
import type { Point } from '../../../../rust/bridge/housesContract';
import type { MassingPiece, ResolvedVolume } from '../cityMassing';
import { shutBefore } from './besideVolumes';
import { facadeDoor, facadeQuad } from './features';
import { hash } from './massing';
import { LIT_WINDOW, OPENING } from './materials';
import { ringArea, type RoofBuilder } from './roofGeometry';

const HEADS = ['round', 'pointed', 'tall'] as const;
/** The head of the windows: a round or pointed arch, or a flat lintel. */
type Head = (typeof HEADS)[number];
const headOf = (openings: unknown): Head | undefined => HEADS.find(head => head === openings);
export const hasHallFront = (v: ResolvedVolume): boolean => !!headOf(v.detail?.openings);
/** A building whose windows are all in its mesh: the shader of the tall ones draws none on it. */
export const hallFronted = (massing: unknown): boolean => Array.isArray(massing) && (massing as MassingPiece[]).some(piece => piece?.volumes?.some(v => headOf(v?.openings)));

const ARCH_STEPS = 6,
  OFF_M = 0.04;

export function hallFront(mesh: RoofBuilder, v: ResolvedVolume, ground: number, id: string, out: number, street?: number): void {
  const head = headOf(v.detail?.openings)!,
    ring = v.shape.outer,
    raised = v.base_m ?? 0,
    foot = ground + raised,
    wall = v.eave_m - raised,
    floors = Math.max(1, v.floors),
    storey = wall / floors,
    h = hash(id);
  const edges = ring
    .map((a, i) => ({ a, b: ring[(i + 1) % ring.length], i, l: Math.hypot(ring[(i + 1) % ring.length].x - a.x, ring[(i + 1) % ring.length].y - a.y) }))
    .filter(e => e.l >= 1.6)
    .sort((x, y) => Number(y.i === street) - Number(x.i === street) || y.l - x.l);
  const tower = edges.length > 0 && wall > 2.2 * edges[0].l;
  // A door never opens on the wall of the volume that stands against this one.
  const shut = (e: (typeof edges)[number], s: number): boolean => shutBefore(v, { x: e.a.x + ((e.b.x - e.a.x) * s + (e.b.y - e.a.y) * out * 0.3) / e.l, y: e.a.y + ((e.b.y - e.a.y) * s - (e.b.x - e.a.x) * out * 0.3) / e.l }, raised + 0.3, raised + 2.1);
  // The largest body of a building always has a door, on a shorter wall if the long ones are behind others.
  const largest = !!v.beside?.every(w => Math.abs(ringArea(w.shape.outer)) <= Math.abs(ringArea(ring)));
  let doors = 0;
  edges.forEach((e, k) => {
    const bays = tower ? 1 : Math.max(1, Math.floor((e.l - 0.8) / Math.max(2.7, Math.min(4.4, 0.82 * storey)))),
      bay = (e.l - 0.8) / bays,
      // The door takes the free bay nearest to the middle of the front; the walls of a raised body have none.
      wanted = !raised && (k <= (tower ? 0 : 1) || (largest && !doors)),
      door = (wanted ? Array.from({ length: bays }, (_, i) => (bays >> 1) + (i % 2 ? -1 : 1) * ((i + 1) >> 1)) : []).find(c => c >= 0 && c < bays && !shut(e, 0.4 + (c + 0.5) * bay)) ?? -1;
    for (let f = 0; f < floors; f++) {
      const top = f === floors - 1,
        main = floors > 1 && f === 1,
        belfry = tower && top;
      // A slit every other storey lights the stairs of a tower.
      if (tower && !belfry && f % 2 === 0) continue;
      const width = tower ? (belfry ? Math.min(1.5, 0.42 * e.l) : 0.45) : Math.min(1.7, bay * (main ? 0.44 : 0.38)),
        // One tall room, a nave: a single row of long windows above the aisles and the stalls.
        single = floors === 1 && !tower,
        sill = f * storey + storey * (single ? 0.36 : f === 0 ? 0.32 : main ? 0.16 : 0.24),
        height = Math.min(storey * (belfry ? 0.62 : single ? 0.46 : f === 0 ? 0.42 : main ? 0.66 : 0.5), tower && !belfry ? 1.1 : single ? 6.4 : 4.2);
      if (height < 0.5 || width < 0.3) continue;
      for (let c = 0; c < bays; c++) {
        if (f === 0 && c === door) continue;
        const middle = 0.4 + (c + 0.5) * bay,
          lit = (Math.imul(h ^ (c * 73 + f * 151 + k * 283 + 1), 2654435761) >>> 0) % 2 === 0;
        window(mesh, e.a, e.b, out, middle, width, foot + sill, height, f === 0 && !belfry && !single ? 'tall' : head, lit ? LIT_WINDOW : OPENING);
      }
    }
    if (door >= 0) {
      const middle = 0.4 + (door + 0.5) * bay,
        front = !doors++ && !tower,
        half = Math.min(front ? 0.95 : 0.55, 0.36 * bay, 0.4 * e.l),
        tall = Math.min(front ? 3.1 : 2.2, storey * 0.78);
      facadeDoor(mesh, e.a, e.b, out, middle - half, middle + half, foot + 0.02, foot + tall, OFF_M, (h >>> 9) % 4 ? LIT_WINDOW : OPENING);
    }
  });
}

/** One window, its head over the spring line: the arch takes its rise from the height it is given. */
function window(mesh: RoofBuilder, a: Point, b: Point, out: number, middle: number, width: number, z: number, height: number, head: Head, material: string): void {
  const half = width / 2,
    rise = head === 'tall' ? 0 : Math.min(half * (head === 'pointed' ? 1.35 : 1), height * 0.45),
    spring = z + height - rise;
  facadeQuad(mesh, a, b, out, middle - half, middle + half, z, spring, OFF_M, material);
  if (!rise) return;
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1,
    ux = (b.x - a.x) / l,
    uy = (b.y - a.y) / l;
  const curve = Array.from({ length: ARCH_STEPS + 1 }, (_, k): [number, number] => {
    const t = k / ARCH_STEPS,
      side = Math.cos(Math.PI * t),
      // Two arcs that meet at a point, or a half circle.
      up = head === 'pointed' ? Math.sqrt(Math.max(0, 1 - Math.abs(side) ** 1.5)) * (1 - 0.16 * (1 - Math.abs(2 * t - 1))) : Math.sin(Math.PI * t);
    return [middle + half * side, spring + rise * up];
  });
  mesh.face(
    curve.map(([s, up]) => ({ x: a.x + ux * s + uy * out * OFF_M, y: a.y + uy * s - ux * out * OFF_M, z: up })),
    material,
  );
}
