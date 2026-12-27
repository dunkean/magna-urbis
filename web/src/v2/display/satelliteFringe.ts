import type { ForestOccupation } from '../../../../rust/bridge/terrainForest';
import type { Layout, Shape } from '../../../../rust/bridge/urban';
import { fillRings } from '../../render/forestClearance';
import { notePatch, unionRect, type GridRect } from '../../render/heightPatch';
import type { RustTownSnapshot } from '../rustUrban';

const TOWN = 7;
// Only the Satellite material texture carries this bit. The shared occupation
// used for tree placement, exports and other looks keeps its original classes.
const VACANT = 128;

function fringe(layout: Layout, area: { phase?: number; zone?: string }): boolean {
  const phase = area.phase === undefined ? undefined : layout.phases?.[area.phase];
  const zone = area.zone ?? phase?.zone;
  return zone === 'edge' || zone === 'faubourg' || phase?.kind === 'faubourg';
}

/** The rural reserve can cover a whole quarter even after the plan releases
 * unbuilt blocks. Mark those gaps as well as standing empty peripheral blocks.
 * The exclusion pass runs last so a neighbouring quarter cannot tint a yard. */
export function satelliteFringe(land: ForestOccupation, cities: readonly Pick<RustTownSnapshot, 'layouts' | 'partitions' | 'scene'>[]): Uint8Array {
  const { x, y, width, n, rgba } = land;
  const cell = width / n;
  let pixels: Uint8Array | undefined, marked: GridRect | undefined;
  const protectedShapes: Shape[] = [];
  function mark(shape: Shape) {
    fillRings([shape.outer, ...shape.holes], x, y, cell, n, (from, to) => {
      for (let i = from * 4 + 2; i < to * 4; i += 4) {
        // The alpha byte is the signed clearance from roads and defensive works.
        if (rgba[i] !== TOWN || rgba[i + 1] <= 128) continue;
        pixels ??= rgba.slice();
        pixels[i] = TOWN | VACANT;
        const texel = i >> 2,
          column = texel % n,
          row = (texel - column) / n;
        if (!marked) marked = { x0: column, y0: row, x1: column, y1: row };
        else if (column < marked.x0 || column > marked.x1 || row < marked.y0 || row > marked.y1) marked = unionRect(marked, { x0: column, y0: row, x1: column, y1: row });
      }
    });
  }
  for (const { layouts, partitions, scene } of cities) {
    if (!scene || !partitions) continue;
    const built = new Set(scene.buildings.map(b => b.parcel_id));
    for (const layout of layouts) {
      const partition = partitions.find(p => p.key === layout.key);
      if (!partition) continue;
      for (const quarter of layout.quarters) if (fringe(layout, quarter)) mark(quarter.shape);
      const occupied = new Set<number>();
      for (const p of partition.parcels) {
        if ((p.id && built.has(p.id)) || ['place', 'market', 'court', 'common'].includes(p.use)) occupied.add(p.block);
      }
      for (const r of (partition.programme ?? layout.programme)?.reservations ?? []) occupied.add(r.block);
      const blocks = partition.prepared?.blocks ?? layout.blocks;
      blocks.forEach((b, i) => {
        if (b.kind === 'deleted') return;
        if ((b.kind === 'block' || b.kind === 'reserve') && fringe(layout, b) && !occupied.has(i)) mark(b.shape);
        else protectedShapes.push(b.shape);
      });
    }
  }
  if (!pixels) return rgba;
  const result = pixels;
  for (const shape of protectedShapes) {
    fillRings([shape.outer, ...shape.holes], x, y, cell, n, (from, to) => {
      for (let i = from * 4 + 2; i < to * 4; i += 4) result[i] = rgba[i];
    });
  }
  // An edited town: the texture follows from the last one through the two grids they were made from.
  notePatch(rgba, result, marked!);
  return result;
}
