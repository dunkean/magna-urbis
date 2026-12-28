import { CITY3D_LEVEL_M } from './city3d/massing';
import { facadeEdge, facadeOpenings } from './houseFronts';
import type { BuildingVector, OverviewVolume } from './urbanBuildingGeometry';

type Quad = (a: BuildingVector, b: BuildingVector, c: BuildingVector, d: BuildingVector, material: string) => void;
const wood = 'city3d:detail:oak@604431';

/** The silhouette has one continuous wall. Successive window sills give its actual storey spacing. */
export function wallFrame(volume: OverviewVolume, mode: 'upper' | 'full', winding: number, quad: Quad): void {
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
    const cuts = openings
      .filter(onEdge)
      .map(o => ({ ...o, left: along(o) - o.width / 2, right: along(o) + o.width / 2 }))
      .sort((a, b) => a.left - b.left);
    const at = (x: number, z: number): BuildingVector => [a.x + ux * x + nx * 0.025, a.y + uy * x + ny * 0.025, z];
    const board = (l: number, r: number, z: number, top: number, rise = 0) => {
      if (r <= l) return;
      const p = at(l, z),
        q = at(r, z + rise),
        s = at(r, top + rise),
        t = at(l, top);
      if (winding > 0) quad(p, q, s, t, wood);
      else quad(q, p, t, s, wood);
    };
    const rail = (z: number, top: number) => {
      let x = 0;
      for (const cut of cuts) {
        if (cut.top <= z || cut.bottom >= top) continue;
        board(x, cut.left, z, top);
        x = Math.max(x, cut.right);
      }
      board(x, len, z, top);
    };
    const r = Math.min(0.075, storey * 0.028);
    for (let floor = first; floor < floors; floor++) {
      const bottom = base + floor * storey,
        top = bottom + storey,
        row = cuts.filter(o => o.top > bottom && o.bottom < top);
      if (floor === first) rail(bottom, bottom + 2 * r);
      rail(top - 2 * r, top);
      const foot = floor === first ? bottom + 2 * r : bottom,
        head = top - 2 * r,
        sill = Math.max(foot, row.find(o => !o.door)?.bottom ?? bottom + storey * 0.32);
      if (sill > foot + 2 * r) rail(sill - 1.5 * r, sill);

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
        const bays = Math.ceil((mark - last) / 2.2),
          span = (mark - last) / bays;
        for (let j = 0; j < bays; j++) {
          const left = last + j * span,
            right = left + span;
          post(right);
          if (len - 2 * right >= 2 * r) post(len - right);
          if (braced || span < 0.55 || head - sill < 0.55 || !clear(left - r, right + r) || !clear(len - right - r, len - left + r)) continue;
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
