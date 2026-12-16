import type { Layout, Partition, Point } from '../../../rust/bridge/urban';
import type { LayoutConfig, ParcelConfig } from '../../../rust/bridge/urbanConfig';
import { pointInRing } from '../gen/geo/poly';
import type { historyAt } from './townTimeline';

type Stage = ReturnType<typeof historyAt>;

/** Only event boundaries need an intermediate plan. No intervening cadastral,
 * programme or architecture requests. Always approach a change under the
 * previous culture, then apply it to that exact footprint. */
export async function planWithEvents(from: number, layout: Layout, target: number, base: LayoutConfig, milestones: Stage['milestones'], draw: (n: number, config: LayoutConfig) => Promise<Layout>) {
  let config = base;
  async function advance(n: number) {
    const next = await draw(n, { ...config, growthBase: { from, layout } });
    if (next.structure?.growth?.from !== from) throw new Error('The urban engine did not apply the historical plan.');
    from = n;
    layout = next;
  }
  for (const { peak, event } of milestones) {
    if (peak > from) await advance(peak);
    if (event.kind === 'checkpoint') continue;
    if (event.kind === 'culture') {
      if (layout.culture === event.culture) continue;
      config = { ...config, culture: event.culture, recipe: 'auto', preset: 'culture', tissue: 'culture' };
      await advance(peak);
    } else if (event.remove) {
      const wall = event.remove;
      if (!layout.enclosures?.some(e => e.edit_key === wall)) throw new Error('The dated wall is missing from this plan.');
      const overrides = config.overrides;
      config = { ...config, fortification: 'none', overrides: { ...config.overrides, walls: { ...config.overrides?.walls, [wall]: { present: false } } } };
      await advance(peak);
      config = { ...config, overrides };
      if (layout.enclosures?.some(e => e.edit_key === wall)) throw new Error('The dated wall could not be removed.');
    } else {
      config = { ...config, fortification: 'wall' };
      const before = layout.enclosures?.length ?? 0;
      await advance(peak);
      if ((layout.enclosures?.length ?? 0) <= before) throw new Error('No new enclosure fits the existing settlement.');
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
