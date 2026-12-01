import type { ActivitySite } from '../../../rust/bridge/settlements';
import type { Layout, Partition, Shape, Street } from '../../../rust/bridge/urban';
import type { PlacementBatch } from '../../../rust/bridge/urbanArchitecture';
import { areaWithHoles } from '../gen/geo/poly';
import type { LandArea, PolyH } from '../gen/types';

const WORK_GROUND = new Set(['excavation', 'industrial_ground', 'landing']);
const WORK_INSTALLATIONS = new Set(['ore_spoil_heap', 'slag_heap', 'ore_washing_pit', 'salt_pans', 'mill_leat', 'mill_weir']);
const WORK_SITES = new Set(['forest_sawmill', 'hardrock_mine', 'stone_quarry', 'clay_brickyard', 'saltworks', 'river_watermill', 'windmill_site', 'fantasy_dwarven_mine', 'urban_harbour_quarter', 'paper_mill_site', 'tide_mill_site']);

/** Physical ground and footprints from accepted activity sites and network nodes. */
export function activityLandReserve(sites: readonly ActivitySite[]): PolyH[] {
  return sites.flatMap(site => {
    const rings = site.installations
      .filter(ground => ground.closed && (WORK_GROUND.has(ground.kind) || WORK_INSTALLATIONS.has(ground.archetype)))
      .map(ground => ground.points);
    if (WORK_SITES.has(site.template)) rings.push(...site.buildings.map(building => building.ring));
    return rings.filter(ring => ring.length >= 3).map(outer => ({ outer, holes: [] }));
  });
}

const NON_PUBLIC_STREET = new Set(['boundary', 'wall-lane', 'private', 'collective']);
const PAVED_BLOCK = new Set(['place', 'plaza', 'square', 'market', 'court', 'parking']);

function hasPublicStreet(streets: Street[], index: number | null | undefined): boolean {
  const street = index == null ? undefined : streets[index];
  return !!street && street.path.length > 1 && !NON_PUBLIC_STREET.has(street.role);
}

/** Minimum caliper width is orientation-independent. */
function hasParkWidth(shape: Shape): boolean {
  const vertices = shape.outer;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i],
      b = vertices[(i + 1) % vertices.length],
      dx = b.x - a.x,
      dy = b.y - a.y,
      length = Math.hypot(dx, dy);
    if (!length) continue;
    let lo = 0,
      hi = 0;
    for (const p of vertices) {
      const t = (dx * (p.y - a.y) - dy * (p.x - a.x)) / length;
      lo = Math.min(lo, t);
      hi = Math.max(hi, t);
    }
    if (hi - lo < 12) return false;
  }
  return true;
}

/** Project accepted cadastral green uses into the existing land-use surfaces. */
export function urbanGreenAreas(
  layout: Layout,
  partition: Partition,
  scene?: Pick<PlacementBatch, 'buildings' | 'open_spaces' | 'refusals'>,
): LandArea[] {
  const programme = partition.programme ?? layout.programme;
  if (!programme) return [];
  const parcels = new Map(partition.parcels.map(parcel => [parcel.id, parcel]));
  const allocations = new Map(programme.allocations.map(allocation => [allocation.parcelId, allocation]));
  const reservations = new Map(programme.reservations.map(reservation => [reservation.block, reservation]));
  const rejected = new Set([
    ...(scene?.refusals.map(refusal => refusal.parcel_id) ?? []),
    ...(scene?.open_spaces.filter(space => space.deficit).map(space => space.parcel_id) ?? []),
  ]);
  const built = new Set(scene?.buildings.map(building => building.parcel_id));
  const blocks = partition.prepared?.blocks ?? layout.blocks;
  const areas: LandArea[] = [];
  for (const parcel of partition.parcels) {
    const id = parcel.id;
    if (!id || rejected.has(id) || built.has(id) || PAVED_BLOCK.has(blocks[parcel.block]?.kind.split(':')[0] ?? '')) continue;
    if (!['garden', 'reserve', 'common'].includes(parcel.use)) continue;
    const { shape, access } = parcel;
    if (parcel.use === 'garden' && parcel.reason === 'attached-rear-land' && access?.kind === 'attached') {
      const residentialOwner = parcel.parentIds?.some(owner => {
        const parent = parcels.get(owner);
        const programme = allocations.get(owner);
        return (parent?.use === 'plot' || parent?.use === 'compound')
          && programme?.unit === 'domesticUnits' && !!programme.role?.startsWith('dwelling')
          && !rejected.has(owner) && (!scene || built.has(owner));
      });
      if (residentialOwner) areas.push({ kind: 'garden', poly: shape.outer, holes: shape.holes });
      continue;
    }

    const allocation = allocations.get(id);
    const role = allocation?.role;
    if (role !== 'open.garden' && role !== 'open.common' && role !== 'open.park') continue;
    const reservation = reservations.get(parcel.block);
    const reserved = reservation?.demandId === allocation?.demandId;
    // The automatic remainder allocation has the same role as a deliberate garden.
    const civic = reserved || role === 'open.park' || (role === 'open.common' && parcel.use === 'common') || allocation?.demandId.endsWith('/demand/enclosed-open');
    if (!civic) continue;
    const publicFront = access?.kind === 'public' && access.frontLength > 0 && hasPublicStreet(layout.streets, access.street);
    const reservedFront = reserved && !!reservation && reservation.frontage > 0 && hasPublicStreet(layout.streets, reservation.street);
    if (!publicFront && !reservedFront) continue;

    const park = areaWithHoles(shape.outer, shape.holes) >= 800 && hasParkWidth(shape);
    areas.push({ kind: park ? 'meadow' : 'garden', poly: shape.outer, holes: shape.holes });
  }
  return areas;
}
