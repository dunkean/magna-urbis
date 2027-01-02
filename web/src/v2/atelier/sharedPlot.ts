import type { PlacedBuilding } from '../../../../rust/bridge/urbanArchitecture';
import { getLanguage } from '../i18n';
import { HouseFitError } from '../urbanEditOptions';
import { clip, size } from './planFootprint';
import { hairline, offset, projectionOffset, type Plot } from './plotLimit';
import type { Design, Point, Shape } from './types';

// A cellar can extend beyond the walls shown on the map. Retain its
// projection alongside the workshop frame without rendering it as a roof.
export function cellarLand(d: Design, center: Point, angle: number): Shape[] {
  if (!d.basements) return [];
  const delta = projectionOffset(d);
  const move = (p: Point) => offset(center, { x: p.x - delta.x, y: p.y - delta.y }, angle);
  return d.levels.slice(0, d.basements).flatMap(l => l.parts.map(p => ({ outer: p.outer.map(move), holes: p.holes.map(r => r.map(move)) })));
}

function occupied(b: PlacedBuilding): Shape[] {
  const below = (b as { programme?: { workshopCellars?: Shape[] } }).programme?.workshopCellars;
  return below?.length ? b.footprint.concat(below) : b.footprint;
}

/** The land a building may take: its lot without the other buildings of the lot, and the ground it stands on already, were it a little outside. */
export function editingPlot(shape: Shape, home: PlacedBuilding, buildings: readonly PlacedBuilding[]): Plot {
  const peers = buildings.filter(b => b.parcel_id === home.parcel_id && b.id !== home.id);
  const current = occupied(home),
    lot = hairline(clip(current, [shape], 'difference')) ? [shape] : clip([shape], current, 'union');
  if (!peers.length && lot.length === 1) return lot[0];
  const land = peers.length ? clip(lot, peers.flatMap(occupied), 'difference') : lot;
  const ranked = land.map(cell => ({ cell, overlap: size(clip([cell], current, 'intersection')) })).sort((a, b) => b.overlap - a.overlap || size([b.cell]) - size([a.cell]));
  if (!ranked.length) throw new HouseFitError(getLanguage() === 'fr' ? 'Toute la parcelle est occupée.' : 'The entire plot is occupied.');
  // A wall across the lot can separate the house from its own outbuilding.
  // Don't offer unrelated pockets such as another household's enclosed yard.
  const wings = ranked
    .slice(1)
    .filter(r => r.overlap > 1e-8)
    .map(r => r.cell);
  return { ...ranked[0].cell, neighbours: peers.length, wings };
}

// Validate saved edits together, not against the neighbours' old locations.
// If a street change invalidated one, its original footprint becomes occupied
// again, which can invalidate another edit. Each retry removes a candidate.
export function checkSharedEdits(siblings: PlacedBuilding[], changes: Map<PlacedBuilding, PlacedBuilding>) {
  for (;;) {
    const rejected: PlacedBuilding[] = [];
    for (const b of siblings) {
      const proposed = changes.get(b);
      if (!proposed) continue;
      const others = siblings.filter(peer => peer.id !== b.id).flatMap(peer => occupied(changes.get(peer) ?? peer));
      try {
        if (others.length && !hairline(clip(occupied(proposed), others, 'intersection'))) rejected.push(b);
      } catch {
        rejected.push(b);
      }
    }
    if (!rejected.length) return;
    for (const b of rejected) changes.delete(b);
  }
}
