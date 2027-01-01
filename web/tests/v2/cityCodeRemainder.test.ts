import { describe, expect, it } from 'vitest';
import type { V2Settings, V2UrbanSettings } from '../../src/v2/contracts';
import { codeBaseline, decodeCityCode, encodeCityCode, mapNotInCode } from '../../src/v2/cityCode';
import { writeExtras } from '../../src/v2/cityCodeExtras';
import { validateSettings } from '../../src/v2/project';

type Town = NonNullable<V2UrbanSettings['local']>[string];
/** One value for every field of a town: a new field does not compile here until it has its own. Seeds and the stage of a
 * run belong to the recipe's root seed and to the engine. */
const town: Required<Omit<Town, 'seed' | 'seeds'>> = {
  through: 'buildings',
  streetSurface: 'asphalt',
  pavilion: {
    contour: [
      [2, 2],
      [8, 2],
      [8, 8],
      [2, 8],
    ],
    height: 3,
    rise: 1,
  },
  growth: { from: 1000, target: 2000 },
  layout: {
    density: 0.8123,
    wallStiffness: null,
    styleSheet: { plots: { medina: 1 } } as never,
    programme: { minHousingOccupancy: 5, portPopulation: 500, functions: {}, lore: ['old mint'], counts: { 'worship.parish': 3 }, countMode: 'force' } as never,
    overrides: { quarters: { '2': { density: 0.7321, deleted: true } }, walls: { 'outer-0': { present: false } } },
  },
  parcels: { params: { frontage: 6.5 }, overrides: { blocks: { 'block:0123456789abcdef': { salt: 2 } } } } as never,
  houses: { culture: 'medina' } as never,
};
const reopen = (settings: V2Settings): V2Settings => {
  const code = encodeCityCode(settings),
    decoded = decodeCityCode(code).settings;
  expect(encodeCityCode(decoded)).toBe(code);
  return decoded;
};
const withTown = (fields: object): V2Settings => ({ ...codeBaseline(), urban: { local: { main: structuredClone(fields) as Town } } });
const rest = (...entries: unknown[]) => 'magnas:' + writeExtras({ rest: entries } as never);

describe('settings that the sections of a code do not name', () => {
  it('gives back every field of a town, alone and together, without touching the recipe', () => {
    for (const fields of [town, ...Object.entries(town).map(([key, value]) => ({ [key]: value }))]) {
      const settings = withTown(fields),
        before = structuredClone(settings);
      validateSettings(settings);
      const decoded = reopen(settings);
      expect(decoded.urban!.local!.main).toEqual(fields);
      expect(settings).toEqual(before);
      expect(mapNotInCode(settings, undefined, [])).toBe(false);
    }
  });
  it('carries settings that do not exist yet, in a town and in the recipe', () => {
    const settings = Object.assign(withTown({ futureTown: { a: [1, { b: 2 }] }, layout: { futureLayout: 'x', programme: { futureRole: 0 } } }), { futureChoice: { deep: true } });
    const decoded = reopen(settings);
    expect(decoded.urban).toEqual(settings.urban);
    expect(decoded).toMatchObject({ futureChoice: { deep: true } });
  });
  it('gives back floor plans, palettes, the origin of the names and the absence of a default', () => {
    const settings = codeBaseline();
    settings.interiors = { 'main/a': 3 };
    settings.palettes = { library: [{ id: 'own', name: 'Mine', roofs: [{ material: 'tile', color: '#aa5533' }], walls: [] }], towns: { main: { town: 'own' } } };
    settings.naming = { toponymCulture: 'medina', local: { main: { source: 'invented' } } };
    delete settings.terrain!.hydrology;
    const decoded = reopen(settings);
    for (const key of ['interiors', 'palettes', 'naming'] as const) expect(decoded[key]).toEqual(settings[key]);
    expect(decoded.terrain!.hydrology).toBeUndefined();
  });
  it('leaves the code of an undone edit as it was', () => {
    const settings = withTown({ layout: { overrides: { quarters: {} } }, parcels: { overrides: {} } });
    settings.local.main = {};
    settings.region = {};
    settings.naming = { labels: {} };
    expect(encodeCityCode(settings)).toBe('magnas');
  });
  it('keeps this computer, the look and the run out, and says when the map is not in the code', () => {
    const settings = withTown({ layout: { growthBase: { from: 1, layout: {} } } });
    settings.runtime!.localServer = 'http://127.0.0.1:8791';
    settings.scene = { season: 1 } as never;
    expect(encodeCityCode(settings)).toBe('magnas');
    expect(mapNotInCode(settings, undefined, [])).toBe(false);
    settings.workshopBuildings = { 'main/a': { source: 'x', center: { x: 1, y: 1 }, angle: 0, parcel: 'p' } };
    expect(encodeCityCode(settings)).toBe('magnas');
    expect(mapNotInCode(settings, undefined, [])).toBe(true);
    settings.workshopBuildings = {};
    expect(mapNotInCode(settings, undefined, [])).toBe(false);
  });
  it('refuses a malformed remainder, a setting that never travels and an invalid value', () => {
    expect(decodeCityCode(rest([['interiors', 'main/a'], 2])).settings.interiors).toEqual({ 'main/a': 2 });
    for (const entry of [
      'interiors',
      [[], 1],
      [['interiors', 3], 1],
      [['__proto__', 'polluted'], 1],
      [['interiors', 'constructor'], 1],
      [['runtime', 'localServer'], 'http://example.org'],
      [['runtime'], { localServer: 'http://example.org' }],
      [['options'], { seed: 'abcdef' }],
      [['extent', 'x'], 1],
      [['interiors', 'main/a'], -1],
      [['urban', 'local', 'main', 'streetSurface'], 'lava'],
      [['urban', 'local', 'main', 'layout', 'programme'], { minHousingOccupancy: 99 }],
      [['urban', 'layout', 'programme', 'counts'], { 'worship.parish': -1 }],
    ])
      expect(() => decodeCityCode(rest(entry)), JSON.stringify(entry)).toThrow('Incomplete or corrupt code.');
    expect(() => decodeCityCode('magnas:' + writeExtras({ unknown: 1 } as never))).toThrow('Incomplete or corrupt code.');
  });
});
