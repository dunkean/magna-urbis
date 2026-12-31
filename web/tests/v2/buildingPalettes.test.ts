import { describe, expect, it, vi } from 'vitest';
import type { Farmstead, World } from '../../src/gen/types';
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { assignPalette, buildingPaints, CULTURE_COLOURS, farmPaints, housePaint, inheritedPalette, palettePath, PRESET_PALETTES, removePalette, savePalette, sitePaletteTarget, type BuildingPalette, type PaletteSettings } from '../../src/v2/buildingPalettes';
import { applyBuildingEdits, buildingSignature } from '../../src/v2/edits';
import { movedFarm } from '../../src/v2/landEdits';
import type { PageState } from '../../src/v2/page/contract';
import { housePlacement } from '../../src/v2/page/houseEditTools';
import { buildingVolumeId } from '../../src/v2/page/worldPicking';
import { paintedFarmItems } from '../../src/render/farmRoofs';
import { buildCityBuildings } from '../../src/render/city/model/buildings';
import { paintBuildings } from '../../src/render/city/model/paint';
import { planBuildingColors } from '../../src/render/cityBuildingPalette';
import { buildingBody, roofFrame, volumeRoofPaint, volumeWallColor } from '../../src/render/city/buildingLook';
import { parseProject, serializeProject } from '../../src/v2/project';
import { parseProjectBinary, serializeProjectBinary } from '../../src/v2/projectBinary';
import { resolveRustUrbanControls } from '../../src/v2/rustUrban';
import { defaultSettings } from '../../src/v2/settings';
import { createNativeCityMap } from '../../src/v2/nativeCityMap';
import { buildCityScene } from '../../src/render/city/model/scene';
import type { LiveCityTowns } from '../../src/render/city/live/contract';
import type { LiveCityEnv } from '../../src/render/live/contract';

const layer = vi.hoisted(() => ({ disposed: false, retarget: vi.fn() }));
vi.mock('../../src/render/city/live/townLayer', () => ({ createLiveCityLayer: () => layer }));
vi.mock('../../src/v2/page/editHistory', () => ({ editHistoryOf: () => undefined }));

const plain = (id: string, roof: string, wall: string): BuildingPalette => ({ id, name: id, roofs: [{ material: 'slate', color: roof }], walls: [{ material: 'brick', color: wall }] });
const town = plain('own:town', '#101010', '#aa0000'),
  quarter = plain('own:quarter', '#202020', '#aa0000'),
  block = plain('own:block', '#303030', '#aa0000'),
  lot = plain('own:lot', '#404040', '#aa0000'),
  house = plain('own:house', '#505050', '#aa0000');
const library = [town, quarter, block, lot, house];

function placed(id: string, parcel: string, x: number): PlacedBuilding {
  const footprint = [
    {
      outer: [
        { x, y: 0 },
        { x: x + 10, y: 0 },
        { x: x + 10, y: 8 },
        { x, y: 8 },
      ],
      holes: [],
    },
  ];
  return {
    id,
    parcel_id: parcel,
    recipe_id: 'silhouette',
    ground_z_m: 0,
    footprint,
    roof_footprint: footprint,
    transform: { origin: { x: 0, y: 0 }, orientation_deg: 0 },
    culture: { culture: 'european-organic' },
    function: 'domestic',
    volumes: [],
    structural_features: [],
    programme: { role: 'house', massing: [{ floors: 2, eave_m: 6, rise_m: 4, roof: 'pyramid', ridges: [], cover: 'tile', wall: 'plaster', openings: 'none' }] },
  } as unknown as PlacedBuilding;
}
/** Two quarters of one block each; the first block has two lots, and its first lot two houses. */
function map(): World {
  const shape = (x: number) => ({
      outer: [
        { x, y: 0 },
        { x: x + 40, y: 0 },
        { x: x + 40, y: 40 },
        { x, y: 40 },
      ],
      holes: [],
    }),
    layout = {
      key: 'main',
      quarters: [{}, {}],
      blocks: [
        { shape: shape(0), quarter: 0 },
        { shape: shape(50), quarter: 1 },
      ],
    },
    parcels = [
      { id: 'lot-a', block: 0 },
      { id: 'lot-b', block: 0 },
      { id: 'lot-c', block: 1 },
    ],
    buildings = [placed('a1', 'lot-a', 0), placed('a2', 'lot-a', 12), placed('b1', 'lot-b', 24), placed('c1', 'lot-c', 50)];
  return { debug: { v2RustCities: { main: { layouts: [layout], partitions: [{ parcels }], scene: { buildings, refusals: [] } } } } } as unknown as World;
}
const roofs = (world: World, settings: PaletteSettings) => Object.fromEntries(['a1', 'a2', 'b1', 'c1'].map(id => [id, buildingPaints(world, settings)?.get(id)?.roof]));

