/** What the volumes of a building hide of one another: a window behind the roof of a lean-to, a store that stands on nothing. */
import type { Point, Vertex3 } from '../../../../rust/bridge/housesContract';
import { withVolumeFaces, type ResolvedVolume } from '../cityMassing';
import { openKind } from './openHall';
import { inRing } from './roofGeometry';

const reaches = (v: ResolvedVolume): [number, number, number, number] => {
  const xs = v.shape.outer.map(p => p.x),
    ys = v.shape.outer.map(p => p.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};
/** Tells each volume which other ones touch it. */
export function setBeside(volumes: readonly ResolvedVolume[]): void {
  const solid = volumes.filter(v => !v.minor && !v.plan && !v.tree);
  if (solid.length < 2) return;
  const boxes = solid.map(reaches);
  solid.forEach((v, i) => {
    const a = boxes[i],
      near = solid.filter((_, j) => j !== i && boxes[j][0] < a[2] + 0.4 && boxes[j][2] > a[0] - 0.4 && boxes[j][1] < a[3] + 0.4 && boxes[j][3] > a[1] - 0.4);
    if (near.length) v.beside = near;
  });
}

const decoded = new WeakMap<ResolvedVolume, readonly Vertex3[][]>();
/** Height of the top of a volume over a point of it, above its ground. */
function topAt(v: ResolvedVolume, p: Point): number {
  let pans = decoded.get(v);
  if (!pans) decoded.set(v, (pans = withVolumeFaces(v).pans ?? []));
  for (const pan of pans) {
    if (!inRing(pan, p)) continue;
    const [a, b] = pan;
    for (const c of pan.slice(2)) {
      const det = (b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y);
      if (Math.abs(det) < 1e-3) continue;
      const s = ((p.x - a.x) * (c.y - a.y) - (c.x - a.x) * (p.y - a.y)) / det,
        t = ((b.x - a.x) * (p.y - a.y) - (p.x - a.x) * (b.y - a.y)) / det;
      return a.z + s * (b.z - a.z) + t * (c.z - a.z);
    }
  }
  return v.eave_m + (v.roof === 'flat' ? (v.detail?.parapet_m ?? 0) : 0);
}
/** Whether another volume stands just before a wall point between two heights above the ground. */
export const standsBefore = (v: ResolvedVolume, p: Point, low: number, high: number): boolean => !!v.beside?.some(w => (w.base_m ?? 0) < high && inRing(w.shape.outer, p) && topAt(w, p) > low);
/** Whether a door at a wall point would open on the wall of another volume: people walk under a gallery on posts or arches. */
export const shutBefore = (v: ResolvedVolume, p: Point, low: number, high: number): boolean => !!v.beside?.some(w => !openKind(w) && (w.base_m ?? 0) < high && inRing(w.shape.outer, p) && topAt(w, p) > low);
/** A store raised above the ground that no other volume carries: it stands on stones. */
export function onStones(v: ResolvedVolume): boolean {
  if (!v.base_m || v.minor) return false;
  const ring = v.shape.outer,
    middle = { x: ring.reduce((n, p) => n + p.x, 0) / ring.length, y: ring.reduce((n, p) => n + p.y, 0) / ring.length };
  return !v.beside?.some(w => (w.base_m ?? 0) < v.base_m! - 0.1 && w.eave_m + w.rise_m > v.base_m! - 0.3 && inRing(w.shape.outer, middle));
}
