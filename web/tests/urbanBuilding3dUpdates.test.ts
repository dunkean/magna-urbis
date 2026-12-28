import { city3dScene } from '../src/render/city3d/scene';
import { siteVisualScene } from '../src/ui/urbanSilhouettes';
import { expect, it, vi } from 'vitest';
import type { ArchitectureVolume, PlacementBatch, PlacedBuilding } from '../../rust/bridge/urbanArchitecture';
import { UrbanBuildingPass } from '../src/render/city3d/buildingPass';
import { buildingBatches } from '../src/render/world/buildingsMesh';
import { CLIMATE_ZONE_VALUES } from '../../rust/bridge/terrainClimate';

it('uses satellite ground snow on plan roofs and refreshes the same scene across seasons', () => {
  for (const textured of [false, true]) {
    const source = plan('snow-roof', 1000);
    const scene = city3dScene(batch([source]));
    const { gl } = mockGl(),
      pass = new UrbanBuildingPass(gl),
      state = pass as unknown as Internals;
    const colors = () => state.sectors.flatMap(s => (s.cached as { batches: { color: number[]; palette?: number[][] }[] }).batches.flatMap(b => b.palette ?? [b.color]));
    const appearance = { style: 'cartographic' as const, diagnostic: 'none' as const, textured, roofSnow: { season: 0, climateZone: 'arctic' as const, climate: CLIMATE_ZONE_VALUES.arctic } };
    pass.setScene(scene, appearance);
    for (const sector of state.sectors) state.prepare(sector, false);
    expect(colors().some(c => c[0] > 0.8 && c[1] > 0.8 && c[2] > 0.8)).toBe(true);
    (pass as unknown as { render(frame: unknown, shown: unknown, textured: boolean): void }).render({ matrix: new Float32Array(16), cameraX: 0, cameraY: 0, targetHeight: 0, exaggeration: 1 }, state.sectors, textured);
    // Snow whitens the roof triangles in place: no overlay, so no depth bias.
    expect(gl.polygonOffset).not.toHaveBeenCalled();
    pass.setScene(scene, { ...appearance, roofSnow: { ...appearance.roofSnow, season: 0.5 } });
    for (const sector of state.sectors) state.prepare(sector, false);
    expect(colors().some(c => c[0] > 0.8 && c[1] > 0.8 && c[2] > 0.8)).toBe(false);
    pass.dispose();
  }
});
it('carries roof snow beside the cover colour, for the shader to lay over it, and the night light of the walls', () => {
  const building = city3dScene(batch([plan('snow-extra', 1000)])).buildings[0];
  const extras = (season: number): Set<number> => {
    const roofSnow = { season, climateZone: 'arctic' as const, climate: CLIMATE_ZONE_VALUES.arctic },
      out = new Set<number>();
    for (const batch of buildingBatches([building], [0, 0], { appearance: { style: 'cartographic', diagnostic: 'none', roofSnow }, materials: [], snowAltitudes: new Map() }, false))
      for (let i = 6; i < batch.data.length; i += batch.stride) {
        const extra = Math.floor(batch.data[i] / 2);
        expect(batch.data[i] - 2 * extra).toBeLessThanOrEqual(1);
        out.add(extra);
      }
    return out;
  };
  const snowed = (set: Set<number>): boolean => [...set].some(e => e >= 1 && e <= 15);
  expect(snowed(extras(0))).toBe(true);
  expect(snowed(extras(0.5))).toBe(false);
  expect([...extras(0.5)].every(e => e === 0 || (e > 16 && e < 32))).toBe(true);
});
it('keeps six-digit palette colours on walls and roofs in flat/textured batches and preserves uses', () => {
  const source = city3dScene(batch([plan('palette', 1000)])).buildings[0],
    slots = { frame: 'city3d:wall:stone@ccaa88', infill: 'city3d:wall:stone@ccaa88', coating: 'city3d:wall:stone@ccaa88', cladding: 'city3d:cover:slate@776655', base: 'city3d:wall:stone@ccaa88', roof_frame: 'city3d:wall:stone@ccaa88' };
  source.volumes = source.volumes.map(v => ({ ...v, materials: slots, roof_mesh: { ...v.roof_mesh, faces: v.roof_mesh.faces.map(face => ({ ...face, material: slots.cladding })) }, levels: v.levels.map(l => ({ ...l, materials: slots })) }));
  const scene = batch([source]),
    { gl } = mockGl(),
    pass = new UrbanBuildingPass(gl),
    state = pass as unknown as Internals;
  const colors = () => state.sectors.flatMap(s => (s.cached as { batches: { color: number[]; palette?: number[][] }[] }).batches.flatMap(b => b.palette ?? [b.color]));
  for (const textured of [false, true]) {
    pass.setScene(scene, { style: 'cartographic', diagnostic: 'none', textured });
    for (const sector of state.sectors) state.prepare(sector, false);
    expect(colors()).toContainEqual([0xcc / 255, 0xaa / 255, 0x88 / 255]);
    expect(colors()).toContainEqual([0x77 / 255, 0x66 / 255, 0x55 / 255]);
  }
  pass.setScene(scene, { style: 'cartographic', diagnostic: 'uses' });
  for (const sector of state.sectors) state.prepare(sector, false);
  expect(colors().every(c => JSON.stringify(c) === JSON.stringify([0xcb / 255, 0xaa / 255, 0x77 / 255]))).toBe(true);
  pass.dispose();
});
function plan(id: string, x: number): PlacedBuilding {
  const shape = {
    outer: [
      { x, y: 0 },
      { x: x + 10, y: 0 },
      { x: x + 10, y: 8 },
      { x, y: 8 },
    ],
    holes: [],
  };
  return siteVisualScene([
    {
      id,
      parcel_id: id,
      function: 'domestic',
      culture: { culture: 'european-organic', pack: 'EUR-MED', mode: 'historical_inspired', borrowing: null },
      ground_z_m: 120,
      surface: [shape],
      preview: true,
      offset: 0,
      programme: { massing: [{ roof: 'gable', floors: 2, eave_m: 6, rise_m: 2, wall: 'stone', cover: 'tile', ridges: [[x, 4, x + 10, 4]] }] },
    } as never,
  ]).buildings[0];
}
const batch = (buildings: PlacedBuilding[]): PlacementBatch => ({ schema_version: '1', generator_version: 'detail-update-test', buildings, refusals: [], open_spaces: [] });
interface Sector {
  entries: { building: PlacedBuilding }[];
  cached?: unknown;
}
interface Internals {
  sectors: Sector[];
  prepare(sector: Sector, overview: boolean): void;
  release(sector: Sector): void;
}
function mockGl() {
  const uploaded: number[][] = [];
  const methods = new Map<PropertyKey, unknown>();
  const gl = new Proxy(
    {},
    {
      get(_target, name) {
        if (!methods.has(name))
          methods.set(name, name === 'getShaderParameter' || name === 'getProgramParameter' ? vi.fn(() => true) : String(name).startsWith('create') ? vi.fn(() => ({})) : name === 'bufferData' ? vi.fn((_target, values: Float32Array) => uploaded.push([...values])) : vi.fn());
        return methods.get(name);
      },
    },
  ) as WebGL2RenderingContext;
  return { gl, uploaded };
}
