import { describe, expect, it, vi } from 'vitest';
import type { World } from '../../src/gen/types';
import type { PlacedBuilding } from '../../../rust/bridge/urbanArchitecture';
import { assignPalette, buildingPaints, CULTURE_COLOURS, housePaint, inheritedPalette, palettePath, PRESET_PALETTES, removePalette, savePalette, type BuildingPalette, type PaletteSettings } from '../../src/v2/buildingPalettes';
import { buildCityBuildings } from '../../src/render/city/model/buildings';
import { paintBuildings } from '../../src/render/city/model/paint';
import { planBuildingColors } from '../../src/render/cityBuildingPalette';
import { roofFrame, volumeRoofPaint, volumeWallColor } from '../../src/render/city/buildingLook';
import { parseProject, serializeProject } from '../../src/v2/project';
import { resolveRustUrbanControls } from '../../src/v2/rustUrban';
import { defaultSettings } from '../../src/v2/settings';
import { createNativeCityMap } from '../../src/v2/nativeCityMap';
import { buildCityScene } from '../../src/render/city/model/scene';
import type { LiveCityTowns } from '../../src/render/city/live/contract';
import type { LiveCityEnv } from '../../src/render/live/contract';

const layer = vi.hoisted(() => ({ disposed: false, retarget: vi.fn() }));
vi.mock('../../src/render/city/live/townLayer', () => ({ createLiveCityLayer: () => layer }));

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
