import { bbox } from '../../gen/core/geom';
import { t } from './catalogue';
import { combine } from './geometry';
import { clip } from './planFootprint';
import type { Design, Level, Part } from './types';

/** A click on a joined roof selects its whole group, even after an upper floor
 * has cut the surface into separate visible pieces. */
export function members(level: Level, ids: string[]): Part[] {
  const selected = level.parts.filter(p => ids.includes(p.id));
  const groups = new Set(selected.flatMap(p => (p.roofGroup ? [p.roofGroup] : [])));
  return level.parts.filter(p => selected.includes(p) || (p.roofGroup && groups.has(p.roofGroup)));
}

export function mergeRoofs(level: Level, ids: string[], group: string): void {
  const parts = members(level, ids);
  const first = parts.find(p => p.id === ids[0]);
  if (!first || new Set(ids).size < 2 || ids.some(id => !parts.some(p => p.id === id))) throw Error(t('Sélectionnez au moins deux toitures du même étage.', 'Select at least two roofs on this floor.'));
  if (!group.trim() || level.parts.some(p => p.roofGroup === group && !parts.includes(p))) throw Error(t('Identifiant de toiture indisponible.', 'Roof group ID unavailable.'));
  if (parts.some(p => (p.extra ?? 0) !== (first.extra ?? 0))) throw Error(t('Les toitures doivent avoir la même surélévation.', 'Roofs must have the same extra wall height.'));
  if (combine(parts, [], 'union').length !== 1) throw Error(t('Les toitures doivent partager un bord. Un angle seul ne suffit pas.', 'Roofs must share an edge. A corner alone is not enough.'));

  const { roof, pitch, turn } = first;
  for (const p of parts) Object.assign(p, { roofGroup: group, roof, pitch, turn, coverMaterial: first.coverMaterial });
}

export function splitRoofs(level: Level, ids: string[]): void {
  for (const part of members(level, ids)) delete part.roofGroup;
}

/** Only combine eaves at the same height. A footprint edit can disconnect a
 * group, so keep every component returned by the MU polygon operations. */
function roofGroups(level: Level): Part[][] {
  const groups = new Map<string, Part[]>();
  for (const p of level.parts) {
    const key = p.roofGroup ? `group:${p.extra ?? 0}:${p.roofGroup}` : `part:${p.id}`;
    const group = groups.get(key);
    if (group) group.push(p);
    else groups.set(key, [p]);
  }
  return [...groups.values()];
}

/** A temporary limit above this eave for a bridge or projecting upper floor.
 * It never changes the saved pitch, so moving a volume restores the full roof. */
export interface RoofSurface extends Part {
  clearance?: number;
}

/** Plan and scene share the same derived surfaces. A split contour keeps a
 * source part ID for picking. No roof operation changes the floor or its rooms. */
export function roofSurfaces(d: Design, index: number): RoofSurface[] {
  if (index < (d.basements ?? 0)) return [];
  const level = d.levels[index];
  if (!level) return [];
  let base = 0;
  const above = d.levels.slice(index + 1).flatMap(upper => {
    const masses = upper.parts.map(part => ({ part, base, bounds: bbox(part.outer) }));
    base += upper.height;
    return masses;
  });
  return roofGroups(level).flatMap(parts => {
    const extra = parts[0].extra ?? 0;
    const taller = level.parts.filter(p => (p.extra ?? 0) > extra).map(part => ({ part, base: 0, bounds: bbox(part.outer) }));
    const outlines = parts.length === 1 ? parts : combine(parts, [], 'union');
    return outlines.flatMap(outline => {
      const { minX, minY, maxX, maxY } = bbox(outline.outer);
      const nearby = [...taller, ...above].filter(({ bounds: b }) => b.minX <= maxX && b.maxX >= minX && b.minY <= maxY && b.maxY >= minY);
      const blocking = nearby.filter(m => m.base <= extra + 1e-7).map(m => m.part);
      const pieces = blocking.length ? clip([outline], blocking, 'difference') : [outline];
      if (!pieces.length) return [];

      // Neighbouring raised walls can share a seam even where the cut took
      // nothing away. A separate building on the same level stays pitched.
      const setback = parts[0].roof === 'auto' && blocking.some(p => combine([outline], [p], 'union').length === 1);
      const overhangs = nearby.filter(m => m.base > extra + 1e-7);
      return pieces.map(piece => {
        const source = parts.length === 1 ? parts[0] : (parts.find(p => clip([piece], [p], 'intersection').length) ?? parts[0]);
        const surface: RoofSurface = { ...source, outer: piece.outer, holes: piece.holes };
        const overhead = overhangs.find(m => clip([piece], [m.part], 'intersection').length);
        if (overhead) surface.clearance = overhead.base - extra;
        if (source.roof === 'auto' && (setback || overhead)) surface.roof = 'flat';
        return surface;
      });
    });
  });
}