describe('building palettes', () => {
  it('lets a copy keep its source swatch and take an independent palette', async () => {
    const world = map(),
      original = { nativeId: 'a1', poly: placed('a1', 'lot-a', 0).footprint[0].outer, kind: 'house' };
    world.urban = { buildings: [original] } as unknown as World['urban'];
    const mods = [{ type: 'building', op: 'copy', settlement: 'main', index: 0, signature: buildingSignature(original), nativeId: 'a1', copyId: 'new', transform: { dx: 50, dy: 20, angle: 0 }, patch: {} }],
      copied = applyBuildingEdits(world, mods).world;
    const id = buildingVolumeId(copied.urban!.buildings[1])!,
      target = { town: 'main', level: 'buildings', id } as const,
      settings = assignPalette({ library, towns: {} }, { ...target, id: 'a1' }, house.id),
      inherited = buildingPaints(copied, settings)!;
    expect(inheritedPalette(copied, settings, target)).toBe(house);
    expect(inherited.get(id)).toBe(inherited.get('a1'));
    const own = buildingPaints(copied, assignPalette(settings, target, block.id))!;
    expect(own.get(id)?.roof).toBe('#303030');
    expect(own.get('a1')?.roof).toBe('#505050');
    expect(buildingPaints(copied, assignPalette(settings, target, CULTURE_COLOURS))!.has(id)).toBe(false);

    // Duplicate the painted copy, delete its parent, then reopen. The child still names the original geometry.
    const recipe = defaultSettings();
    recipe.palettes = assignPalette(settings, target, PRESET_PALETTES[0].id);
    const state = { pristine: world, world: copied, settings: recipe, mods } as unknown as PageState,
      placement = housePlacement(state, { settlement: 'main', index: 1, building: copied.urban!.buildings[1] })!,
      child = placement.duplicate({ dx: 20, dy: 0, angle: 0 }),
      saved = parseProject(serializeProject(recipe, undefined, child)),
      reopened = applyBuildingEdits(world, saved.mods).world,
      childId = buildingVolumeId(reopened.urban!.buildings[1])!;
    expect(childId).not.toBe(id);
    expect(reopened.urban!.buildings[1].poly[0]).toEqual({ x: 70, y: 20 });
    expect(buildingPaints(reopened, saved.settings.palettes)!.get(childId)).toBe(buildingPaints(copied, recipe.palettes)!.get(id));
    expect(inheritedPalette(reopened, saved.settings.palettes, { ...target, id: childId })).toBe(PRESET_PALETTES[0]);
    const file = await serializeProjectBinary(recipe, undefined, child);
    const binary = await parseProjectBinary(await file.arrayBuffer());
    const again = applyBuildingEdits(world, binary.mods).world;
    expect(buildingVolumeId(again.urban!.buildings[1])).toBe(childId);
    expect(buildingPaints(again, binary.settings.palettes)!.get(childId)).toEqual(buildingPaints(reopened, saved.settings.palettes)!.get(childId));
  });

  it('saves palettes for farms and isolated activities without painting neighbouring farms or their fences', () => {
    const a = placed('a', 'lot', 0).footprint[0].outer,
      b = placed('b', 'lot', 20).footprint[0].outer;
    const world = {
      landuse: {
        farmsteads: [
          { pos: { x: 5, y: 4 }, buildings: [a, b], walls: [a] },
          { pos: { x: 50, y: 4 }, buildings: [b] },
        ],
      },
      debug: { v2RustRegion: { placement: { activities: [{ id: 'mill', buildings: [{}, { massing: [{ object: true, ground_m: 0 }] }] }] } } },
    } as unknown as World;
    const settings = defaultSettings();
    settings.palettes = assignPalette({ library, towns: {} }, sitePaletteTarget(world, 'farm', 0)!, house.id);
    settings.palettes = assignPalette(settings.palettes, sitePaletteTarget(world, 'isolated', 0)!, block.id);
    const saved = parseProject(serializeProject(settings)).settings.palettes!,
      paints = buildingPaints(world, saved)!,
      farms = farmPaints(world, saved)!;
    expect(paints.get('mill/0')?.roof).toBe('#303030');
    expect(paints.has('mill/1')).toBe(false);
    expect([...farms.paints.keys()]).toEqual(['farm:50,40:0', 'farm:50,40:1']);
    const items = paintedFarmItems(world, farms.paints).items;
    expect(items).toHaveLength(2);
    for (const item of items) {
      expect(planBuildingColors(item, 'terrain')).toEqual({ wall: '#aa0000', roof: '#505050' });
      expect(paints.get(item.id)).toBe(item.paint);
    }
    expect(buildingPaints(world, removePalette(saved, house.id))?.size).toBe(1);
  });

  it('keeps swatches after a move and gives all wings of a standalone house the same colours', () => {
    const rings = [0, 20].map(x => placed('a', 'lot', x).footprint[0].outer),
      farm: Farmstead = { pos: { x: 5, y: 4 }, buildings: rings, angle: 0, drive: [], yard: [] },
      house = { ...farm, tags: ['standalone', 'standalone:standalone-1'], pos: { x: 50, y: 4 } };
    const rural = (farmsteads: Farmstead[]) => ({ landuse: { farmsteads } }) as unknown as World,
      world = rural([farm, house]),
      settings = assignPalette(assignPalette(undefined, sitePaletteTarget(world, 'farm', 0)!, PRESET_PALETTES[0].id), sitePaletteTarget(world, 'farm', 1)!, PRESET_PALETTES[1].id),
      before = buildingPaints(world, settings)!,
      after = buildingPaints(rural([movedFarm(house, { x: 200, y: 4 }), movedFarm(farm, { x: 100, y: 4 })]), settings)!;
    expect(before.size).toBe(4);
    expect(before.get('farm:500,40:1')).toBe(before.get('farm:500,40:0'));
    expect(after.get('farm:2000,40:1')).toBe(before.get('farm:500,40:0'));
    expect(after.get('farm:1000,40:0')).toBe(before.get('farm:50,40:0'));
  });

  it('keeps role colours on unpainted surfaces and respects explicit swatches in the cadastral style', () => {
    const base = buildCityBuildings({ buildings: [placed('a1', 'lot-a', 0)] }),
      frame = { view: 'buildings', footprint: true, diagnostic: 'none', palette: 'cadastre' } as const,
      volume = roofFrame({ ...frame, mpp: 2, dpr: 1 }),
      pan = { cover: 'tile', wall: 'plaster', tone: 0.5 },
      [painted] = paintBuildings(base, new Map([['a1', housePaint(house, 'a1')!]])).items,
      [wallsOnly] = paintBuildings(base, new Map([['a1', { wallColor: '#aa0000' }]])).items;
    expect(buildingBody(frame, painted, false).fill).toBe('#505050');
    expect(buildingBody(frame, wallsOnly, false).fill).toBe(buildingBody(frame, base.items[0], false).fill);
    expect(volumeWallColor(volume, wallsOnly, pan)).toBe('#aa0000');
    const roof = (item: typeof painted) => volumeRoofPaint(volume, item, { ...pan, normal: [0, 0, 1] }).color;
    expect(roof(painted)).not.toBe(roof(base.items[0]));
    expect(roof(wallsOnly)).toBe(roof(base.items[0]));
    expect(buildingBody({ ...frame, diagnostic: 'uses' }, painted, false).fill).toBe(buildingBody({ ...frame, diagnostic: 'uses' }, base.items[0], false).fill);
  });

  it('gives a house the closest palette: house, lot, block, quarter, town, then its culture', () => {
    const world = map();
    let settings: PaletteSettings = { library, towns: {} };
    expect(buildingPaints(world, settings)).toBeUndefined();
    settings = assignPalette(settings, { town: 'main', level: 'town' }, town.id);
    expect(roofs(world, settings)).toEqual({ a1: '#101010', a2: '#101010', b1: '#101010', c1: '#101010' });
    settings = assignPalette(settings, { town: 'main', level: 'quarters', id: '0' }, quarter.id);
    expect(roofs(world, settings)).toEqual({ a1: '#202020', a2: '#202020', b1: '#202020', c1: '#101010' });
    const target = { town: 'main', level: 'buildings', id: 'a1' } as const,
      blockId = palettePath(world, target)[1].id!;
    settings = assignPalette(settings, { town: 'main', level: 'blocks', id: blockId }, block.id);
    settings = assignPalette(settings, { town: 'main', level: 'parcels', id: 'lot-a' }, lot.id);
    settings = assignPalette(settings, target, house.id);
    expect(roofs(world, settings)).toEqual({ a1: '#505050', a2: '#404040', b1: '#303030', c1: '#101010' });
    expect(inheritedPalette(world, settings, target)).toBe(lot);
    // The colours of the culture, in a painted town.
    expect(roofs(world, assignPalette(settings, target, CULTURE_COLOURS)).a1).toBeUndefined();
    // Reset, and a palette deleted: what is around again.
    expect(roofs(world, assignPalette(settings, target)).a1).toBe('#404040');
    expect(roofs(world, removePalette(settings, lot.id))).toEqual({ a1: '#505050', a2: '#303030', b1: '#303030', c1: '#101010' });
  });

  it('draws the swatch of a house from its id alone, by share, and keeps one paint object', () => {
    const palette: BuildingPalette = { ...town, roofs: [{ color: '#111111', share: 3 }, { color: '#222222' }] },
      ids = Array.from({ length: 4000 }, (_, i) => `site-${i}`),
      paints = ids.map(id => housePaint(palette, id)!);
    expect(ids.every((id, i) => housePaint({ ...palette, name: 'Another' }, id) === paints[i])).toBe(true);
    const share = paints.filter(paint => paint.roof === '#111111').length / ids.length;
    expect(share).toBeGreaterThan(0.72);
    expect(share).toBeLessThan(0.78);
  });

  it('paints the plan and the volumes alike, and leaves the other houses their very items', () => {
    const world = map(),
      base = buildCityBuildings({ buildings: [placed('a1', 'lot-a', 0), placed('c1', 'lot-c', 50)] }),
      paints = buildingPaints(world, assignPalette({ library, towns: {} }, { town: 'main', level: 'buildings', id: 'a1' }, house.id))!,
      view = paintBuildings(base, paints),
      [painted, other] = view.items;
    expect(other).toBe(base.items[1]);
    expect(paintBuildings(base, paints).items[0]).toBe(painted);
    expect(base.items[0].material?.cover).toBe('tile');
    expect(view.roofs!.shapes).toBe(base.roofs!.shapes);
    expect([...new Set(Array.from(view.roofs!.owner, (owner, k) => `${owner} ${view.roofs!.cover[k]} ${view.roofs!.wall![k]}`))]).toEqual(['0 slate brick', '1 tile plaster']);
    const natural = roofFrame({ palette: 'terrain', mpp: 2, dpr: 1, diagnostic: 'none' }),
      pan = { cover: 'tile', wall: 'plaster', tone: 0.5 },
      flat = planBuildingColors(painted, 'terrain');
    expect(flat).toEqual({ wall: '#aa0000', roof: '#505050' });
    expect(volumeWallColor(natural, painted, pan)).toBe('#aa0000');
    expect(volumeWallColor(natural, other, pan)).not.toBe('#aa0000');
    expect(volumeRoofPaint(natural, painted, { ...pan, normal: [0, 0, 1] })).not.toEqual(volumeRoofPaint(natural, other, { ...pan, normal: [0, 0, 1] }));
    // A drawn style keeps its treatment over the colour.
    expect(planBuildingColors(painted, 'parchment').roof).not.toBe('#505050');
  });

  it('hands the layer on screen the box of the painted house alone, on the same map', () => {
    const world = map(),
      settings = assignPalette({ library, towns: {} }, { town: 'main', level: 'buildings', id: 'b1' }, house.id),
      city = createNativeCityMap(world, { plans: [buildCityScene([], [])], buildings: [buildCityBuildings({ buildings: [placed('a1', 'lot-a', 0), placed('b1', 'lot-b', 24)] })] }),
      [a, b] = ['a1', 'b1'].map(id => city.building(id));
    city.createLiveLayer({} as WebGL2RenderingContext, {} as LiveCityEnv);
    city.paint(buildingPaints(world, settings));
    expect(city.building('a1')).toBe(a);
    expect(city.building('b1')).not.toBe(b);
    const towns = layer.retarget.mock.calls[0][0] as LiveCityTowns;
    expect(towns.uploadOptions!.edit!.rects).toEqual([{ x0: 24, y0: 0, x1: 34, y1: 8 }]);
    // The same choice again, and nothing is sent.
    city.paint(buildingPaints(world, structuredClone(settings)));
    expect(layer.retarget).toHaveBeenCalledTimes(1);
    city.paint(undefined);
    expect(city.building('b1')).toBe(b);
    expect(layer.retarget).toHaveBeenCalledTimes(2);
  });

  it('is saved with the project and enters no generation key', () => {
    const settings = defaultSettings(),
      keys = JSON.stringify(resolveRustUrbanControls(settings, 'main', settings.options));
    settings.palettes = assignPalette(savePalette(undefined, town), { town: 'main', level: 'quarters', id: '3' }, town.id);
    expect(JSON.stringify(resolveRustUrbanControls(settings, 'main', settings.options))).toBe(keys);
    expect(parseProject(serializeProject(settings)).settings.palettes).toEqual(settings.palettes);
    settings.palettes = savePalette(undefined, { ...town, roofs: [{ material: 'cheese' }] });
    expect(() => parseProject(serializeProject(settings))).toThrow();
    expect(new Set(PRESET_PALETTES.map(palette => palette.id)).size).toBe(8);
  });
});
