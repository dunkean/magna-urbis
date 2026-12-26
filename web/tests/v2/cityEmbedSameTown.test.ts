import { describe, expect, it } from 'vitest';
import { cityEmbedEditorUrl, cityEmbedHints, cityEmbedSource } from '../../src/v2/cityEmbedInput';
import { cityEmbedSettings } from '../../src/v2/cityEmbedGeneration';
import { fmgBurgSettings } from '../../src/v2/externalCity/fmgBurgSettings';
import { generateTerrain, generateTowns, planRegion } from '../../src/v2/engine';
import { nativeCitiesOf } from '../../src/v2/nativeProducts';
import type { V2Settings } from '../../src/v2/contracts';

/** What FMG's Magna Urbis generator puts behind `#burg=`: x to the east and y to the south of the burg. */
const burg = {
  format: 'fmg-burg-v1',
  i: 7,
  name: 'Vel',
  mfcgSeed: '12340007',
  population: 300,
  group: 'village',
  port: false,
  walls: true,
  elevation: 80,
  temperature: 12,
  precipitation: 900,
  culture: { base: 'English', type: 'Generic' },
  river: true,
  coast: null as { water: string; sea: number } | null,
  network: {
    river: {
      points: [
        [-1, 0],
        [-0.33, 0],
        [0, 0.05],
        [0, 0.5],
        [0, 1],
      ],
      widthKm: 0.1,
    } as object | null,
    roads: [
      [
        [0, 0],
        [0.5, 0],
        [1, 0],
      ],
    ],
    trails: [],
  },
};
const link = (data: object) => new URL('https://magna-urbis.org/embed.html#' + new URLSearchParams({ burg: JSON.stringify(data) }));
/** The app's link, and the frame's: FMG adds `?preview=1` before the fragment. */
const both = (data: object) => {
  const app = new URLSearchParams(new URL(cityEmbedEditorUrl(link(data))).hash.slice(1)).get('city')!;
  return { app, frame: cityEmbedSource(new URL(link(data).href.replace('#', '?preview=1#'))) };
};

describe('the FMG frame and the app opened from it', () => {
  it('read one burg and lay its river, road and sea in their true directions', () => {
    const { app, frame } = both(burg);
    expect(frame).toBe(app);
    const settings = cityEmbedSettings(cityEmbedHints(frame), false);
    const recipe = fmgBurgSettings(cityEmbedHints(app));
    for (const part of ['terrain', 'region', 'roadOverrides', 'options', 'extent'] as const) if (part !== 'region') expect(settings[part]).toEqual(recipe[part]);
    expect(settings.region?.resolution).toBe(recipe.region?.resolution);
    const course = settings.terrain!.importedRiver!.points;
    expect(course[0][0]).toBeLessThan(0.05);
    expect(course.at(-1)![1]).toBeGreaterThan(0.95);
    const road = Object.values(settings.roadOverrides!.routes!)[0]!.at(-1)!.path.at(-1)!;
    expect(road.x).toBeCloseTo(settings.extent as number, 0);
    // 0 = east, 0.5 = north, 1 = west, 1.5 = south.
    const centre = (sea: number) => {
      const { terrain } = fmgBurgSettings(cityEmbedHints(both({ ...burg, port: true, river: false, coast: { water: 'ocean', sea }, network: { ...burg.network, river: null } }).frame));
      const ring = terrain!.coastTrace!.lines[0].points;
      const mean = (axis: number) => ring.filter((_, i) => i % 2 === axis).reduce((sum, v) => sum + v, 0) / (ring.length / 2);
      return [mean(0), mean(1)];
    };
    expect(centre(0)[0]).toBeGreaterThan(0.6);
    expect(centre(0.5)[1]).toBeLessThan(0.4);
    expect(centre(1)[0]).toBeLessThan(0.4);
    expect(centre(1.5)[1]).toBeGreaterThan(0.6);
  });

  it('keep a river port inland and accept a numeric seed', () => {
    expect(cityEmbedHints(both({ ...burg, port: true, mfcgSeed: 42 }).frame)).toMatchObject({ seed: 'mfcg-42', coast: 'none', port: true, river: 'river' });
  });

  it('generate one town, drawn in steps or in a single run', async () => {
    const settings = cityEmbedSettings(cityEmbedHints(both(burg).frame), false),
      layoutOnly: V2Settings = { ...settings, urban: { ...settings.urban, through: 'layout' } };
    const terrain = await generateTerrain(settings, undefined, undefined, undefined, undefined, { prepareDisplay: false, includeLandCover: false });
    const town = (world: Awaited<ReturnType<typeof planRegion>>) => ({
      cities: nativeCitiesOf(world).map(({ layouts, scene }) => ({ layouts, buildings: scene?.buildings.map(({ id, footprint }) => ({ id, footprint })) })),
      roads: world.roads?.map(({ path, width, kind }) => ({ path, width, kind })),
    });
    const app = await generateTowns(await planRegion(terrain, settings, undefined, true), settings, undefined, undefined, 'buildings', false, false);
    const layout = await generateTowns(await planRegion(terrain, settings, undefined, 'none'), layoutOnly, undefined, undefined, 'layout', false, false);
    const frame = await generateTowns(layout, settings, undefined, undefined, 'buildings', false, false);
    expect(town(frame).cities[0].buildings!.length).toBeGreaterThan(10);
    expect(town(layout).cities[0].layouts).toEqual(town(app).cities[0].layouts);
    expect(town(frame)).toEqual(town(app));
  }, 120000);
});
