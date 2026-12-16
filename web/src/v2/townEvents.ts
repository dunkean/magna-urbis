import type { Layout, Partition, Point } from '../../../rust/bridge/urban';
import type { LayoutConfig, ParcelConfig } from '../../../rust/bridge/urbanConfig';
import { pointInRing } from '../gen/geo/poly';
import { drawnCircuitKey, type historyAt } from './townTimeline';

type Stage = ReturnType<typeof historyAt>;

/** Only event boundaries need an intermediate plan. No intervening cadastral,
 * programme or architecture requests. Always approach a change under the
 * previous culture, then apply it to that exact footprint. */
export async function planWithEvents(from: number, layout: Layout, target: number, base: LayoutConfig, milestones: Stage['milestones'], draw: (n: number, config: LayoutConfig) => Promise<Layout>) {
  let config = base;
  async function advance(n: number, growthCircuit?: Point[]) {
    const next = await draw(n, { ...config, ...(growthCircuit && { growthCircuit }), growthBase: { from, layout } });
    if (next.structure?.growth?.from !== from) throw new Error('The urban engine did not apply the historical plan.');
    from = n;
    layout = next;
  }
  for (const { peak, event } of milestones) {
    if (peak > from) await advance(peak);
    if (event.kind === 'checkpoint') continue;
    if (event.kind === 'culture') {
      config = { ...config, culture: event.culture, recipe: 'auto', preset: 'culture', tissue: 'culture' };
    } else if (event.remove) {
      const wall = event.remove;
      if (!layout.enclosures?.some(e => e.edit_key === wall)) throw new Error('The dated wall is missing from this plan.');
      const overrides = config.overrides;
      config = { ...config, fortification: 'none', overrides: { ...config.overrides, walls: { ...config.overrides?.walls, [wall]: { present: false } } } };
      await advance(peak);
      config = { ...config, overrides };
      if (layout.enclosures?.some(e => e.edit_key === wall)) throw new Error('The dated wall could not be removed.');
    } else {
      // A town may have acquired a circuit automatically on the way to
      // the new census. Only a drawn outline explicitly asks for another.
      if (!event.path && layout.enclosures?.some(e => !e.purpose)) continue;
      config = { ...config, fortification: 'wall' };
      const before = layout.enclosures?.length ?? 0;
      await advance(peak, event.path);
      if (!layout.enclosures || layout.enclosures.length <= before) throw new Error('No new enclosure fits the existing settlement.');
      if (event.path) {
        const wall = layout.enclosures[before];
        if (wall.path.length !== event.path.length + 1 || event.path.some((p, i) => Math.hypot(wall.path[i].x - p.x, wall.path[i].y - p.y) > 0.01)) throw new Error('The engine could not preserve the drawn outline.');
        // Keep later retirement events bound to the same wall when a
        // corner moves, even though its geometry hash has changed.
        const enclosures = layout.enclosures.slice();
        enclosures[before] = { ...wall, edit_key: drawnCircuitKey(event) };
        layout = { ...layout, enclosures };
      }
    }
  }
  if (target > from) await advance(target);
  return layout;
}

/** Choose an actual interior point, even when the footprint is concave. */
export function houseAnchor(poly: Point[]): Point {
  const ys = poly.map(p => p.y);
  const y = (Math.min(...ys) + Math.max(...ys)) / 2;
  const cuts: number[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    if (a.y > y !== b.y > y) cuts.push(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y));
  });
  cuts.sort((a, b) => a - b);
  let index = 0;
  for (let i = 2; i + 1 < cuts.length; i += 2) if (cuts[i + 1] - cuts[i] > cuts[index + 1] - cuts[index]) index = i;
  return { x: (cuts[index] + cuts[index + 1]) / 2, y };
}

/** Indexed parcel IDs may change on subdivision. Only a verified spatial
 * match may receive the use. Do not silently relocate it to a neighbour. */
export function datedParcelUses(uses: Stage['uses'], part: Partition, config: ParcelConfig) {
  const byId = new Map(part.parcels.map(p => [p.id, p]));
  const roles = new Map<string, string>();
  for (const e of uses) {
    const inside = (p: Partition['parcels'][number]) => p.id && pointInRing(p.shape.outer, e) && !p.shape.holes.some(h => pointInRing(h, e));
    const exact = byId.get(e.parcelId);
    const id = (exact && inside(exact) ? exact : part.parcels.find(inside))?.id;
    if (!id) throw new Error('No surviving lot contains the dated building.');
    roles.set(id, e.role);
  }
  const parcels = { ...config.overrides?.parcels };
  for (const [id, role] of roles) parcels[id] = { ...parcels[id], role };
  return { config: { ...config, overrides: { ...config.overrides, parcels } }, roles };
}
