import { CITY3D_LEVEL_M } from './city3d/massing';
import { facadeEdge, facadeOpenings } from './houseFronts';
import type { BuildingVector, OverviewVolume } from './urbanBuildingGeometry';

type Quad = (a: BuildingVector, b: BuildingVector, c: BuildingVector, d: BuildingVector, material: string) => void;
const wood = 'city3d:detail:oak@604431';
/** The low wall under a timber frame, and what fills the slope below it. */
export const RUBBLE = 'city3d:wall:stone@8f8878';
/** An uneven draw in -0.5 to 0.5 for the post `k` of one wall. */
const uneven = (k: number, x: number, y: number): number => (((Math.imul(k + 1, 0x9e3779b1) ^ Math.imul(Math.round(x * 8), 0x85ebca6b) ^ Math.imul(Math.round(y * 8), 0xc2b2ae35)) >>> 9) % 1000) / 1000 - 0.5;

/** The silhouette has one continuous wall. Successive window sills give its actual storey spacing. */
export function wallFrame(volume: OverviewVolume, mode: 'upper' | 'full', winding: number, quad: Quad, bare?: OverviewVolume['bareFrame']): void {
  const ring = volume.footprint[0].outer,
    openings = facadeOpenings(volume),
    base = volume.z_m,
    height = volume.wall_height_m;
  const sills = openings
    .filter(o => !o.door && o.bottom > base)
    .map(o => o.bottom)
    .sort((a, b) => a - b);
  const next = sills.find(z => z > sills[0] + 0.5),
    floors = Math.max(1, Math.round(height / (next === undefined ? CITY3D_LEVEL_M : next - sills[0]))),
    storey = height / floors,
    first = mode === 'full' ? 0 : 1;
  if (floors <= first) return;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      { ux, uy, nx, ny, len, onEdge, along } = facadeEdge(a, ring[(i + 1) % ring.length], winding);
    if (len < 0.6) continue;
    // Towards the neighbours and the yard a wall has its corner posts, its floors and few studs, without a brace.
    const shown = !bare || bare.fronts.some(f => f[0] * nx + f[1] * ny > 0.7),
      studs = !bare ? 2.2 : shown ? bare.studs : 2.6,
      close = studs < 0.8 || !shown;
    const cuts = openings
      .filter(onEdge)
      .map(o => ({ ...o, left: along(o) - o.width / 2, right: along(o) + o.width / 2 }))
      .sort((a, b) => a.left - b.left);
    const proud = bare?.proud ?? 0.025,
      at = (x: number, z: number): BuildingVector => [a.x + ux * x + nx * proud, a.y + uy * x + ny * proud, z],
      wall = ([x, y, z]: BuildingVector): BuildingVector => [x - nx * proud, y - ny * proud, z];
    const board = (l: number, r: number, z: number, top: number, rise = 0, material = wood) => {
      if (r <= l) return;
      const p = at(l, z),
        q = at(r, z + rise),
        s = at(r, top + rise),
        t = at(l, top);
      const face = winding > 0 ? [p, q, s, t] : [q, p, t, s];
      quad(face[0], face[1], face[2], face[3], material);
      // Seen close, the sides of the timber too: they hold its shadow.
      if (bare?.proud) face.forEach((v, k) => quad(v, wall(v), wall(face[(k + 1) % 4]), face[(k + 1) % 4], material));
    };
    const rail = (z: number, top: number, material = wood) => {
      let x = 0;
      for (const cut of cuts) {
        if (cut.top <= z || cut.bottom >= top) continue;
        board(x, cut.left, z, top, 0, material);
        x = Math.max(x, cut.right);
      }
      board(x, len, z, top, 0, material);
    };
    const r = Math.min(0.075, storey * 0.028);
    for (let floor = first; floor < floors; floor++) {
      const bottom = base + floor * storey,
        top = bottom + storey,
        // The frame keeps its feet dry on a low wall of stone.
        dry = bare && floor === first && volume.foundation && Math.abs(volume.foundation.z_max_m - base) < 0.01 ? 0.34 : 0,
        row = cuts.filter(o => o.top > bottom && o.bottom < top);
      if (dry) rail(bottom, bottom + dry, RUBBLE);
      if (floor === first) rail(bottom + dry, bottom + dry + 2 * r);
      rail(top - 2 * r, top);
      const foot = floor === first ? bottom + dry + 2 * r : bottom,
        head = top - 2 * r,
        sill = Math.max(foot, row.find(o => !o.door)?.bottom ?? bottom + storey * 0.32);
      if (sill > foot + 2 * r && shown) rail(sill - 1.5 * r, sill);

      // Work from both corners towards the centre. A door can interrupt a post on just one side.
      const marks = [len / 2];
      for (const o of row) for (const x of [o.left - r, o.right + r]) marks.push(Math.min(x, len - x));
      marks.sort((a, b) => a - b);
      const clear = (l: number, h: number) => !row.some(o => o.left < h - 1e-6 && o.right > l + 1e-6);
      const post = (x: number) => {
        if (clear(x - r, x + r)) board(x - r, x + r, foot, head);
      };
      post(r);
      post(len - r);
      let last = r,
        braced = false;
      for (const mark of marks) {
        if (mark < last + 2 * r) continue;
        const bays = Math.ceil((mark - last) / studs - 0.2),
          span = (mark - last) / bays;
        for (let j = 0; j < bays; j++) {
          const left = last + j * span,
            right = left + span;
          // No carpenter measured them: each stands a little off its place.
          const off = bare && j < bays - 1 ? span * 0.34 : 0;
          post(right + off * uneven(j + floor * 31, a.x, a.y));
          if (len - 2 * right >= 2 * r) post(len - right + off * uneven(j + floor * 31 + 500, a.x, a.y));
          if (braced || close || span < 0.55 || head - sill < 0.55 || !clear(left - r, right + r) || !clear(len - right - r, len - left + r)) continue;
          const thickness = Math.min(4 * r, 1.4 * r * Math.hypot(1, (head - sill) / span)),
            rise = head - sill - thickness;
          for (const x of [left, len - right]) {
            board(x, x + span, sill, sill + thickness, rise);
            board(x, x + span, sill + rise, head, -rise);
          }
          braced = true;
        }
        last = mark;
      }
    }
  }
}
