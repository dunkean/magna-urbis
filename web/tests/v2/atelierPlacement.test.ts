import { expect, it, vi } from 'vitest';
import { level, part, readDesign } from '../../src/v2/atelier/document';
import { rectangle } from '../../src/v2/atelier/geometry';
import { importBuildings } from '../../src/v2/atelier/importBuilding';
import { placementKey, preparePlacement, readPlacement, workshopInterior } from '../../src/v2/atelier/placement';
import type { Design, PlanStorey } from '../../src/v2/atelier/types';
import { parseProject, serializeProject } from '../../src/v2/project';
import { parseProjectBinary, serializeProjectBinary } from '../../src/v2/projectBinary';
import { defaultSettings } from '../../src/v2/settings';
import { putStandaloneBuilding, removeStandaloneBuilding, standaloneBuildingsOf, standaloneFarmstead } from '../../src/v2/standaloneBuildings';

const box = (x: number, y: number, w: number, h: number) => rectangle({ x, y }, { x: x + w, y: y + h });
const map = { x: 120, y: 210 };
const fixed = (x: number): PlanStorey => ({ rooms: [{ kind: 'store', outline: box(x, 100, 8, 8).outer, area: 64, body: 0, purpose: 'archive' }], furniture: [{ pinned: true, kind: 'chest', outline: box(x + 2, 102, 1, 1).outer }], stairs: [], doors: [], windows: [], hearths: [] });

function document(): Design {
  const ground = level([part(box(100, 100, 8, 8))], 4);
  ground.fixed = fixed(100);
  ground.partitionThickness = 0.3;
  ground.fixed.doors.push({ rooms: [0, null], width: 1, front: true, at: { x: 104, y: 108 }, along: { x: 1, y: 0 } });
  const cellar = level([part(box(98, 100, 8, 8))]);
  cellar.layout = fixed(98);
  const upper = level([part(box(100, 100, 8, 8))], 3);
  upper.layout = fixed(100);
  upper.authored = true;
  Object.assign(upper.parts[0], { roof: 'gable', pitch: 35, turn: 90, coverMaterial: 'tile', extra: 1 });
  return { version: 1, name: 'Les Archives', seed: 3, role: 'dwelling', culture: 'european-organic', basements: 1, levels: [cellar, ground, upper], authored: { name: true, levels: true } };
}

it('projects only the above-ground silhouette, turning its door and authored roof about the map anchor', () => {
  const draft = readPlacement(JSON.stringify(document()), map);
  expect(draft.lot).toEqual([8, 8]);
  expect(draft.rings).toHaveLength(1);
  expect(draft.storeys).toBe(2);
  expect(draft.pieces![0].massing).toMatchObject({ floors: 2, roof: 'gable', eave_m: 8, cover: 'tile' });
  expect(draft.pieces![0].massing.volumes![0].pans!.length).toBeGreaterThan(0);
  const turned = standaloneFarmstead({ ...draft, angle: 90 });
  expect(turned.entry!.x).toBeCloseTo(map.x - 4);
  expect(turned.entry!.y).toBeCloseTo(map.y);
  expect(turned.buildings).toHaveLength(1);
});

it('keeps a courtyard open and separates the lower wing from the upper storey', () => {
  const d = document();
  const courtyard = part({ ...box(112, 100, 12, 12), holes: [box(115, 103, 6, 6).outer] });
  Object.assign(courtyard, { pitch: 36, roof: 'hip' });
  d.levels[1].parts.push(courtyard);
  const draft = readPlacement(JSON.stringify(d), map);
  const farm = standaloneFarmstead(draft);
  expect(farm.parts).toHaveLength(2);
  expect(farm.parts![1].holes).toHaveLength(1);
  expect(draft.pieces![1].massing).toMatchObject({ roof: 'ring', floors: 1, eave_m: 4 });
});

it('retains the original source through movement, ruin, both project formats and a return to the workshop', async () => {
  const source = JSON.stringify(document(), null, 2);
  const settings = defaultSettings();
  const building = readPlacement(source, map);
  putStandaloneBuilding(settings, building);
  putStandaloneBuilding(settings, { ...building, angle: 45, center: { x: 340, y: 500 }, ruin: true });
  const binary = await serializeProjectBinary(settings);
  for (const project of [parseProject(serializeProject(settings)), await parseProjectBinary(await binary.arrayBuffer())]) {
    const saved = standaloneBuildingsOf(project.settings);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ angle: 45, ruin: true, center: { x: 340, y: 500 }, atelier: { source } });
    const { plan, ground } = await workshopInterior(saved[0].atelier!.source);
    expect(ground).toBe(1);
    expect(plan.storeys).toHaveLength(3);
    expect(plan.storeys[1]).toMatchObject({ ...fixed(100), doors: expect.any(Array), partition: 0.3 });
    expect(plan.storeys[0].rooms[0].purpose).toBe('archive');
  }
  const [copy] = await importBuildings(new File([binary], 'city.muproj'));
  // The source stays editable and unchanged. Reopening the placement also restores its current condition.
  expect(copy.load()).toEqual({ ...readDesign(source), condition: 'ruin' });
  expect(copy.load()).toMatchObject({ authored: { name: true, levels: true }, levels: [{}, { fixed: expect.any(Object) }, { authored: true }] });
  removeStandaloneBuilding(settings, building.id);
  expect(standaloneBuildingsOf(settings)).toEqual([]);
});

it('checks document size, geometry and layout before replacing a pending transfer', () => {
  const d = document();
  const store = vi.fn();
  vi.stubGlobal('localStorage', { setItem: store });
  try {
    preparePlacement(d);
    expect(store).toHaveBeenCalledWith(placementKey, JSON.stringify(d));
    const invalid = structuredClone(d);
    invalid.levels[1].fixed!.doors[0].rooms[0] = 4;
    expect(() => preparePlacement(invalid)).toThrow();
    const dense = structuredClone(d);
    dense.levels[2].parts[0].outer = Array.from({ length: 513 }, (_, i) => ({ x: Math.cos((i * 2 * Math.PI) / 513), y: Math.sin((i * 2 * Math.PI) / 513) }));
    expect(() => preparePlacement(dense)).toThrow();
    expect(() => preparePlacement({ ...d, basements: 3 })).toThrow();
    expect(() => preparePlacement({ ...d, levels: [level()], basements: 0 })).toThrow();
    expect(() => preparePlacement({ ...d, levels: [level([part(box(0, 0, 901, 20))])], basements: 0 })).toThrow();
    expect(() => readPlacement(' '.repeat(8_000_001), map)).toThrow('8 MB');
    expect(store).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
  }
});
