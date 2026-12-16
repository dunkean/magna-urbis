import { describe, expect, it } from 'vitest';
import type { Layout, Parcel, UrbanProgramme } from '../../../rust/bridge/urban';
import type { ArchitectureProgramme, PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { defaultProgrammeContext } from '../../../rust/bridge/urbanConfig';
import { netPolygonArea } from '../../src/gen/core/geom';
import { city3dScene } from '../../src/render/city3d/scene';
import { cityReachedPopulation } from '../../src/render/cityPopulation';
import { ruinFootprint } from '../../src/render/cityRuins';
import { declineTown } from '../../src/v2/townDecline';
import { projectRustTown } from '../../src/v2/rustTownProjection';
import type { RustTownSnapshot } from '../../src/v2/rustUrban';

const rectangle = (x: number, y: number, width: number, length: number) => ({
  outer: [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + length },
    { x, y: y + length },
  ],
  holes: [],
});

const householdCount = 24;
const peakPopulation = householdCount * 4;

function builtTown(): RustTownSnapshot {
  const parcel = (index: number): Parcel & { id: string } => {
    const shape = rectangle(index * 16, 0, 15, 15);
    return { id: `parcel-${index}`, shape, block: index, use: 'plot', front: [shape.outer[0], shape.outer[1]], axis: { x: 1, y: 0 }, rank: 1, access: { kind: 'public', street: 0, frontLength: 15 } };
  };
  const parcels = Array.from({ length: householdCount + 2 }, (_, index) => parcel(index));
  const buildings = parcels.slice(0, -1).map((lot, index): PlacedBuilding & { programme: ArchitectureProgramme } => {
    const footprint = [rectangle(lot.shape.outer[0].x + 2, 1, 10, 11)];
    const entrance = { x: lot.shape.outer[0].x + 7, y: 1 };
    const landmark = index === householdCount - 1;
    const church = index === householdCount;
    return {
      id: `building-${index}`,
      parcel_id: lot.id,
      function: church ? 'collective' : 'domestic',
      culture: { culture: 'european-organic', pack: 'common', mode: 'historical_inspired', borrowing: null },
      programme: { role: church ? 'worship.parish' : 'dwelling.house', landmark: landmark || church, households: church ? 0 : 1 },
      recipe_id: 'silhouette',
      variant_id: 'plain',
      transform: { origin: entrance, orientation_deg: 0 },
      ground_z_m: 0,
      footprint,
      roof_footprint: footprint,
      courtyards: [],
      circulation: [],
      entrance,
      access_id: 'street-0',
      volumes: [],
      useful_area_m2: 110,
      domestic_units: church ? 0 : 1,
      structural_features: [],
      simplification: 'recipe_volumes',
      diagnostics: [],
      resolved: null,
    };
  });
  const programme: UrbanProgramme = {
    version: 1,
    population: peakPopulation,
    context: defaultProgrammeContext(),
    cultures: [],
    demands: [
      {
        id: 'homes',
        function: 'domestic',
        unit: 'domesticUnits',
        requested: householdCount,
        targetArea: 100,
        targetFrontage: 10,
        provenance: ['profile:4 persons/domesticUnit'],
        requires: [],
        parcelCapacity: householdCount + 1,
        builtCapacity: householdCount,
        deficit: 0,
        reasons: [],
      },
    ],
    allocations: parcels
      .filter((_, index) => index !== householdCount)
      .map(lot => ({ parcelId: lot.id, demandId: 'homes', function: 'domestic', unit: 'domesticUnits', households: 1, residents: 4, culture: 'european-organic', architecturePack: 'common', capacity: 1, reasons: [], score: 0 })),
    reservations: [],
    adjacency: [],
    environment: [],
    warnings: [],
    reconciliationPasses: 0,
  };
  const layout: Layout = {
    key: 'main',
    culture: 'european-organic',
    center: { x: 0, y: 0 },
    streets: [
      {
        path: [
          { x: 0, y: 0 },
          { x: 400, y: 0 },
        ],
        widths: [6],
        rank: 1,
        role: 'street',
      },
    ],
    quarters: [],
    blocks: parcels.map((p, index) => ({ shape: p.shape, axis: p.axis, quarter: 0, phase: index > 8 ? 1 : 0, kind: 'block' })),
    warnings: [],
  };
  const partition = { key: 'parcels', parcels, programme, warnings: [] };
  return {
    backend: 'rust-native-cpu',
    stage: 'buildings',
    layoutKey: layout.key,
    layouts: [layout],
    partitions: [partition],
    programmePartitions: [partition],
    scene: { schema_version: '1', generator_version: 'silhouette', buildings, refusals: [], open_spaces: [] },
    buildingIds: buildings.map(building => building.id),
    warnings: [],
    buildingKey: 'peak',
    capacityKey: 'peak',
  };
}

