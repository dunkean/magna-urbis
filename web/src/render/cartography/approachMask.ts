import type { Layout } from '../../../../rust/bridge/urban';
import type { World } from '../../gen/types';
import { bbox } from '../../gen/core/geom';
import { unionMany } from '../../gen/geo/bool';
import { GridIndex } from '../../gen/geo/spatial';
import { retainedStreetJoins, roadSurface } from '../roadSurface';
import { addRing } from './geometry';

/** The clipped regional centrelines already stop at the urban ownership boundary. Their width can still
 * cover a town approach on either side of that line. Exclude the union of the incident town ribbons once. */
export function approachMask(world: Pick<World, 'roads' | 'mapSize'>, layouts: readonly Layout[]) {
  const paths = new WeakMap<new () => Path2D, Path2D>();
  const regional = new GridIndex<boolean>(64);
  let margin = 0;
  for (const road of world.roads ?? []) {
    margin = Math.max(margin, road.width / 2);
    for (let i = 1; i < road.path.length; i++) regional.insertSegThin(road.path[i - 1], road.path[i], true);
  }
  const streets = layouts
    .flatMap(layout => {
      const joined = retainedStreetJoins(layout.streets);
      return layout.streets.map((street, i) => ({ role: street.role, rank: street.rank, path: joined[i].path, widths: joined[i].pathWidths }));
    })
    .filter(street => {
      // Primary approaches persist through every town LOD, including the coarse drape.
      if (street.rank > 1 && street.role !== 'approach' && street.role !== 'regional') return false;
      return street.path.some((b, i, path) => {
        if (!i) return false;
        const a = path[i - 1],
          pad = margin + Math.max(street.widths[i - 1] ?? 0, street.widths[i] ?? 0) / 2 + 2;
        return regional.query(Math.min(a.x, b.x) - pad, Math.min(a.y, b.y) - pad, Math.max(a.x, b.x) + pad, Math.max(a.y, b.y) + pad).length > 0;
      });
    });
  const pieces = unionMany(
    roadSurface(streets)
      .map(piece => piece.ring)
      .filter(ring => {
        const b = bbox(ring),
          pad = margin + 2;
        return regional.query(b.minX - pad, b.minY - pad, b.maxX + pad, b.maxY + pad).length > 0;
      }),
  );
  return (P: new () => Path2D): Path2D | undefined => {
    if (!pieces.length) return;
    let path = paths.get(P);
    if (!path) {
      path = new P();
      path.rect(0, 0, world.mapSize, world.mapSize);
      for (const piece of pieces) {
        addRing(path, piece.outer);
        for (const hole of piece.holes) addRing(path, hole);
      }
      paths.set(P, path);
    }
    return path;
  };
}
