/** The street wall of a documented house, carried through the changes made in the workshop. */
import type { MassingPiece } from '../../render/cityMassing';
import { movedRecord, type HouseRecord } from '../../render/houseTypes';
import type { StandaloneBuilding } from '../standaloneBuildings';
import { cameFrom } from './citySource';
import type { Design, Point } from './types';

type Edge = HouseRecord['edge'];
type Fronted = MassingPiece & { front?: HouseRecord };

/** The wall of `ring` that stands where `edge` stood, run the same way: at most 0.6 m before or behind it, and over half of its length. A party
 * wall or a wing may leave corners along it: it goes on as long as its sides do. */
function wallAt(ring: readonly Point[], [x0, y0, x1, y1]: Edge): { edge: Edge; shared: number } | undefined {
  const long = Math.hypot(x1 - x0, y1 - y0) || 1,
    ux = (x1 - x0) / long,
    uy = (y1 - y0) / long,
    along = (p: Point) => (p.x - x0) * ux + (p.y - y0) * uy,
    off = (p: Point) => (p.y - y0) * ux - (p.x - x0) * uy,
    n = ring.length,
    // Which way each side runs along the old wall; 0 when it does not.
    ways = ring.map((a, i) => {
      const b = ring[(i + 1) % n],
        run = along(b) - along(a);
      return Math.max(Math.abs(off(a)), Math.abs(off(b))) > 0.6 || Math.abs(off(a) - off(b)) > Math.max(0.01, 0.05 * Math.abs(run)) ? 0 : Math.sign(run);
    });
  let best: { edge: Edge; shared: number } | undefined;
  for (let i = 0; i < n; i++) {
    if (!ways[i] || ways[(i + n - 1) % n] === ways[i]) continue;
    let last = i;
    while (ways[(last + 1) % n] === ways[i]) last++;
    const ends = [ring[i], ring[(last + 1) % n]],
      [a, b] = ways[i] > 0 ? ends : ends.reverse(),
      shared = Math.min(long, along(b)) - Math.max(0, along(a));
    if (shared >= 0.5 * long && (!best || shared > best.shared)) best = { shared, edge: [a.x, a.y, b.x, b.y] };
  }
  return best;
}

/**
 * Gives the rebuilt pieces the street wall of the house they come from: its type, household and details stay as long as the wall
 * stands, over the storeys it now has. What belonged to the old roof or to another length of wall goes.
 */
export function rebuiltFront(d: Design, heights: readonly number[], local: (p: Point) => Point, rings: readonly Point[][], pieces: NonNullable<StandaloneBuilding['pieces']>): void {
  const old = d.city?.building.pieces?.map(p => (p.massing as Fronted).front).find(Boolean);
  if (!old?.edge || !cameFrom(d)) return;
  const point = (x: number, y: number): [number, number] => {
    const p = local({ x, y });
    return [p.x, p.y];
  };
  const record = movedRecord(old, point);
  let found: { edge: Edge; shared: number; piece: number } | undefined;
  rings.forEach((ring, piece) => {
    const wall = wallAt(ring, record.edge);
    if (wall && (!found || wall.shared > found.shared + 0.01 || (Math.abs(wall.shared - found.shared) <= 0.01 && pieces[piece].massing.floors > pieces[found.piece].massing.floors))) found = { ...wall, piece };
  });
  if (!found) return;
  const mass = pieces[found.piece].massing as Fronted,
    floors = Math.min(mass.floors, heights.length - 1),
    length = (e: Edge) => Math.hypot(e[2] - e[0], e[3] - e[1]),
    sameWall = Math.abs(length(found.edge) - length(record.edge)) < 0.3,
    sameHeight = floors === old.floors && Math.abs(heights[floors] - (old.ground + old.storey * (old.floors - 1))) < 0.3;
  mass.front = {
    ...record,
    edge: found.edge,
    floors,
    ground: heights[1],
    storey: floors > 1 ? (heights[floors] - heights[1]) / (floors - 1) : old.storey,
    // A storey more steps out like the others.
    ...(old.insets && floors !== old.floors && { insets: undefined }),
    ...(!(sameWall && sameHeight) && { rise: undefined, attic: undefined, brisis: undefined, cross: undefined, oriel: undefined, galleries: undefined }),
    ...(!sameWall && { passage: undefined, sides: undefined }),
  };
}
