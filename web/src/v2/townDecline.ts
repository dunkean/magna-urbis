import type { Partition, UrbanAllocation, UrbanProgramme } from '../../../rust/bridge/urban';
import type { ArchitectureProgramme, HistoricalBuildingCondition, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { townRuin } from './townRuin';
import type { RustTownSnapshot } from './rustUrban';

export interface TownDeclineProtection {
  buildingId?: string;
  parcelId?: string;
}

export interface TownDeclineInput {
  population: number;
  peakPopulation: number;
  /** Exposure during this leg, from 0 for immediate vacancy to 1 for prolonged abandonment. */
  abandonment: number;
  protected?: readonly TownDeclineProtection[];
  /** State at the end of the preceding leg of the same branch. */
  previous?: TownDeclineState;
  /** Earlier occupations after the last peak, without intermediate geometry. */
  steps?: readonly { population: number; abandonment: number }[];
}

export interface TownDeclineLot {
  residents: number;
  households: number;
  condition: HistoricalBuildingCondition;
  exposure: number;
}

export interface TownDeclineState {
  population: number;
  peakPopulation: number;
  residents: number;
  counts: Record<HistoricalBuildingCondition, number>;
  lots: Record<string, TownDeclineLot>;
}

interface HousingLot {
  id: string;
  allocation: UrbanAllocation;
  inhabitants: number;
  households: number;
  protected: boolean;
  phase: number;
  distance: number;
  block: number;
  access: number;
  frontage: number;
}

const housing = (allocation: UrbanAllocation): boolean => (allocation.unit === 'domesticUnits' && ['domestic', 'mixed'].includes(allocation.function)) || (!!allocation.role?.startsWith('housing.') && (allocation.households ?? 0) > 0);
const protectedRole = (role: string | null | undefined): boolean => /^(worship|religious|civic|defen[cs]e|monument|palace|castle|church|temple|funerary)(\.|$)/i.test(role ?? '');
const populationSize = (value: number | undefined): number => (value !== undefined && Number.isFinite(value) ? Math.max(0, value) : 0);
const pointMean = (points: readonly { x: number; y: number }[]) => {
  const sum = points.reduce((p, q) => ({ x: p.x + q.x, y: p.y + q.y }), { x: 0, y: 0 });
  const count = Math.max(1, points.length);
  return { x: sum.x / count, y: sum.y / count };
};

function familySize(programme: UrbanProgramme, peakPopulation: number): number {
  let demand = 0;
  for (const need of programme.demands) {
    if (need.unit !== 'domesticUnits') continue;
    demand += need.requested;
    for (const origin of need.provenance) {
      const size = Number(/profile:([0-9.]+) persons\/domesticUnit/.exec(origin)?.[1]);
      if (size > 0) return size;
    }
  }
  return demand > 0 ? peakPopulation / demand : 4;
}

function protectedUse(building: PlacedBuilding): boolean {
  const programme = (building as PlacedBuilding & { programme?: ArchitectureProgramme }).programme;
  return programme?.landmark === true || !['domestic', 'mixed'].includes(building.function) || protectedRole(programme?.role);
}

function housingLots(peak: RustTownSnapshot, input: TownDeclineInput): HousingLot[] {
  const byParcel = new Map<string, PlacedBuilding[]>();
  for (const building of peak.scene?.buildings ?? []) {
    const members = byParcel.get(building.parcel_id) ?? [];
    members.push(building);
    byParcel.set(building.parcel_id, members);
  }
  const protectedBuildings = new Set(input.protected?.map(ref => ref.buildingId));
  const protectedParcels = new Set(input.protected?.map(ref => ref.parcelId));
  const lots = new Map<string, HousingLot>();
  for (const [site, partition] of (peak.partitions ?? []).entries()) {
    const layout = peak.layouts[site];
    const programme = partition.programme ?? peak.programmePartitions?.[site]?.programme ?? layout?.programme;
    if (!programme) continue;
    const persons = familySize(programme, input.peakPopulation);
    const parcels = new Map(partition.parcels.map(parcel => [parcel.id, parcel]));
    const blocks = partition.prepared?.blocks ?? layout?.blocks;
    const centers = blocks?.map(block => pointMean(block.shape.outer));
    for (const allocation of programme.allocations) {
      if (!housing(allocation) || lots.has(allocation.parcelId)) continue;
      const id = allocation.parcelId;
      const parcel = parcels.get(id);
      const members = byParcel.get(id);
      if (!parcel || !members?.some(building => building.function === allocation.function)) continue;
      const households = populationSize(allocation.households ?? allocation.capacity);
      const inhabitants = populationSize(allocation.residents ?? households * persons);
      if (!inhabitants) continue;
      const block = blocks?.[parcel.block];
      const center = centers?.[parcel.block] ?? pointMean(parcel.shape.outer);
      const origin = layout?.center ?? { x: 0, y: 0 };
      lots.set(id, {
        id,
        allocation,
        inhabitants,
        households,
        protected: protectedParcels.has(id) || allocation.landmark === true || protectedRole(allocation.role) || members.some(building => protectedBuildings.has(building.id) || protectedUse(building)),
        phase: block?.phase ?? layout?.quarters[block?.quarter ?? -1]?.phase ?? 0,
        distance: Math.hypot(center.x - origin.x, center.y - origin.y),
        block: parcel.block,
        access: parcel.access?.kind === 'public' ? 0 : parcel.access?.kind === 'collective' ? 1 : parcel.access?.kind === 'unserved' ? 3 : 2,
        frontage: parcel.access?.frontLength ?? 0,
      });
    }
  }
  // Keep the older serviceable streets and their adjacent properties inhabited longest.
  const ranked = [...lots.values()].sort((a, b) => Number(b.protected) - Number(a.protected) || a.phase - b.phase || a.distance - b.distance || a.block - b.block || a.access - b.access || b.frontage - a.frontage || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // Older programmes lack an explicit headcount. Round those estimates across the town so a
  // fractional average household size does not compound into a large artificial shortfall.
  const predicted = ranked.reduce((sum, lot) => sum + lot.inhabitants, 0);
  const share = predicted > input.peakPopulation ? input.peakPopulation / predicted : 1;
  let cumulative = 0;
  let assigned = 0;
  for (const lot of ranked) {
    cumulative += lot.inhabitants * share;
    const next = Math.round(cumulative);
    lot.inhabitants = next - assigned;
    assigned = next;
  }
  return ranked.filter(lot => lot.inhabitants > 0);
}

const conditionRank: Record<HistoricalBuildingCondition, number> = { occupied: 0, underoccupied: 0, vacant: 1, 'partial-ruin': 2, ruined: 3, open: 4 };

function occupation(lots: readonly HousingLot[], target: number, previous?: TownDeclineState): number[] {
  if (previous && target >= previous.residents) {
    const residents = lots.map(lot => previous.lots[lot.id]?.residents ?? 0);
    let remaining = target - previous.residents;
    // Restore those already living here first, then move into intact roofs before rebuilding.
    const priority = lots.map((lot, index) => ({ index, rank: conditionRank[previous.lots[lot.id]?.condition ?? 'vacant'] }));
    priority.sort((a, b) => a.rank - b.rank);
    for (const { index } of priority) {
      const added = Math.min(remaining, lots[index].inhabitants - residents[index]);
      residents[index] += added;
      remaining -= added;
      if (!remaining) break;
    }
    return residents;
  }
  const available = lots.map(lot => (previous ? (previous.lots[lot.id]?.residents ?? 0) : lot.inhabitants));
  const minimum = available.map((n, i) => Math.min(n, Math.max(1, Math.floor(lots[i].inhabitants * 0.75))));
  const total = minimum.reduce((sum, n) => sum + n, 0);
  let remaining = target;
  const residents = minimum.map(n => {
    const retained = Math.min(n, remaining);
    remaining -= retained;
    return retained;
  });
  if (target <= total) return residents;
  const extra = available.reduce((sum, n, i) => sum + n - minimum[i], 0);
  if (!extra) return residents;
  // Distribute the remainder proportionally with one rounding pass across the whole town.
  let assigned = 0;
  let cumulative = 0;
  return residents.map((n, i) => {
    cumulative += available[i] - n;
    const next = Math.round((remaining * cumulative) / extra);
    const added = next - assigned;
    assigned = next;
    return n + added;
  });
}

/** A stable draw keyed by a native property ID, independent of the selected year or view. */
function propertyWear(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619);
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  return (hash >>> 0) / 4294967296;
}

function lotCondition(lot: HousingLot, residents: number, exposure: number): HistoricalBuildingCondition {
  if (residents > 0) return residents === lot.inhabitants ? 'occupied' : 'underoccupied';
  if (lot.protected) return 'vacant';
  const wear = exposure * (0.3 + 0.9 * propertyWear(lot.id));
  if (wear >= 0.9) return 'open';
  if (wear >= 0.66) return 'ruined';
  if (wear >= 0.42) return 'partial-ruin';
  return 'vacant';
}

function report(lots: HousingLot[], residents: number[], input: TownDeclineInput): TownDeclineState {
  const counts: TownDeclineState['counts'] = { occupied: 0, underoccupied: 0, vacant: 0, 'partial-ruin': 0, ruined: 0, open: 0 };
  const properties = lots.map((lot, index): [string, TownDeclineLot] => {
    const present = residents[index];
    const former = input.previous?.lots[lot.id];
    const exposure = present > 0 ? 0 : Math.min(1, input.abandonment + (former?.residents === 0 ? former.exposure : 0));
    const condition = lotCondition(lot, present, exposure);
    counts[condition]++;
    const households = Math.min(lot.households, Math.ceil(lot.households * (present / lot.inhabitants)));
    return [lot.id, { residents: present, households, condition, exposure }];
  });
  return { population: input.population, peakPopulation: input.peakPopulation, residents: residents.reduce((sum, n) => sum + n, 0), counts, lots: Object.fromEntries(properties) };
}

function historicProgramme(programme: UrbanProgramme, state: TownDeclineState): UrbanProgramme {
  const allocations = programme.allocations.map(allocation => {
    if (!housing(allocation)) return allocation;
    const lot = state.lots[allocation.parcelId];
    return lot ? { ...allocation, residents: lot.residents, households: lot.households } : { ...allocation, residents: 0, households: 0 };
  });
  const demands = programme.demands.map(demand => {
    if (demand.unit !== 'domesticUnits') return demand;
    const requested = Math.ceil(demand.requested * (state.population / state.peakPopulation));
    let closed = 0;
    for (const allocation of programme.allocations) {
      if (allocation.demandId !== demand.id || !housing(allocation)) continue;
      const condition = state.lots[allocation.parcelId]?.condition;
      if (condition && conditionRank[condition] >= conditionRank['partial-ruin']) closed += allocation.households ?? allocation.capacity;
    }
    const builtCapacity = Math.max(0, demand.builtCapacity - closed);
    return { ...demand, requested, builtCapacity, deficit: Math.max(0, requested - builtCapacity) };
  });
  return { ...programme, population: state.population, allocations, demands, builtBalance: undefined };
}

function historicPartition(partition: Partition, state: TownDeclineState, fallback?: UrbanProgramme): Partition {
  const parcels = partition.parcels.map(parcel => {
    const condition = parcel.id === undefined ? undefined : state.lots[parcel.id]?.condition;
    return condition === 'open' ? { ...parcel, use: 'garden' as const } : parcel;
  });
  const programme = partition.programme ?? fallback;
  return { ...partition, parcels, programme: programme && historicProgramme(programme, state) };
}

/** Apply occupation and condition to a complete peak scene before any map projection. */
export function declineTown(peak: RustTownSnapshot, input: TownDeclineInput): { snapshot: RustTownSnapshot; state: TownDeclineState } {
  const { population, peakPopulation, abandonment, previous } = input;
  if (!peak.scene || !peak.partitions?.length || !peak.layouts.length || ![...peak.partitions, ...(peak.programmePartitions ?? [])].some(partition => partition.programme)) throw new Error('A built town with a housing programme is required.');
  if (!Number.isSafeInteger(population) || !Number.isSafeInteger(peakPopulation) || population < 0 || peakPopulation < 1 || population > peakPopulation) throw new RangeError('Historical population must be between zero and the built peak.');
  if (!Number.isFinite(abandonment) || abandonment < 0 || abandonment > 1 || (previous && previous.peakPopulation !== peakPopulation)) throw new RangeError('Invalid historical abandonment or peak.');
  const lots = housingLots(peak, input);
  const capacity = lots.reduce((sum, lot) => sum + lot.inhabitants, 0);
  const atPeak = population === peakPopulation;
  let prior = previous;
  for (const step of input.steps ?? []) {
    const n = step.population;
    if (!Number.isSafeInteger(n) || n < 0 || n > peakPopulation || !Number.isFinite(step.abandonment) || step.abandonment < 0 || step.abandonment > 1) throw new RangeError('Invalid earlier occupation.');
    prior = report(lots, occupation(lots, Math.min(n, capacity), prior), { ...input, ...step, previous: prior });
  }
  const state = report(lots, atPeak ? lots.map(lot => lot.inhabitants) : occupation(lots, Math.min(population, capacity), prior), { ...input, previous: prior });
  if (atPeak) return { snapshot: { ...peak }, state };
  const lotsById = new Map(lots.map(lot => [lot.id, lot]));
  const parcels = new Map(peak.partitions.flatMap(partition => partition.parcels).map(parcel => [parcel.id, parcel]));
  const buildings = peak.scene.buildings.flatMap(building => {
    const lot = state.lots[building.parcel_id];
    const housingLot = lotsById.get(building.parcel_id);
    if (!lot || building.function !== housingLot?.allocation.function || protectedUse(building)) return [building];
    if (lot.condition === 'open') return [];
    if (lot.condition === 'partial-ruin' || lot.condition === 'ruined') return [townRuin(building, parcels.get(building.parcel_id), lot.condition)];
    return [markOccupation(building, lot)];
  });
  return {
    state,
    snapshot: {
      ...peak,
      layouts: peak.layouts.map(layout => (layout.programme ? { ...layout, programme: historicProgramme(layout.programme, state) } : layout)),
      partitions: peak.partitions.map((partition, index) => historicPartition(partition, state, peak.programmePartitions?.[index]?.programme)),
      programmePartitions: peak.programmePartitions?.map(partition => historicPartition(partition, state)),
      scene: { ...peak.scene, buildings },
      buildingIds: [],
      programmeKey: undefined,
      siteQuery: undefined,
      siteBaseKey: undefined,
      requestKey: undefined,
      buildingKey: undefined,
      capacityKey: undefined,
      capacityBasis: undefined,
      houseBaseline: undefined,
      editState: undefined,
    },
  };
}

function markOccupation(building: PlacedBuilding, lot: TownDeclineLot): PlacedBuilding {
  if (lot.condition === 'occupied') return building;
  const source = building as PlacedBuilding & { programme?: ArchitectureProgramme };
  const programme = { ...source.programme, households: lot.households, ...(lot.condition === 'vacant' && { role: `${source.programme?.role ?? 'dwelling'}.abandoned`, state: 'abandoned' }) };
  return { ...source, historicalCondition: lot.condition, programme } as typeof source;
}
