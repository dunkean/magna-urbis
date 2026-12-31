import { describe, expect, it } from 'vitest';
import type { World } from '../../src/gen/types';
import { buildingRoof, massingFootprint, pieceTop, pieceVolumes, readMassing, type MassingPiece } from '../../src/render/cityMassing';
import { siteVisualScene, type CityBuilding } from '../../src/ui/urbanSilhouettes';
import type { UrbanSiteVisual } from '../../src/ui/urbanSiteStore';
import { applyCulturePavilion, validPavilion, type CulturePavilion } from '../../src/v2/culturePavilion';
import { readCultureVariant, stageCultureVariant, townCultureVariant } from '../../src/v2/cultureVariant';
import { validateSettings } from '../../src/v2/project';
import { parseProjectBinary, serializeProjectBinary } from '../../src/v2/projectBinary';
import { defaultSettings } from '../../src/v2/settings';
import { nativeCityRecords } from '../../src/v2/nativeProducts';

const pavilion: CulturePavilion = {
  contour: [
    [2, 2],
    [7, 2],
    [9, 5],
    [7, 8],
    [2, 8],
  ],
  height: 2.8,
  rise: 1.6,
};
const recipe = { base: 'bastide', surface: 'asphalt' as const, pavilion };

function home(id: string): UrbanSiteVisual {
  const body: MassingPiece = { floors: 2, eave_m: 6, rise_m: 2, roof: 'gable', ridges: [[20, 34, 30, 34]], cover: 'tile', wall: 'brick' };
  const programme = { role: 'dwelling.house', households: 2, massing: [body] };
  return {
    id,
    parcel_id: id,
    offset: 0,
    function: 'domestic',
    culture: { culture: 'bastide', pack: '', mode: 'historical_inspired', borrowing: null },
    programme,
    surface: [
      {
        outer: [
          { x: 20, y: 30 },
          { x: 30, y: 30 },
          { x: 30, y: 38 },
          { x: 20, y: 38 },
        ],
        holes: [],
      },
    ],
    preview: true,
    ground_z_m: 0,
    entrance: { x: 23, y: 30 },
    access_id: '',
  };
}
const massing = (b: CityBuilding) => readMassing(b.programme, b.footprint, b.id)!;

describe('user-drawn roof pavilions', () => {
  it('creates a raised volume with the drawn roof over an unchanged footprint and intact native sites', () => {
    const sites = [home('own'), home('other')];
    const source = siteVisualScene(sites);
    const scene = applyCulturePavilion(source, pavilion, b => b.id === 'own');
    expect(scene.buildings[0]).toBe(source.buildings[0]);
    const b = scene.buildings[1],
      pieces = massing(b);
    expect(pieces[0].floors).toBe(2);
    expect(b.domestic_units).toBe(2);
    expect(massingFootprint(b.footprint, pieces)).toEqual(b.footprint);
    const volumes = pieceVolumes(b.footprint[0], pieces[0]);
    expect(volumes).toHaveLength(2);
    expect(volumes[0].roof).toBe('flat');
    expect(volumes[1]).toMatchObject({ base_m: 6, eave_m: 8.8, roof: 'pyramid' });
    expect(volumes[1].shape.outer).toHaveLength(5);
    expect(volumes[1].shape.outer[0]).toEqual({ x: 22, y: 31.6 });
    expect(pieceTop(pieces[0])).toBeCloseTo(10.4);
    const roof = buildingRoof(b.footprint, pieces);
    expect(Math.max(...roof.flatMap(f => f.points.map(p => p.z)))).toBeCloseTo(10.4);
    expect(massing(siteVisualScene(sites).buildings[1])[0].roof).toBe('gable');
  });

  it('fits a flat pavilion to a rotated house and leaves a courtyard, a small roof and a workshop untouched', () => {
    const rotated = home('rotated'),
      court = home('court'),
      tiny = home('tiny'),
      workshop = home('workshop');
    rotated.surface[0].outer = rotated.surface[0].outer.map(({ x, y }) => ({ x: -y, y: x }));
    court.surface[0].holes.push([
      { x: 23, y: 32 },
      { x: 23, y: 33 },
      { x: 24, y: 33 },
    ]);
    tiny.surface[0].outer.forEach(p => (p.x *= 0.1));
    workshop.function = 'workshop';
    const source = siteVisualScene([rotated, court, tiny, workshop]);
    const scene = applyCulturePavilion(source, { ...pavilion, rise: 0 }, () => false);
    const top = massing(scene.buildings[0])[0].volumes![1];
    expect(top.roof).toBe('flat');
    expect(top.ring[0]).toEqual([-31.6, 22]);
    for (let i = 1; i < 4; i++) expect(scene.buildings[i]).toBe(source.buildings[i]);
  });

  it('rejects invalid dimensions, crossings, concavity and out-of-grid corners in both entry points', () => {
    for (const patch of [
      { height: 10 },
      { rise: -1 },
      { extra: 'x' },
      {
        contour: [
          [1, 1],
          [1, 2],
        ],
      },
      {
        contour: [
          [1, 1],
          [8, 8],
          [8, 1],
          [1, 8],
        ],
      },
      {
        contour: [
          [1, 1],
          [8, 1],
          [2, 2],
          [1, 8],
        ],
      },
      {
        contour: [
          [1, 1],
          [11, 1],
          [8, 8],
        ],
      },
      {
        contour: [
          [1, 1],
          [2, 1],
          [1, 2],
        ],
      },
    ]) {
      const invalid = { ...pavilion, ...patch };
      expect(validPavilion(invalid)).toBe(false);
      expect(readCultureVariant(JSON.stringify({ ...recipe, pavilion: invalid }))).toBeUndefined();
      const settings = { ...defaultSettings(), urban: { local: { main: { pavilion: invalid } } } };
      expect(() => validateSettings(settings)).toThrow(/pavillon/i);
    }
  });

  it('round-trips the contour and independent street surface in a binary project, then removes only the pavilion', async () => {
    const settings = defaultSettings();
    stageCultureVariant(settings, 'main', readCultureVariant(JSON.stringify(recipe))!);
    const sites = [home('house')];
    const scene = applyCulturePavilion(siteVisualScene(sites), pavilion, () => false);
    const data = Float32Array.of(10, 11, 12, 13);
    const grid = { data, w: 2, h: 2, cell: 3000 };
    const world: World = {
      seed: settings.options.seed,
      options: settings.options,
      mapSize: 6000,
      stats: {},
      terrain: { height: grid, slope: grid, flow: grid, water: new Uint8Array(4), receiver: new Int32Array(4).fill(-1), filled: data, seaLevel: 0, seaFraction: 0, coastline: [], lakes: [], rivers: [], downSide: 'S', seaSide: null },
      debug: { v2RustCities: { main: { sites, scene, layouts: [] } } },
    };
    const blob = await serializeProjectBinary(settings, world);
    const { settings: restored, world: opened } = await parseProjectBinary(await blob.arrayBuffer());
    const snapshot = nativeCityRecords(opened)!.main;
    expect(massing(snapshot.scene!.buildings[0])[0].volumes?.[1].ring).toEqual(massing(scene.buildings[0])[0].volumes?.[1].ring);
    expect(massing(siteVisualScene(snapshot.sites!).buildings[0])[0].roof).toBe('gable');
    expect(townCultureVariant(restored, 'main', 'medina')).toEqual(recipe);
    stageCultureVariant(restored, 'main', { base: 'bastide', surface: 'asphalt' });
    expect(restored.urban?.local?.main.pavilion).toBeUndefined();
    expect(restored.urban?.local?.main.streetSurface).toBe('asphalt');
  });
});
