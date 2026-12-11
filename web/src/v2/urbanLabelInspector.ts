/** From a name of the names panel to the inspector of the city object it names (building, parcel, block, quarter),
 * found by the object's identity: the label may have been moved away from it. */
import type { World } from '../gen/types';
import { inscribed } from '../gen/geo/poly';
import { blockEditId } from '../../../rust/bridge/urbanBlockEdits';
import { townUrban } from './edits';
import { nativeCityRecords } from './nativeProducts';
import type { PageActions } from './page/contract';

type Kind = 'building' | 'parcel' | 'block' | 'quarter';
export interface UrbanLabelAddress {
  /** `urban`: a native candidate; `classic`: a TypeScript-town candidate (by index); `attached`: an author label bound to the object. */
  source: 'urban' | 'classic' | 'attached';
  town: string;
  kind: Kind;
  identity: string;
  /** The native layout or partition the identity belongs to. */
  product?: string;
}
const editable = (kind: string): kind is Kind => kind === 'building' || kind === 'parcel' || kind === 'block' || kind === 'quarter';

/** The object a label id names, as written by mapLabels.ts nativeLabelCandidates or subdivisionLabel.ts. */
export function urbanLabelAddress(id: string): UrbanLabelAddress | undefined {
  if (!/^(urban:|classic:|free:entity:)/.test(id)) return;
  let parts: string[];
  try {
    parts = id.split(':').map(decodeURIComponent);
  } catch {
    return;
  }
  if (parts[0] === 'classic') {
    const [, town, kind, identity] = parts.length === 3 ? ['classic', 'main', ...parts.slice(1)] : parts;
    if (parts.length <= 4 && town && editable(kind) && /^\d+$/.test(identity)) return { source: 'classic', town, kind, identity };
  } else if (parts[0] === 'free') {
    const [, , town, kind, identity] = parts;
    if (parts.length === 5 && town && editable(kind)) return { source: 'attached', town, kind, identity };
  } else {
    const [, town, kind, product, identity] = parts;
    if (kind === 'building' && parts.length === 4) return { source: 'urban', town, kind, identity: product };
    if ((kind === 'quarter' || kind === 'parcel') && parts.length === 5) return { source: 'urban', town, kind, product, identity };
  }
}

/** Opens the inspector of the addressed object and focuses the map on it. False: the object is not in this world
 * (another layout, a stage not built yet). */
export function inspectUrbanLabel(world: World, address: UrbanLabelAddress, actions: Pick<PageActions, 'showBuilding' | 'inspectSubdivision'>, focus: (point: { x: number; y: number }) => void): boolean {
  const { kind, identity, product, source } = address;
  const town = address.town === 'main' ? (world.settlements?.find(s => s.main)?.key ?? address.town) : address.town;
  const urban = townUrban(world, town);
  if (!urban) return false;
  const native = nativeCityRecords(world)?.[town],
    layout = native?.layouts[0],
    partition = native?.partitions?.[0];
  let index = /^\d+$/.test(identity) ? Number(identity) : -1;
  if (kind === 'building') {
    if (source === 'urban' || (source === 'attached' && index < 0)) index = urban.buildings.findIndex((b, i) => ((b as { nativeId?: string }).nativeId ?? native?.buildingIds?.[i]) === identity);
    const building = urban.buildings[index];
    if (!building?.poly.length) return false;
    actions.showBuilding({ settlement: town, index, building });
    focus(inscribed(building.poly, building.courtyards).c);
    return true;
  }
  if (product && product !== (kind === 'parcel' ? partition?.key : layout?.key)) return false;
  if (kind === 'block' && layout && source === 'attached' && index < 0) index = layout.blocks.findIndex(b => b.kind !== 'deleted' && blockEditId(layout, b.shape) === identity);
  else if (kind === 'parcel' && source !== 'classic') index = urban.parcels.findIndex((p, i) => (p.nativeId ?? partition?.parcels[i]?.id ?? String(i)) === identity);
  else if (kind === 'quarter' && source === 'attached' && index < 0) index = urban.quarters.findIndex(q => q.nativeId === identity);
  const shape = kind === 'quarter' ? urban.quarters[index]?.poly : kind === 'parcel' ? (partition?.parcels[index]?.shape ?? { outer: urban.parcels[index]?.poly, holes: [] }) : (layout?.blocks[index]?.shape ?? { outer: urban.blocks[index], holes: [] });
  if (!shape?.outer?.length) return false;
  // The inspector finds the object by its own id where it has one, else at a point inside it.
  const point = inscribed(shape.outer, shape.holes ?? []).c,
    id = kind === 'quarter' ? urban.quarters[index]?.nativeId : kind === 'parcel' ? urban.parcels[index]?.nativeId : undefined;
  if (!actions.inspectSubdivision(kind, point, town, id)) return false;
  focus(point);
  return true;
}