describe('inherited town decline', () => {
  it('reoccupies a tower and keeps its collective geometry through vacancy', () => {
    const peak = builtTown();
    const partition = peak.partitions![0];
    const building = peak.scene!.buildings[0];
    peak.scene!.buildings[0] = Object.assign({ ...building, function: 'collective' as const }, { programme: { role: 'housing.tower', households: 1 } });
    partition.programme!.allocations[0] = { ...partition.programme!.allocations[0], unit: 'usefulAreaM2', function: 'collective', role: 'housing.tower', households: 1, residents: 0, capacity: 1000 };
    const aged = declineTown(peak, { population: 0, peakPopulation, abandonment: 1 });
    const vacant = aged.snapshot.scene!.buildings.find(item => item.id === building.id);
    expect(vacant?.historicalCondition).toBe('vacant');
    expect(vacant?.footprint).toBe(building.footprint);
    const restored = declineTown(peak, { population: 4, peakPopulation, abandonment: 0, previous: aged.state });
    expect(restored.state.lots[building.parcel_id]).toMatchObject({ residents: 4, condition: 'occupied' });
    expect(cityReachedPopulation(4, [restored.snapshot.partitions![0].programme], restored.snapshot.scene)?.reached).toBe(4);
  });
  it('first reduces occupation and keeps the households in existing properties without changing the streets or plots', () => {
    const peak = builtTown();
    const population = peakPopulation - 9;
    const { state, snapshot } = declineTown(peak, { population, peakPopulation, abandonment: 1 });
    expect(state.residents).toBe(population);
    expect(state.counts.underoccupied).toBeGreaterThan(0);
    expect(state.counts.vacant).toBe(0);
    expect(state.counts.open).toBe(0);
    expect(snapshot.layouts[0].streets).toBe(peak.layouts[0].streets);
    expect(snapshot.layouts[0].blocks).toBe(peak.layouts[0].blocks);
    expect(snapshot.partitions?.[0].parcels).toEqual(peak.partitions?.[0].parcels);
    expect(snapshot.scene?.buildings.map(building => building.footprint)).toEqual(peak.scene?.buildings.map(building => building.footprint));
    expect(cityReachedPopulation(population, [snapshot.partitions?.[0].programme], snapshot.scene)?.reached).toBe(population);
    expect(snapshot.partitions?.[0].programme?.allocations.at(-1)?.residents).toBe(0);
    expect(peak.partitions?.[0].programme?.allocations.at(-1)?.residents).toBe(4);
    const smaller = declineTown(peak, { population: 8, peakPopulation, abandonment: 0, previous: state });
    expect(smaller.state.lots['parcel-0'].residents).toBeGreaterThan(0);
    expect(smaller.state.lots['parcel-18'].condition).toBe('vacant');
    expect(smaller.state.lots['parcel-18'].exposure).toBe(0);
  });

  it('ages only continuously vacant properties while keeping protected and monumental buildings intact', () => {
    const peak = builtTown();
    const protectedLots = [{ buildingId: 'building-12' }, { parcelId: 'parcel-13' }];
    const input = { population: 0, peakPopulation, protected: protectedLots };
    const recentlyEmpty = declineTown(peak, { ...input, abandonment: 0 });
    expect(recentlyEmpty.state.counts.vacant).toBe(householdCount);
    const weathered = declineTown(peak, { ...input, abandonment: 0.6, previous: recentlyEmpty.state });
    const aged = declineTown(peak, { ...input, abandonment: 0.4, previous: weathered.state });
    const direct = declineTown(peak, {
      ...input,
      abandonment: 0.4,
      steps: [
        { population: input.population, abandonment: 0 },
        { population: input.population, abandonment: 0.6 },
      ],
    });
    expect(direct.state).toEqual(aged.state);
    expect(direct.snapshot.scene).toEqual(aged.snapshot.scene);
    expect(aged.state).toEqual(declineTown(peak, { ...input, abandonment: 1 }).state);
    expect(aged.state.counts['partial-ruin']).toBeGreaterThan(0);
    expect(aged.state.counts.ruined).toBeGreaterThan(0);
    expect(aged.state.counts.open).toBeGreaterThan(0);
    for (const index of [12, 13, householdCount - 1, householdCount]) {
      const original = peak.scene!.buildings[index];
      expect(aged.snapshot.scene!.buildings.find(b => b.id === original.id)?.footprint).toBe(original.footprint);
      expect(aged.snapshot.partitions?.[0].parcels[index]).toBe(peak.partitions?.[0].parcels[index]);
    }
    const open = aged.snapshot.partitions![0].parcels.find(p => p.use === 'garden')!;
    const original = peak.partitions![0].parcels.find(p => p.id === open.id)!;
    expect(open.shape).toBe(original.shape);
    expect(open.access).toBe(original.access);
    expect(aged.snapshot.scene!.buildings.some(b => b.parcel_id === open.id)).toBe(false);
    expect(aged.snapshot.buildingKey).toBeUndefined();
    expect(aged.snapshot.capacityKey).toBeUndefined();
  });

  it('projects partial ruins as roofed rooms and wall fragments, and reconstructs their real original geometry on reoccupation', () => {
    const peak = builtTown();
    const aged = declineTown(peak, { population: 0, peakPopulation, abandonment: 1 });
    const old = aged.snapshot.scene!.buildings.find(b => b.historicalCondition === 'partial-ruin')!;
    const original = peak.scene!.buildings.find(b => b.id === old.id)!;
    const area = (b: PlacedBuilding) => b.footprint.reduce((sum, shape) => sum + netPolygonArea(shape.outer, shape.holes), 0);
    expect(area(old)).toBeLessThan(area(original));
    expect(ruinFootprint(old.footprint, (old as PlacedBuilding & { programme?: unknown }).programme).length).toBeGreaterThan(0);
    const pieces = projectRustTown(aged.snapshot, 0, 'european-organic').buildings.filter(b => b.historicalCondition === 'partial-ruin');
    expect(pieces.some(b => b.roof === 'none' && b.height! < 2)).toBe(true);
    expect(pieces.some(b => b.roof === 'hip' && b.height! > 2)).toBe(true);
    const volumes = city3dScene(aged.snapshot.scene!, { heightAt: () => 0, details: new Map([[old.id, original]]) }).buildings.find(b => b.id === old.id)?.volumes;
    expect(volumes?.length).toBeGreaterThan(1);
    const returnToPeak = declineTown(peak, { population: peakPopulation, peakPopulation, abandonment: 0, previous: aged.state });
    expect(returnToPeak.snapshot.scene).toBe(peak.scene);
    expect(returnToPeak.snapshot.partitions).toBe(peak.partitions);
    expect(returnToPeak.state.counts.occupied).toBe(householdCount);
  });

  it('reoccupies intact vacant homes before clearing existing ruins or open plots', () => {
    const peak = builtTown();
    const aged = declineTown(peak, { population: 0, peakPopulation, abandonment: 1 });
    const population = aged.state.counts.vacant * 4;
    const recovery = declineTown(peak, { population, peakPopulation, abandonment: 0, previous: aged.state });
    expect(recovery.state.residents).toBe(population);
    expect(recovery.state.counts.vacant).toBe(0);
    for (const condition of ['partial-ruin', 'ruined', 'open'] as const) expect(recovery.state.counts[condition]).toBe(aged.state.counts[condition]);
    const further = declineTown(peak, { population: peakPopulation - 1, peakPopulation, abandonment: 0, previous: recovery.state });
    expect(further.state.residents).toBe(peakPopulation - 1);
    const rebuilt = further.snapshot.scene!.buildings.filter(b => ['occupied', 'underoccupied'].includes(further.state.lots[b.parcel_id]?.condition));
    expect(rebuilt).toHaveLength(householdCount);
    for (const b of rebuilt) expect(b.footprint).toBe(peak.scene!.buildings.find(original => original.id === b.id)?.footprint);
  });
});
