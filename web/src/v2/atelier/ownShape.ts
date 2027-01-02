/** Homes drawn from a plan of their own (huts, ships' hulls, burrows, tree houses…), carried through the changes made in the workshop. */
import { orientedBox } from '../../render/city3d/roofGeometry';
import type { MassingPiece } from '../../render/cityMassing';
import type { UrbanBuilding } from '../../gen/types';
import { transformMassing } from '../nativeSceneEdits';
import { patchedPiece } from '../plainMassing';
import type { StandaloneBuilding } from '../standaloneBuildings';
import { cameFrom } from './citySource';
import { clip, size } from './planFootprint';
import type { Design, Point } from './types';

/** How far a home may be stretched or squeezed before another building is drawn in its place. */
const MOST = 2.5;

/** The extent of a ring along a direction and across it, and its middle. */
function extent(ring: readonly Point[], axis: Point) {
  const along = ring.map(p => p.x * axis.x + p.y * axis.y),
    across = ring.map(p => p.y * axis.x - p.x * axis.y),
    [a0, a1, c0, c1] = [Math.min(...along), Math.max(...along), Math.min(...across), Math.max(...across)],
    [a, c] = [(a0 + a1) / 2, (c0 + c1) / 2];
  return { along: a1 - a0, across: c1 - c0, middle: { x: a * axis.x - c * axis.y, y: a * axis.y + c * axis.x } };
}

/** The ring covering the most of `ring`, and how much of it (m²). */
function most(rings: readonly Point[][], ring: Point[]): { ring: Point[]; shared: number } | undefined {
  const all = rings.map(r => ({ ring: r, shared: size(clip([{ outer: r, holes: [] }], [{ outer: ring, holes: [] }], 'intersection')) }));
  return all.length ? all.reduce((a, b) => (b.shared > a.shared ? b : a)) : undefined;
}

/**
 * A body of the building that still has the outline of such a home, longer, deeper or higher, is that home again at its new size. One drawn
 * otherwise, or under another roof, keeps the volumes of the workshop, and so does whatever was added beside it.
 */
export function rebuiltShapes(d: Design, heights: readonly number[], local: (p: Point) => Point, rings: Point[][], pieces: NonNullable<StandaloneBuilding['pieces']>): void {
  const old = d.city?.building;
  if (!old?.pieces?.some(piece => piece.massing.volumes?.some(v => v.plan))) return;
  const before = cameFrom(d);
  if (!before) return;
  const roofs = new Set(d.levels.flatMap(level => level.parts.map(p => JSON.stringify([p.roof, p.pitch, p.turn, p.extra, p.windows, p.coverMaterial].map(v => v ?? null)))));
  const sameRoofs = before.every(level => level.parts.every(part => roofs.has(JSON.stringify(part.slice(2, 8)))));
  const up = heights[heights.length - 1] / before.reduce((sum, level) => sum + level.height, 0);
  if (!sameRoofs || !(up > 1 / MOST && up < MOST)) return;
  old.pieces.forEach((piece, k) => {
    const own = piece.massing.volumes?.find(v => v.plan);
    if (!own) return;
    // The map counts the yard or the mound of such a home with its footprint, the workshop draws its rooms: it is measured against
    // the outline it came with there.
    const home = own.ring.length > 2 ? own.ring.map(([x, y]) => ({ x, y })) : old.rings[k],
      came = most(
        before[0].parts.map(([outer]) => outer),
        home,
      );
    if (!came) return;
    const stood = came.ring.map(local),
      drawn = most(rings, stood),
      axis = orientedBox(stood)?.axis;
    if (!drawn || !axis || drawn.shared < 0.3 * size([{ outer: stood, holes: [] }])) return;
    const best = rings.indexOf(drawn.ring);
    const was = extent(stood, axis),
      is = extent(rings[best], axis),
      [along, across] = [is.along / was.along, is.across / was.across],
      filled = (ring: Point[], e: typeof is) => size([{ outer: ring, holes: [] }]) / (e.along * e.across);
    if (Math.max(along, across, 1 / along, 1 / across) > MOST || Math.abs(filled(rings[best], is) - filled(stood, was)) > 0.06) return;
    const from = extent(came.ring, axis).middle,
      point = (x: number, y: number): [number, number] => {
        const a = ((x - from.x) * axis.x + (y - from.y) * axis.y) * along,
          c = ((y - from.y) * axis.x - (x - from.x) * axis.y) * across;
        return [is.middle.x + a * axis.x - c * axis.y, is.middle.y + a * axis.y + c * axis.x];
      },
      stretch = Math.max(Math.abs(along - 1), Math.abs(across - 1)) > 1e-3 ? { along, across, axis: (Math.atan2(axis.y, axis.x) * 180) / Math.PI } : undefined;
    const moved: MassingPiece = transformMassing(piece.massing, { dx: 0, dy: 0, angle: 0, ...(stretch && { stretch }) }, point),
      same = { height: 1 } as UrbanBuilding;
    pieces[best] = { ...piece, holes: pieces[best].holes, massing: Math.abs(up - 1) < 1e-3 ? moved : patchedPiece(moved, rings[best], same, { ...same, height: up, storeys: heights.length - 1 }) };
  });
}
