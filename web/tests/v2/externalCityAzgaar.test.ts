import { describe, expect, it } from 'vitest';
import { parseAzgaarBurg } from '../../src/v2/externalCity/azgaar';
import { FMG_BASE_CULTURES, TRIBAL_CULTURES, FMG_CULTURE_PROFILES, FMG_NAME_BASES, muCultureForFmg, pickMuCulture } from '../../src/v2/externalCity/azgaarTables';
import cityCodeDefaults from '../../src/v2/cityCodeDefaults.json';
import cultureMapping from '../../src/v2/externalCity/fmgCultureMapping.json';

/** A culture drawn among pool (the draw itself is seeded per town). */
const oneOf = (pool: readonly string[]) => expect.stringMatching(new RegExp(`^(${pool.join('|')})$`));
import { FMG_EXPORT_SCRIPT } from '../../src/v2/externalCity/fmgExport';
import { decodeCityCode, encodeCityCode, UNRECOGNISED_INPUT } from '../../src/v2/cityCode';
import { fmgWaterShore } from '../../src/v2/externalCity/fmgShore';
import { fmgCityNetwork } from '../../src/v2/externalCity/fmgNetwork';
import { rasterizeCoastTrace } from '../../src/v2/coastTrace';
import { cityEmbedSettings } from '../../src/v2/cityEmbedGeneration';
import { effectiveTerrainSettings } from '../../src/v2/terrainSettings';
import { applyExternalCity } from '../../src/v2/externalCity/apply';
import { anchoredFmgBurg, clipFmgRoadOverrides, planFmgBurgAccess } from '../../src/v2/externalCity/fmgBurgSite';
import type { World } from '../../src/gen/types';
import type { RoadOutput, RoadSite } from '../../../rust/bridge/settlements';
import { sampleFmgCurve } from '../../src/v2/externalCity/fmgPath';
import { defaultSettings } from '../../src/v2/settings';
import { withImportedRiver } from '../../src/v2/externalCity/importedRiver';
import { effectiveRegion } from '../../src/v2/regionSettings';

const HEADER =
  'Id,Burg,Province,Province Full Name,State,State Full Name,Culture,Religion,Group,Type,Population,Market,Product,Wealth,Prosperity,Balance,Adjustments,X,Y,Latitude,Longitude,Elevation (ft),Temperature,Temperature likeness,Capital,Port,Citadel,Walls,Plaza,Temple,Shanty Town,Emblem,Preview link,Tags';
const LINK = 'https://watabou.github.io/city-generator/?name=Ulmdorf&population=12345&size=31&seed=4815162342&river=1&coast=0&farms=1&citadel=1&urban_castle=0&hub=1&plaza=1&greens=1&temple=1&walls=1&shantytown=0&style=natural';
const ROW = `7,Ulmdorf,Ulmia,"Margraviate of Ulmia, North",Shwazenland,Kingdom of Shwazenland,Shwazen,Old Faith,city,River,12345,,0,0,,0,,512.3,300.1,48.2,10.1,1968,70°F,Germany,capital,,citadel,walls,plaza,temple,,"{t1:gules;ordinary:[]}",${LINK},"trade, old"`;

describe('parseAzgaarBurg', () => {
  it('fits a river village to its nearest recorded river and leaves other courses in place', () => {
    const hints = parseAzgaarBurg(
      JSON.stringify({
        format: 'fmg-burg-v1',
        i: 36,
        name: 'Rive',
        type: 'River',
        population: 1200,
        river: false,
        network: {
          landRoutes: [],
          rivers: [
            {
              id: 17,
              name: 'Outlying',
              widthKm: 0.02,
              points: [
                [-2, -0.57],
                [2, -0.57],
              ],
            },
            {
              id: 18,
              name: 'Village',
              widthKm: 0.025,
              points: [
                [-2, 0.45],
                [0, 0.39],
                [2, 0.45],
              ],
            },
          ],
        },
      }),
    )!;
    expect(hints).toMatchObject({ river: 'river', riverfront: true });
    const settings = cityEmbedSettings(hints, false);
    expect(settings.region?.placement?.list?.[0].siteType).toBe('meander');
    const trace = settings.terrain!.importedRiver!,
      extent = settings.extent as number;
    const nearest = trace.points.reduce((best, [x, y]) => Math.min(best, Math.hypot(x - 0.5, y - 0.5) * extent), Infinity);
    expect(nearest - trace.width / 2).toBeLessThan(35);
    expect(settings.naming?.labels?.['river:1'].text).toBe('Village');
    expect(trace.branches?.[0].points[0][1]).toBeCloseTo(0.5 - 570 / extent);
    const withoutTrace = cityEmbedSettings({ ...hints, network: { rivers: [] } }, false);
    // The source says there is a river, not where: it gets a course on the town's bank, the same for the same seed.
    const drawn = withoutTrace.terrain!.importedRiver!;
    expect(drawn.points.reduce((best, [x, y]) => Math.min(best, Math.hypot(x - 0.5, y - 0.5)), 1)).toBeLessThan(0.1);
    expect(cityEmbedSettings({ ...hints, network: { rivers: [] } }, false).terrain!.importedRiver).toEqual(drawn);
    // A town by the sea has its river mouth on the side of the shore.
    const mouth = cityEmbedSettings({ ...hints, network: undefined, coast: 'E', shoreBearing: 0, port: true }, false).terrain!.importedRiver!.points.at(-1)!;
    expect(mouth[0]).toBeGreaterThan(0.95);
  });
  it('imports the town-bank river and main land roads in the same local frame', () => {
    const cells = { r: [1], area: [16], p: [[0, 0]] as [number, number][], routes: { 0: { 1: 2, 2: 3 } } };
    const river = {
      i: 1,
      source: 4,
      width: 0.04,
      cells: [4, 0, 5],
      points: [
        [-8, 0.2],
        [0, 0.15],
        [8, 0.3],
      ] as [number, number][],
    };
    const network = fmgCityNetwork(
      {
        cells,
        rivers: [river],
        routes: [
          {
            i: 2,
            group: 'roads',
            points: [
              [0, -4, 1],
              [0, 0, 0],
              [0, 4, 4],
            ],
          },
          {
            i: 3,
            group: 'trails',
            points: [
              [-8, -8, 2],
              [0, 0, 0],
            ],
          },
        ],
      },
      0,
      0,
      0,
    );
    expect(network.roads).toHaveLength(1);
    const hints = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 1, name: 'Crossing', population: 2500, river: true, network }))!;
    const preview = cityEmbedSettings(hints, false, 'compact', { size: 'normal' });
    expect(preview.terrain?.importedRiver?.width).toBeGreaterThan(15);
    const riverPath = preview.terrain!.importedRiver!.points;
    expect(riverPath.length).toBeGreaterThan(network.river!.points.length * 2);
    expect(riverPath[0][0]).toBe(0);
    expect(riverPath.at(-1)![0]).toBe(1);
    const bank = riverPath.find(([x]) => Math.abs(x - 0.5) < 0.02)![1];
    expect(bank).toBeGreaterThan(0.51);
    expect(bank).toBeLessThan(0.54);
    const road = preview.roadOverrides!.routes!['draw:fmg-0'][0];
    expect(preview.region?.fmgAnchor).toEqual({ x: 600, y: 600 });
    expect(road.path).toContainEqual({ x: 600, y: 600 });
    expect(road.path.some(p => p.y > 1093 && p.y < 1193 && Math.abs(p.x - 600) > 2)).toBe(true);
    expect(road.path.at(-1)).toMatchObject({ x: 600, y: 1200 });
    expect(preview.region?.roads?.exits).toEqual({ highway: 0, main: 0, local: 0, track: 0 });
    expect(anchoredFmgBurg(preview, effectiveRegion(preview).placement)?.key).toBe('main');
    const edited = { ...preview, local: { ...preview.local, main: { ...preview.local.main, center: { x: 550, y: 680 } } } };
    expect(anchoredFmgBurg(edited, effectiveRegion(edited).placement)).toBeUndefined();
  });
  it('keeps a source near the town centre and a connected eastern trail', () => {
    const cells = { r: [63], area: [103], p: [[0, 0]] as [number, number][], routes: { 0: { 1: 9, 2: 99 } } };
    const network = fmgCityNetwork(
      {
        cells,
        rivers: [
          {
            i: 63,
            source: 0,
            width: 0.11,
            cells: [0, 3],
            points: [
              [0, 0],
              [2, 8],
              [6, 20],
            ],
          },
        ],
        routes: [
          {
            i: 9,
            group: 'roads',
            points: [
              [0, 0, 0],
              [-8, 4, 1],
              [-30, 10, 4],
            ],
          },
          {
            i: 99,
            group: 'trails',
            points: [
              [0, 0, 0],
              [14.56, 4.98, 2],
              [15.52, -0.81, 5],
              [22.83, -7.75, 6],
            ],
          },
          {
            i: 100,
            group: 'trails',
            points: [
              [10, -8, 7],
              [7, -1, 8],
            ],
          },
        ],
      },
      0,
      0,
      0,
    );
    expect(network.river?.headwater).toBe(true);
    expect(network.trails).toHaveLength(1);
    const hints = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 18, name: 'Salyreragyrt', population: 7240, river: true, network }))!;
    const settings = cityEmbedSettings(hints, false, 'compact', { size: 'normal' });
    const channel = settings.terrain!.importedRiver!;
    expect(channel.headwater).toBe(true);
    expect(Math.hypot(channel.points[0][0] - 0.5, channel.points[0][1] - 0.5)).toBeLessThan(0.07);
    const roads = Object.values(settings.roadOverrides!.routes!).flat();
    expect(roads.map(r => r.cls)).toEqual(['main', 'local']);
    expect(roads[1].path.at(-1)!.x).toBeGreaterThan(roads[1].path[0].x);
  });

  it('crops nearby FMG routes to each preview extent and retains their bends and real ends', () => {
    const graph = {
      cells: { r: [0], area: [1], p: [[0, 0]] as [number, number][] },
      routes: [
        {
          i: 18,
          group: 'roads',
          points: [
            [-2, -0.3, 10],
            [0, -0.2, 11],
            [2, -0.3, 12],
          ],
        },
        {
          i: 19,
          group: 'trails',
          points: [
            [-0.2, 0.1, 13],
            [0.2, 0.3, 14],
          ],
        },
        {
          i: 20,
          group: 'trails',
          points: [
            [-2, 0.85, 15],
            [2, 0.85, 16],
          ],
        },
        {
          i: 21,
          group: 'searoutes',
          points: [
            [-2, 0.25, 16],
            [2, 0.25, 17],
          ],
        },
      ],
    };
    const network = fmgCityNetwork(graph, 0, 0, 0, 1, 1.65);
    expect(network.roads).toBeUndefined();
    expect(network.landRoutes?.map(r => r.id).sort()).toEqual([18, 19, 20]);
    const hints = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 1, name: 'Crossing', population: 2500, river: false, network }))!;
    const preview = cityEmbedSettings(hints, false, 'compact', { size: 'normal' });
    const routes = preview.roadOverrides!.routes!;
    expect(Object.keys(routes).sort()).toEqual(['draw:fmg-route-18', 'draw:fmg-route-19']);
    const points = (id: number) => routes[`draw:fmg-route-${id}`][0].path.map(p => [Math.round(p.x), Math.round(p.y)]);
    expect(routes['draw:fmg-route-18'][0].cls).toBe('main');
    expect(points(18).length).toBeGreaterThan(3);
    expect(points(18)[0][0]).toBe(0);
    expect(points(18).at(-1)?.[0]).toBe(1200);
    expect(points(18)).toContainEqual([600, 400]);
    expect(routes['draw:fmg-route-19'][0].cls).toBe('local');
    expect(points(19)).toEqual([
      [400, 700],
      [800, 900],
    ]);
    expect(cityEmbedSettings(hints, false, 'compact', { size: 'large' }).roadOverrides?.routes?.['draw:fmg-route-20']).toBeDefined();
    const curvedExport = fmgCityNetwork(graph, 0, 0, 0, 1, 0.6, undefined, sampleFmgCurve);
    expect(curvedExport.landRoutes?.find(route => route.id === 18)?.points.length).toBeGreaterThan(3);
  });
  it('connects a serving route beyond the town at a real junction and distinguishes a bypass', async () => {
    const town = { key: 'main', center: { x: 500, y: 500 }, culture: 'european-organic', population: 2500, radius: 150 };
    const road = [
      { x: 0, y: 170 },
      { x: 500, y: 170 },
      { x: 1000, y: 170 },
    ];
    const world = { mapSize: 1000, terrain: { water: new Uint8Array(100), height: { cell: 100, w: 10 } } } as World;
    const run = async ([a, b]: RoadSite[]): Promise<RoadOutput> => ({
      warnings: [],
      unreachable: [],
      routes: 1,
      lengthByClass: {},
      lengthBySurface: {},
      ms: 0,
      junctions: [a, b].map(site => ({ site: site.key, point: site.center, degree: 1 })),
      segments: [{ a: 0, b: 1, path: [a.center, b.center], class: 'local', width: 4, profile: 'medieval', surface: 'dirt', crossings: [], length: 330, grade: 0, importance: 0 }],
    });
    const piece = { path: road, width: 6, cls: 'main' as const };
    const bypass = await planFmgBurgAccess(world, town, { 'draw:fmg-route-19': [piece] }, 10, false, false, run);
    expect(bypass).toEqual({ reachesFrame: false, pieces: [] });
    const access = await planFmgBurgAccess(world, town, { 'draw:fmg-route-19:burg': [piece] }, 10, false, false, run);
    expect(access.reachesFrame).toBe(true);
    expect(access.pieces[0].path).toEqual([town.center, { x: 500, y: 170 }]);
  });
  it('keeps only the dry parts of an imported road crossing open water and an island', () => {
    const ring = (left: number, right: number) => [
      { x: left, y: 0 },
      { x: right, y: 0 },
      { x: right, y: 100 },
      { x: left, y: 100 },
    ];
    const piece = {
      path: [
        { x: 0, y: 50 },
        { x: 100, y: 50 },
      ],
      width: 6,
      cls: 'main' as const,
    };
    const routes = { 'draw:fmg-route-2:burg': [piece], 'draw:user-road': [piece] };
    const clipped = clipFmgRoadOverrides({ coastline: [ring(25, 75)], islands: [ring(45, 55)] }, { routes })!.routes!;
    expect(clipped['draw:fmg-route-2:burg'].map(part => part.path.map(point => Math.round(point.x * 1000) / 1000))).toEqual([
      [0, 25],
      [45, 55],
      [75, 100],
    ]);
    expect(clipped['draw:user-road']).toBe(routes['draw:user-road']);
    expect(routes['draw:fmg-route-2:burg'][0]).toBe(piece);
  });
  it('retains the local approach when the serving route falls outside the measured map window', () => {
    const graph = {
      cells: { r: [0], area: [1], p: [[0, 0]] as [number, number][], routes: { 0: { 1: 23 } } },
      routes: [
        {
          i: 23,
          group: 'roads',
          points: [
            [-5, 1, 1],
            [0, 1, 0],
            [5, 1, 1],
          ],
        },
      ],
    };
    const network = fmgCityNetwork(graph, 0, 0, 0, 10, 1.65);
    expect(network.landRoutes?.[0]).toMatchObject({ id: 23, points: [], local: expect.arrayContaining([[0, 0]]) });
    const hints = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 1, name: 'Crossing', population: 2500, river: false, network }))!;
    const preview = cityEmbedSettings(hints, false, 'compact', { size: 'normal' });
    const points = preview.roadOverrides!.routes!['draw:fmg-route-23:burg'][0].path;
    expect(points).toContainEqual({ x: 600, y: 600 });
    expect([points[0].x, points.at(-1)?.x]).toEqual([0, 1200]);
  });
  it('traces a multi-edge ocean shore with a dry port centre at both map sizes', () => {
    const p: [number, number][] = [
      [-5, -2],
      [-3, -1],
      [0, 0],
      [3, 1.3],
      [5, 2],
      [5, 6],
      [-5, 6],
    ];
    const graph = {
      cells: {
        t: [1, -1],
        haven: [1, 0],
        f: [0, 1],
        area: [16, 16],
        p: [
          [0, 0.8],
          [1, -2],
        ] as [number, number][],
      },
      vertices: { p, c: p.map((_, i) => (i < 5 ? [0, 1] : [0])) },
      features: [
        { type: 'island', vertices: p.map((_, i) => i) },
        { type: 'ocean', vertices: [] },
      ],
    };
    const coast = fmgWaterShore(graph, 0, 0, 0.8)!;
    expect(coast.shore?.points).toHaveLength(7);
    expect(coast.sea).toBeGreaterThan(0.35);
    expect(coast.sea).toBeLessThan(0.45);
    const input = { format: 'fmg-burg-v1', i: 6, name: 'Harbour', port: true, population: 2500, coast };
    const hints = parseAzgaarBurg(JSON.stringify(input))!;
    const studio = decodeCityCode(JSON.stringify(input)).settings,
      preview = cityEmbedSettings(hints, false, 'compact', { size: 'normal' });
    expect(preview.region?.placement?.list?.[0]).toMatchObject({ population: 2500, position: { x: 600, y: 600 }, siteType: 'harbor' });
    for (const settings of [studio, preview]) {
      const mask = rasterizeCoastTrace(settings.terrain!.coastTrace!, 40);
      expect(mask[20 * 40 + 20]).toBe(0);
      expect(mask[16 * 40 + 20]).toBe(1);
      expect(mask[3 * 40 + 30]).toBe(1);
      expect(mask[35 * 40 + 12]).toBe(0);
    }
    expect(effectiveTerrainSettings(preview, 1200).islandMode).toMatch(/^traced:/);
    const lakeGraph = {
      ...graph,
      features: [
        { type: 'island', vertices: [] },
        { type: 'lake', vertices: graph.features[0].vertices },
      ],
    };
    const lakeshore = fmgWaterShore(lakeGraph, 0, 0, 0.8);
    expect(lakeshore).toMatchObject({ water: 'lake', shore: { points: coast.shore?.points } });
    const lakePort = parseAzgaarBurg(JSON.stringify({ ...input, coast: lakeshore }))!;
    expect(cityEmbedSettings(lakePort, false).terrain?.coastTrace).toBeDefined();
    expect(cityEmbedSettings(lakePort, false).region?.placement?.list?.[0].siteType).toBe('harbor');
    const measured = fmgWaterShore(graph, 0, 0, 0.8, 2)!.shore!;
    expect(measured.km).toBeCloseTo(1.6 * Math.cos(Math.atan(1.3 / 3)), 3);
    expect(measured.unitKm).toBe(10);
  });

  it('keeps a local shore for an FMG port with a bearing and a null shore survey', () => {
    const input = {
      format: 'fmg-burg-v1',
      i: 17,
      name: 'Port',
      population: 3000,
      port: true,
      river: false,
      coast: null,
      mfcg: 'https://watabou.github.io/city-generator/?coast=1&sea=0.57&seed=1230017',
      network: {
        unitKm: 70,
        reachKm: 2,
        rivers: [],
        landRoutes: [
          {
            id: 2,
            trail: true,
            points: [
              [1.9, 0.7],
              [0, 0],
            ],
          },
        ],
      },
    };
    const hints = parseAzgaarBurg(JSON.stringify(input))!;
    expect(hints).toMatchObject({ coast: 'N', port: true, river: 'none' });
    expect(hints.shoreBearing).toBeCloseTo(0.57);
    for (const settings of [applyExternalCity(hints, defaultSettings()), cityEmbedSettings(hints, false)]) {
      const mask = rasterizeCoastTrace(settings.terrain!.coastTrace!, 40);
      expect(settings.region?.placement?.list?.[0].siteType).toBe('harbor');
      expect([mask[10 * 40 + 20], mask[20 * 40 + 20], mask[30 * 40 + 20]]).toEqual([1, 0, 0]);
    }
    const inland = parseAzgaarBurg(JSON.stringify({ ...input, port: false }))!;
    expect(cityEmbedSettings(inland, false).terrain?.coastTrace).toBeUndefined();
  });

  it('lays the town river and its confluence from FMG topology and orientation, on the town bank', () => {
    // 1 map unit = 1 km, an FMG cell about 1.25 km. The main river runs 100 m south of the burg; a creek joins it 300 m
    // east, another one 1 km east, a third one 5 km east (beyond the exported reach).
    const graph = {
      cells: { r: [1], area: [1], p: [[0, 0]] as [number, number][] },
      rivers: [
        {
          i: 3,
          parent: 1,
          cells: [],
          points: [
            [5, -10],
            [5, 0.1],
          ] as [number, number][],
          width: 0.01,
          name: 'Far',
          type: 'Creek',
        },
        {
          i: 2,
          parent: 1,
          cells: [],
          points: [
            [0.3, -10],
            [0.3, 0.1],
          ] as [number, number][],
          width: 0.01,
          name: 'Bram',
          type: 'Creek',
        },
        {
          i: 4,
          parent: 1,
          cells: [],
          points: [
            [1, -10],
            [1, 0.1],
          ] as [number, number][],
          width: 0.008,
          name: 'Wend',
          type: 'Fork',
        },
        {
          i: 1,
          parent: 0,
          cells: [],
          points: [
            [-10, 0.1],
            [10, 0.1],
          ] as [number, number][],
          width: 0.05,
          discharge: 120,
          name: 'Saltwater',
          type: 'River',
        },
      ],
    };
    const network = fmgCityNetwork(graph, 0, 0, 0, 1, 3 * 0.55);
    expect(network.unitKm).toBe(1.25);
    expect(network.rivers?.map(r => [r.id, r.name, r.joins, r.town])).toEqual([
      [1, 'Saltwater', undefined, true],
      [2, 'Bram', 1, undefined],
      [4, 'Wend', 1, undefined],
    ]);
    const hints = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 5, name: 'Ford', population: 2500, river: true, network }))!;
    const onLine = (line: [number, number][], [x, y]: [number, number]) =>
      Math.min(
        ...line.slice(1).map((b, i) => {
          const a = line[i],
            dx = b[0] - a[0],
            dy = b[1] - a[1],
            t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
          return Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y);
        }),
      );
    const width = 2.5 * Math.sqrt(120);

    for (const [settings, extent] of [
      [applyExternalCity(hints, defaultSettings()), 3000],
      [cityEmbedSettings(hints, false, 'compact', { size: 'normal' }), 1200],
    ] as const) {
      expect(settings.extent).toBe(extent);
      const river = settings.terrain!.importedRiver!;
      // The town river keeps FMG's west-east course, along the town's bank on FMG's side (the burg lies north of it).
      expect(river.width).toBeCloseTo(width, 6);
      expect(river.points.at(0)).toEqual([0, 0.5 + (Math.max(12, extent / 64) + width / 2) / extent]);
      expect(river.points.at(-1)![0]).toBe(1);
      for (const [, y] of river.points) expect(y).toBeCloseTo(0.5 + (Math.max(12, extent / 64) + width / 2) / extent, 9);
      // Both creeks meet it east of the town, in FMG's order, within the town's surroundings, at FMG's width ratios.
      expect(river.branches).toHaveLength(2);
      const [bram, wend] = river.branches!;
      for (const branch of river.branches!) {
        expect(branch.host).toBe(0);
        expect(onLine(river.points, branch.points.at(-1)!)).toBeLessThan(1e-9);
        expect(branch.points[0][1]).toBe(0);
      }
      expect(bram.points.at(-1)![0]).toBeGreaterThan(0.5);
      expect(wend.points.at(-1)![0]).toBeGreaterThan(bram.points.at(-1)![0]);
      expect(wend.points.at(-1)![0]).toBeLessThanOrEqual(0.65 + 1e-9);
      expect(bram.width / river.width).toBeCloseTo(0.2, 6);
      expect(wend.width / river.width).toBeCloseTo(0.16, 6);
      // No river, stream or lake of the terrain engine's own.
      expect(settings.terrain?.hydrology).toMatchObject({ enabled: true, riverMode: 'vector', main: 'none', density: 0, coastalStreams: 0, lakes: 'none' });
      expect(effectiveTerrainSettings(settings, extent).hydrology).toMatchObject({ main: 'none', density: 0, lakes: 'none' });
      expect(settings.naming?.labels).toMatchObject({ 'river:1': { text: 'Saltwater River' }, 'river:2': { text: 'Bram Creek' }, 'river:3': { text: 'Wend Fork' } });
    }

    // A creek whose confluence lies beyond the neighbouring FMG cells is not the town's: one river.
    const far = {
      unitKm: 1.25,
      river: network.river,
      rivers: [
        {
          id: 1,
          town: true,
          widthKm: 0.05,
          discharge: 120,
          points: [
            [-3, 0.1],
            [3, 0.1],
          ],
        },
        {
          id: 2,
          joins: 1,
          widthKm: 0.01,
          points: [
            [2.5, -3],
            [2.5, 0.1],
          ],
        },
      ],
    };
    const lone = cityEmbedSettings(parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 5, name: 'Ford', population: 2500, river: true, network: far }))!, false);
    expect(lone.terrain?.importedRiver?.branches).toBeUndefined();
    // A river crossing the crop without touching the burg's cell keeps its measured position.
    const elsewhere = cityEmbedSettings(
      parseAzgaarBurg(
        JSON.stringify({
          format: 'fmg-burg-v1',
          i: 5,
          name: 'Ford',
          population: 2500,
          river: false,
          network: {
            unitKm: 1.25,
            rivers: [
              {
                id: 2,
                widthKm: 0.01,
                points: [
                  [0.5, -3],
                  [0.5, 3],
                ],
              },
            ],
          },
        }),
      )!,
      false,
      'compact',
      { size: 'normal' },
    );
    expect(elsewhere.terrain?.importedRiver?.points).toEqual([
      [0.5 + 500 / 1200, 0],
      [0.5 + 500 / 1200, 1],
    ]);
    expect(elsewhere.terrain?.hydrology).toMatchObject({ density: 0, main: 'none' });

    // An older export without measured rivers keeps the single local river and the generated names, still alone.
    const old = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 5, name: 'Ford', population: 2500, river: true, network: fmgCityNetwork(graph, 0, 0, 0) }))!;
    const single = cityEmbedSettings(old, false);
    expect(single.terrain?.importedRiver?.branches).toBeUndefined();
    expect(single.naming?.labels).toBeUndefined();
    expect(single.terrain?.hydrology).toMatchObject({ density: 0, main: 'none', lakes: 'none' });
    // FMG gives no river: the studio's terrain engine adds none either.
    const dry = applyExternalCity(parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 6, name: 'Dry', population: 2500, river: false, coast: null }))!, defaultSettings());
    expect(dry.terrain?.importedRiver).toBeUndefined();
    expect(dry.terrain?.hydrology).toMatchObject({ density: 0, main: 'none' });
  });

  it('keeps the outlet and successive tributaries of the town river', () => {
    const rivers = [
      {
        id: 5,
        town: true,
        joins: 4,
        name: 'Town',
        widthKm: 0.03,
        points: [
          [-2, 0.1],
          [0, 0.1],
          [0.15, 0.15],
        ],
      },
      {
        id: 4,
        name: 'Outlet',
        widthKm: 0.05,
        points: [
          [0.15, -2],
          [0.15, 0.15],
          [0.3, 2],
        ],
      },
      {
        id: 6,
        joins: 5,
        name: 'Fork',
        widthKm: 0.01,
        points: [
          [-0.08, -2],
          [-0.08, 0.1],
        ],
      },
      {
        id: 7,
        joins: 6,
        name: 'Brook',
        widthKm: 0.008,
        points: [
          [-2, -0.25],
          [-0.08, -0.25],
        ],
      },
    ];
    const hints = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 12, population: 2500, river: true, network: { rivers, unitKm: 1.25 } }))!;
    const settings = cityEmbedSettings(hints, false, 'compact', { size: 'normal' });
    const river = settings.terrain!.importedRiver!;
    const courses = [river, ...river.branches!];
    expect(river.branches!.map(r => r.host)).toEqual([0, 1, 2]);
    for (const [i, branch] of river.branches!.entries()) expect(courses[i].points).toContainEqual(branch.points.at(-1));
    expect(Object.values(settings.naming!.labels!).map(label => label.text)).toEqual(['Outlet', 'Town', 'Fork', 'Brook']);
  });

  it('keeps only the measured town river at Colonia Mariana, whose downstream receiver is outside the crop', () => {
    const data = {
      format: 'fmg-burg-v1',
      i: 89,
      name: 'Colonia Mariana',
      population: 14781,
      river: true,
      confluence: false,
      network: {
        unitKm: 69.4622,
        rivers: [
          {
            id: 62,
            name: 'Flumen Cervorum',
            widthKm: 2.9888,
            discharge: 91,
            points: [
              [-3.575, -0.301],
              [-1.488, 1.164],
              [-1.28, 1.32],
              [-1.281, 1.479],
              [-1.369, 3.09],
              [-1.4, 3.575],
            ],
            town: true,
            joins: 32,
          },
          {
            id: 32,
            name: 'Flumen Orientale',
            widthKm: 3.3306,
            discharge: 647,
            points: [],
            local: [
              [-0.5068, 1.2193],
              [-0.2628, 1.0023],
              [-0.1183, 0.6943],
              [0.1117, 0.4532],
              [0.4092, 0.6036],
              [1.0496, 0.7632],
            ],
          },
        ],
      },
    };
    const settings = (confluence: boolean) => cityEmbedSettings(parseAzgaarBurg(JSON.stringify({ ...data, confluence }))!, false);
    const plain = settings(false);
    expect(plain.terrain?.importedRiver?.points.length).toBeGreaterThan(2);
    expect(plain.terrain?.importedRiver?.branches).toBeUndefined();
    expect(Object.values(plain.naming!.labels!).map(label => label.text)).toEqual(['Flumen Cervorum']);
    expect(settings(true).terrain?.importedRiver?.branches).toHaveLength(1);
    data.network.rivers[1].points = [
      [-1.4, 3.575],
      [-0.5, 2.7],
      [3.575, 3.1],
    ];
    expect(settings(false).terrain?.importedRiver?.branches).toHaveLength(1);
  });

  it('exports and imports a town confluence outside the measured crop without losing its tributary', () => {
    const graph: Parameters<typeof fmgCityNetwork>[0] = {
      cells: {
        r: [1],
        area: [1],
        p: [
          [0, 0],
          [-20, -20],
          [20, 20],
        ],
      },
      rivers: [
        {
          i: 1,
          parent: 0,
          cells: [1, 0, 2],
          points: [
            [10, -10],
            [10, 10],
          ],
          width: 0.06,
          name: 'Main',
          discharge: 120,
        },
        {
          i: 2,
          parent: 1,
          cells: [1, 0],
          points: [
            [12, -2],
            [10, 0],
          ],
          width: 0.02,
          name: 'Tributary',
          discharge: 15,
        },
        {
          i: 3,
          parent: 1,
          cells: [1, 2],
          points: [
            [12, 9],
            [10, 8],
          ],
          width: 0.01,
        },
      ],
    };
    const network = fmgCityNetwork(graph, 0, 0, 0, 80, 1.925);
    expect(network.rivers?.map(river => river.id)).toEqual([1, 2]);
    expect(network.rivers![1]).toMatchObject({ joins: 1, points: [] });
    const hints = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 586, population: 3184, river: true, confluence: true, network }))!;
    const river = cityEmbedSettings(hints, false).terrain!.importedRiver!;
    expect(river.branches).toHaveLength(1);
    expect(river.branches![0].host).toBe(0);
    expect(river.points).toContainEqual(river.branches![0].points.at(-1));
    expect(Object.values(cityEmbedSettings(hints, false).naming!.labels!).map(label => label.text)).toEqual(['Main', 'Tributary']);
  });

  it('keeps a local home river outside the measured crop and a rounded tributary mouth', () => {
    const rivers = [
      {
        id: 42,
        town: true,
        discharge: 120,
        widthKm: 2.5,
        points: [],
        local: [
          [-1, 0.1],
          [0, 0.1],
          [1, 0.1],
        ],
      },
      {
        id: 163,
        joins: 42,
        discharge: 12,
        widthKm: 1.05,
        points: [[0.1, 0.1]],
        local: [
          [0.1, -1],
          [0.1, -0.4],
          [0.1, 0.1],
        ],
      },
    ];
    const hints = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 139, population: 2498, river: true, network: { rivers, unitKm: 66.8721 } }))!;
    expect(hints.network?.rivers).toHaveLength(2);
    expect(hints.network?.rivers?.[0].points).toEqual([]);
    expect(hints.network?.rivers?.[1]).toMatchObject({ joins: 42, points: [[0.1, 0.1]], local: rivers[1].local });
    const river = cityEmbedSettings(hints, false).terrain!.importedRiver!;
    expect(river.branches).toHaveLength(1);
    expect(river.branches![0].host).toBe(0);
    expect(river.points).toContainEqual(river.branches![0].points.at(-1));
    expect(river.branches![0].points[0][1]).toBe(0);
    expect(river.width).toBeLessThan(100);
  });

  it('keeps the town river of a coarse FMG map at the town and flowing to its sea (Stanstedley)', () => {
    // An owner's export: one FMG sample unit is 89.7 km, so FMG's drawn river passes 1.75 km from the marker (outside the
    // 2.4 km preview map) although the burg's cell holds it. Its drawn width, 3.76 km, is cartographic.
    const network = {
      unitKm: 89.7218,
      reachKm: 3.3,
      rivers: [
        {
          id: 25,
          name: 'Faford',
          type: 'River',
          widthKm: 3.7571,
          discharge: 235,
          points: [
            [-0.802, -3.3],
            [3.3, 0.829],
          ],
        },
      ],
      river: {
        points: [
          [-0.6696, -0.7409],
          [-0.4354, -0.5037],
          [-0.2011, -0.2665],
          [0.0177, -0.0152],
          [0.2332, 0.2358],
        ],
        widthKm: 0.13,
      },
    };
    const coast = {
      water: 'ocean',
      sea: 1.7478,
      shore: {
        distance: 0.0159,
        points: [
          [0.2732, 0.7211],
          [-0.0102, 0.5565],
          [-0.1168, 0.2827],
          [0, 0],
          [0.254, 0.0303],
          [0.5111, 0.2335],
          [0.8152, 0.1865],
        ],
        km: 1.4287,
        unitKm: 89.7218,
      },
    };
    const hints = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 60, name: 'Stanstedley', population: 11112, port: true, river: true, network, coast, elevation: 16, temperature: 18, precipitation: 1500 }))!;
    expect(hints).toMatchObject({ port: true, river: 'river' });
    const preview = cityEmbedSettings(hints, false, 'compact', { size: 'normal' });
    expect(preview.extent).toBe(2400);
    const river = preview.terrain!.importedRiver!;
    expect(river.branches).toBeUndefined();
    expect(river.width).toBeCloseTo(2.5 * Math.sqrt(235), 6);
    // FMG's south-east course, past the town at its bank, from one map edge to the other.
    const [a, b] = [river.points[0], river.points.at(-1)!];
    expect(b[0] - a[0]).toBeGreaterThan(0);
    expect(b[1] - a[1]).toBeGreaterThan(0);
    const fmg = [3.3 + 0.802, 0.829 + 3.3];
    expect(Math.abs((b[0] - a[0]) * fmg[1] - (b[1] - a[1]) * fmg[0]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(fmg[0], fmg[1]))).toBeLessThan(1e-6);
    const gap = Math.abs((0.5 - a[0]) * (b[1] - a[1]) - (0.5 - a[1]) * (b[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
    expect(gap * 2400).toBeCloseTo(2400 / 64 + river.width / 2, 3);
    for (const p of [a, b]) expect(p.some(v => v === 0 || v === 1)).toBe(true);
    // The port keeps its sea, to the south-east where the river flows.
    expect(preview.terrain?.coastTrace).toBeDefined();
    expect(preview.region?.placement?.list?.[0].siteType).toBe('harbor');
    expect(preview.naming?.labels?.['river:1']).toMatchObject({ text: 'Faford River' });
  });

  it('adds the imported tributaries to the native river network with their confluence', () => {
    const data = { width: 1200, resolution: 4, height: new Float32Array(16), water: { widthScale: 1 } } as unknown as Parameters<typeof withImportedRiver>[0];
    const water = withImportedRiver(data, {
      points: [
        [0, 0.5],
        [1, 0.5],
      ],
      width: 20,
      branches: [
        {
          points: [
            [0.7, 0],
            [0.7, 0.5],
          ],
          width: 8,
          host: 0,
        },
      ],
    }).water!;
    const lines = water.rivers!.rivers;
    expect(lines.map(l => [l.id, l.joins])).toEqual([
      [1, -1],
      [2, 1],
    ]);
    expect(lines[1].kind.at(-1)).toBe(2);
  });

  it('ends an imported river at its first ocean cell when the trace runs to the map edge', () => {
    const sea = new Uint8Array(16);
    for (let i = 2; i < sea.length; i += 4) sea[i] = 1;
    const data = { width: 1200, resolution: 4, height: new Float32Array(16), water: { widthScale: 1, hydro: { n: 4, width: 1200, sea } } } as unknown as Parameters<typeof withImportedRiver>[0];
    const line = withImportedRiver(data, {
      points: [
        [0, 0.5],
        [1, 0.5],
      ],
      width: 38,
    }).water!.rivers!.rivers[0];
    expect(line.outlet).toBe(10);
    expect(line.points.slice(-2)).toEqual([600, 600]);
  });

  it('places a measured FMG shore at its real distance for the map generated', () => {
    // A straight north shore; the burg is `km` south of it. Sample units of 2 km.
    const points = [
      [-1, 0],
      [-0.5, 0],
      [0, 0],
      [0.5, 0],
      [1, 0],
    ];
    const payload = (km: number, port = false, measured = true) => JSON.stringify({ format: 'fmg-burg-v1', i: 9, name: 'Shore', population: 2500, port, coast: { water: 'ocean', sea: 0.5, shore: { distance: km / 2, points, ...(measured ? { km, unitKm: 2 } : {}) } } });
    const sea = (settings: ReturnType<typeof cityEmbedSettings>, row: number) => rasterizeCoastTrace(settings.terrain!.coastTrace!, 40)[row * 40 + 20];

    // 250 m: 1/12 of the 3 km importer map, 5/24 of the 1.2 km iframe map.
    const near = parseAzgaarBurg(payload(0.25))!;
    expect(near).toMatchObject({ coast: 'N', port: false });
    const studio = applyExternalCity(near, defaultSettings()),
      preview = cityEmbedSettings(near, false, 'compact', { size: 'normal' });
    expect(studio.extent).toBe(3000);
    expect(preview.extent).toBe(1200);
    expect([sea(studio, 15), sea(studio, 18), sea(studio, 20)]).toEqual([1, 0, 0]);
    expect([sea(preview, 10), sea(preview, 13), sea(preview, 20)]).toEqual([1, 0, 0]);
    expect(preview.region?.placement?.list?.[0].siteType).toBe('auto');

    // 1 km: on the importer map, beyond the iframe map.
    const mid = parseAzgaarBurg(payload(1))!;
    expect(mid.coast).toBe('N');
    expect(applyExternalCity(mid, defaultSettings()).terrain?.coastTrace).toBeDefined();
    const inlandPreview = cityEmbedSettings(mid, false, 'compact', { size: 'normal' });
    expect(inlandPreview.terrain?.coastTrace).toBeUndefined();
    expect(inlandPreview.options.coast).toBe('none');

    // A coastal FMG cell whose burg lies 4 km from the sea is an inland town.
    const far = parseAzgaarBurg(payload(4))!;
    expect(far).toMatchObject({ coast: 'none' });
    expect(far.shore).toBeUndefined();
    expect(cityEmbedSettings(far, false).terrain?.coastTrace).toBeUndefined();

    // Sea distance from the world map does not separate a port from its shore: it only shows farther along the coast.
    const port = parseAzgaarBurg(payload(4, true))!;
    expect(port).toMatchObject({ coast: 'N', port: true });
    const harbour = cityEmbedSettings(port, false);
    expect(harbour.terrain?.coastTrace).toBeDefined();
    expect(harbour.region?.placement?.list?.[0].siteType).toBe('harbor');
    const nearPort = cityEmbedSettings(parseAzgaarBurg(payload(0.25, true))!, false);
    for (const port of [harbour, nearPort]) expect([sea(port, 18), sea(port, 20)]).toEqual([1, 0]);

    // Older exports give no distance: only a port is coastal.
    expect(parseAzgaarBurg(payload(0.25, false, false))).toMatchObject({ coast: 'none' });
    expect(parseAzgaarBurg(payload(0.25, true, false))).toMatchObject({ coast: 'N', port: true });
  });
  it('starts a cold FMG grassland town in winter with a cold coast and a surface culture draw', () => {
    const hints = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 125, name: 'Zheli', population: 3545, port: true, temperature: 2, precipitation: 100, biome: { id: 4 }, culture: { base: 'Arachnid', type: 'Nomadic' } }))!;
    expect(hints).toMatchObject({ climateZone: 'nordic', biome: 'steppe', season: 0 });
    expect(FMG_BASE_CULTURES.Arachnid).not.toContain('myconid-colony');
    const preview = cityEmbedSettings(hints, false);
    expect(preview.appearance?.composition?.effects.season).toBe(0);
    expect(applyExternalCity(hints, defaultSettings()).appearance?.composition?.effects.season).toBe(0);
  });
  it('reads an FMG Burgs overview CSV row and keeps the watabou link seed', () => {
    const hints = parseAzgaarBurg(`\ufeff${HEADER}\r\n${ROW}\r\n`);
    expect(hints).toMatchObject({
      source: 'azgaar-burg',
      seed: 'mfcg-4815162342',
      name: 'Ulmdorf',
      population: 12345,
      river: 'river',
      coast: 'none',
      capital: true,
      port: false,
      citadel: true,
      walls: true,
      plaza: true,
      temple: true,
      shantytown: false,
      roads: 4,
      farms: true,
      relief: 'hills',
      culture: oneOf(FMG_BASE_CULTURES.German),
      language: 'german',
    });
    expect(hints?.biome).toBeUndefined(); // 70 °F = 21 °C: no clear biome
  });

  it('reads a burg JSON object with FMG population units', () => {
    const json = JSON.stringify({ i: 3, cell: 1200, x: 10, y: 20, name: "Qal'at Sabr", culture: 'Eurabic', population: 2.6, capital: 0, port: 4, citadel: 1, walls: 0, plaza: 1, temple: 1, shanty: 0, type: 'Naval', tags: [] });
    expect(parseAzgaarBurg(json)).toMatchObject({ source: 'azgaar-burg', seed: 'fmg-3-qal-at-sabr', name: "Qal'at Sabr", population: 2600, port: true, coast: 'random', citadel: true, walls: false, culture: oneOf(FMG_BASE_CULTURES.Arabic), language: 'arabic' });
    const numericCulture = parseAzgaarBurg(JSON.stringify({ i: 4, cell: 5, name: 'Nord', culture: 2, population: 1 }));
    expect(numericCulture?.culture).toBe('european-organic');
  });

  it('maps default FMG cultures and base names', () => {
    expect(muCultureForFmg('Angshire')).toEqual({ culture: 'european-organic', language: 'english' });
    expect(muCultureForFmg('Khazadur').culture).toBe('dwarven');
    expect(muCultureForFmg('Hantzu').culture).toBe('chinese');
    expect(muCultureForFmg('Dark Elven').culture).toBe('drow-enclave');
    expect(muCultureForFmg('Nowhereland')).toEqual({});
  });

  it('reads a CSV data row pasted without its header', () => {
    const hints = parseAzgaarBurg(`\r\n${ROW}\r\n\r\n`);
    expect(hints).toMatchObject({ seed: 'mfcg-4815162342', name: 'Ulmdorf', population: 12345, capital: true, culture: oneOf(FMG_BASE_CULTURES.German) });
    // Classic FMG layout (26 columns), as azgaar.github.io writes it.
    const classic = '12,Kaldvik,Nordmark,Nordmark,Norse,Kingdom of Norse,Norse,Old Gods,town,3200,100,200,60.1,5.2,120,-3°C,Norway,,port,,walls,,,,,';
    expect(parseAzgaarBurg(classic)).toMatchObject({ seed: 'fmg-12-kaldvik', name: 'Kaldvik', population: 3200, port: true, walls: true, culture: oneOf(FMG_BASE_CULTURES.Nordic), climateZone: 'arctic', relief: 'flat' });
    // A user's FMG build: the 34 known columns, then appended economy columns.
    const economy =
      '2,Basings,Axbroles,Axbroles Landgrave,Chip,Grand Duchy of Chip,Westen,Westen Beliefs,capital,Naval,14120,Leighton,' +
      '282.61,20.01,85,186.99,,1971.4,473.07,26.97,105.23,4,22°C,Guangzhou (China),capital,port,citadel,walls,,,,' +
      '{t1:gules;charges:[{charge:hook;t:or;p:jeo;size:0.5}];shield:heater},' +
      'https://watabou.github.io/city-generator/?name=Basings&population=14120&size=35&seed=2503689980002&river=1&coast=1&farms=1' +
      '&citadel=1&urban_castle=1&hub=1&plaza=0&greens=0&temple=0&walls=1&shantytown=0&style=natural&sea=1.62,,,100,11.4,11.4,26,100,' +
      '100,100,100,100,285.45,-2.84,-95.33,-0.28,0,0,Incense: 18.18; Coal: 1.16; Perfume: 0.43,Wood: 3.57; Cattle: 2.82';
    expect(parseAzgaarBurg(economy)).toMatchObject({
      seed: 'mfcg-2503689980002',
      name: 'Basings',
      population: 14120,
      capital: true,
      port: true,
      citadel: true,
      walls: true,
      river: 'river',
      coast: 'S',
      // A naval function does not replace the primary culture.
      culture: oneOf(FMG_BASE_CULTURES.English),
      language: 'english',
    });
  });

  it('draws a culture among those fitting the name base and type', () => {
    const known = new Set<string>(cityCodeDefaults.cultures);
    for (const pool of Object.values(FMG_BASE_CULTURES)) for (const culture of pool) expect(known.has(culture), culture).toBe(true);
    // Without geography, conditional rare variants stay disabled.
    expect(pickMuCulture('English', 'Generic', 'mfcg-1')).toBe(pickMuCulture('English', 'Generic', 'mfcg-1'));
    const drawn = new Set(Array.from({ length: 40 }, (_, i) => pickMuCulture('English', 'Generic', `mfcg-${i}`)));
    expect([...drawn]).toEqual(['european-organic']);
    for (const culture of drawn) expect(FMG_BASE_CULTURES.English).toContain(culture);
    // A nomadic way of life wins over the language when the language has no camp.
    expect(['nomad-camp', 'mongol-ordu', 'native-plains', 'siberian-camp', 'oasis-caravan', 'kraal']).toContain(pickMuCulture('English', 'Nomadic', 'x', { population: 200 }));
    for (let i = 0; i < 20; i++) {
      expect(['elven', 'gnomish']).toContain(pickMuCulture('Elven', 'Hunting', `e-${i}`));
      expect(['elven', 'gnomish']).toContain(pickMuCulture('Elven', 'Nomadic', `e-${i}`, { zone: 'steppe' }));
      expect(['elven', 'gnomish', 'wizard-city']).toContain(pickMuCulture('Elven', undefined, `e-${i}`, { capital: true }));
      expect(FMG_BASE_CULTURES.German).toContain(pickMuCulture('German', 'Hunting', `g-${i}`));
      expect(FMG_BASE_CULTURES.Nigerian).toContain(pickMuCulture('Nigerian', 'Hunting', `n-${i}`, { zone: 'savanna' }));
    }
    expect(new Set(Array.from({ length: 400 }, (_, i) => pickMuCulture('Elven', undefined, `c-${i}`, { capital: true })))).toContain('wizard-city');
  });

  it('keeps Venetian rare even when Naval or Lake is the only matching type', () => {
    const count = (type: string, coast: boolean | undefined, relief: string | undefined = 'flat') => {
      const cultures = Array.from({ length: 2000 }, (_, i) => pickMuCulture('Italian', type, `venice-${i}`, { zone: 'mediterranean', relief, coast, population: 5000 }));
      return { main: cultures.filter(c => c === 'italian-comune').length, rare: cultures.filter(c => c === 'venetian-lagoon').length };
    };
    for (const type of ['Generic', 'Naval', 'Lake']) {
      const result = count(type, true);
      expect(result.main).toBeGreaterThan(1720);
      expect(result.rare).toBeGreaterThan(0);
      expect(result.rare).toBeLessThan(160);
    }
    expect(count('Naval', false).rare).toBe(0);
    expect(count('Naval', undefined).rare).toBe(0);
    expect(count('Naval', true, 'mountains').rare).toBe(0);
  });

  it('uses configured primaries, including a limited generic climate list and distinct fantasy profiles', () => {
    for (let i = 0; i < 80; i++) {
      const seed = `families-${i}`;
      expect(['european-organic', 'bastide', 'flemish-cloth-town']).toContain(pickMuCulture('French', 'Naval', seed, { zone: 'temperate', relief: 'flat', coast: true }));
      expect(['medina', 'al-andalus']).toContain(pickMuCulture('Arabic', 'Naval', seed, { zone: 'mediterranean', relief: 'flat', coast: true }));
      expect(pickMuCulture('Human Generic', undefined, seed, { zone: 'arctic', population: 2500 })).toBe('russian-kremlin');
      expect(['maya', 'dravidian-temple']).toContain(pickMuCulture(undefined, undefined, seed, { zone: 'tropical', relief: 'hills' }));
      expect(['dwarven', 'duergar-hold']).toContain(pickMuCulture('Dwarven', 'Nomadic', seed, { zone: 'tropical', population: 100 }));
      expect(pickMuCulture('Dark Elven', undefined, seed)).toBe('drow-enclave');
      expect(pickMuCulture('Draconic', undefined, seed, { zone: 'temperate' })).toBeUndefined();
    }
    expect(pickMuCulture(undefined, undefined, 'unknown')).toBe('european-organic');
  });

  it('gives rare variants a separate total probability instead of making them compete with primary weights', () => {
    const sample = Array.from({ length: 2000 }, (_, i) => pickMuCulture('French', 'Generic', `french-${i}`, { zone: 'temperate', relief: 'flat', coast: false }));
    const rare = sample.filter(c => c !== 'european-organic');
    expect(rare.length).toBeGreaterThan(140);
    expect(rare.length).toBeLessThan(260);
    expect(rare).toContain('bastide');
    expect(rare).toContain('flemish-cloth-town');
    expect(sample).toEqual(Array.from({ length: 2000 }, (_, i) => pickMuCulture('French', 'Generic', `french-${i}`, { zone: 'temperate', relief: 'flat', coast: false })));
  });

  it('references valid cultures and positive primary weights in the editable configuration', () => {
    const known = new Set<string>(cityCodeDefaults.cultures);
    expect(Object.keys(FMG_CULTURE_PROFILES).sort()).toEqual([...FMG_NAME_BASES].sort());
    for (const base of [...Object.values(cultureMapping.cultureNames), ...Object.values(cultureMapping.baseAliases), cultureMapping.selection.unknownProfile]) expect(FMG_CULTURE_PROFILES).toHaveProperty(base);
    expect(cultureMapping.selection.rareChance).toBeGreaterThanOrEqual(0);
    expect(cultureMapping.selection.rareChance).toBeLessThanOrEqual(1);
    for (const culture of [...cultureMapping.disabledCultures, ...cultureMapping.tribalCultures, cultureMapping.nomadic.default, ...Object.values(cultureMapping.nomadic.byClimate)]) expect(known.has(culture), culture).toBe(true);
    for (const [base, profile] of Object.entries(FMG_CULTURE_PROFILES)) {
      for (const culture of FMG_BASE_CULTURES[base as keyof typeof FMG_BASE_CULTURES]) expect(known.has(culture), `${base}: ${culture}`).toBe(true);
      for (const weights of [profile.primary, profile.smallPrimary ?? {}, ...Object.values(profile.primaryByClimate ?? {})]) {
        for (const weight of Object.values(weights)) expect(weight).toBeGreaterThanOrEqual(0);
      }
      for (const variant of Object.values(profile.rare ?? {})) expect(variant.weight).toBeGreaterThanOrEqual(0);
      for (const culture of Object.keys(profile.primary)) expect(TRIBAL_CULTURES.has(culture), `${base}: settled primary ${culture}`).toBe(false);
    }
  });

  it('reads the site of an exported burg for the culture', () => {
    const burg = (culture: object, extra: object) => parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 2, name: 'Wadi', population: 3000, culture, ...extra }))!;
    for (let i = 0; i < 20; i++) {
      const hints = burg({ name: 'Eurabic', base: 18, type: 'Generic' }, { i, elevation: 600, temperature: 27, precipitation: 80, biome: { id: 1, name: 'Hot desert' }, coast: null, river: false });
      expect(['hadhrami-tower', 'medina', 'nubian-fortified', 'oasis-caravan', 'ksar-oasis', 'egyptian-planned']).toContain(hints.culture);
      expect(hints.culture).not.toBe('al-andalus');
      const lake = burg({ name: 'Guantzu', base: 30, type: 'Generic' }, { i, elevation: 50, temperature: 24, biome: { id: 12, name: 'Wetland' }, coast: { water: 'lake' } });
      expect(['chinese', 'stilt-town', 'vietnamese-citadel']).toContain(lake.culture);
    }
  });

  it('camps a nomadic burg whatever its culture type, without stone defences', () => {
    const CAMPS = ['nomad-camp', 'mongol-ordu', 'native-plains', 'siberian-camp', 'kraal'];
    const steppe = { elevation: 300, temperature: 10, precipitation: 300, biome: { id: 4, name: 'Grassland' }, coast: null, river: false };
    for (let i = 0; i < 20; i++) {
      // French people, Nomadic burg: a camp, a palisade at most, no citadel.
      const french = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i, name: 'Camp', population: 250, type: 'Nomadic', walls: true, citadel: true, culture: { name: 'Luari', base: 2, type: 'Generic' }, ...steppe }))!;
      expect(['nomad-camp', 'mongol-ordu', 'native-plains']).toContain(french.culture);
      expect(french).toMatchObject({ walls: true, palisade: true, citadel: false });
      expect(french.culture).not.toBe('bastide');
      // A Generic culture type does not settle a Nomadic burg; the camp follows the climate.
      const arctic = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i, name: 'Tents', population: 200, type: 'Nomadic', culture: { name: 'Anor', base: 32, type: 'Generic' }, temperature: -8, biome: { id: 10, name: 'Tundra' }, coast: null }))!;
      expect(arctic.culture).toBe('siberian-camp');
      const savanna = pickMuCulture('Nigerian', ['Nomadic', 'Generic'], `n-${i}`, { zone: 'savanna', relief: 'flat', population: 200 });
      expect(CAMPS).toContain(savanna);
      expect(pickMuCulture('French', ['Generic', 'Nomadic'], `f-${i}`, { zone: 'desert', relief: 'flat', population: 200 })).toMatch(/^(nomad-camp|oasis-caravan)$/);
      // Fantasy peoples keep their cultures and walls; Hunting never makes elves tribal.
      const elves = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i, name: 'Glade', population: 900, type: 'Nomadic', walls: true, culture: { name: 'Eldar', base: 33, type: 'Hunting' }, ...steppe }))!;
      expect(['elven', 'gnomish']).toContain(elves.culture);
      expect(elves.palisade).toBeUndefined();
      expect(['elven', 'gnomish']).toContain(pickMuCulture('Elven', ['Hunting', 'Hunting'], `h-${i}`, { zone: 'temperate' }));
    }
  });

  it('draws tribal cultures only for burgs under 500 people', () => {
    const savanna = { elevation: 300, temperature: 24, precipitation: 600, biome: { id: 3, name: 'Savanna' }, coast: null, river: false };
    const nigerian = (population: number, type: string, i: number) => parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i, name: 'Kano', population, type, citadel: true, walls: true, culture: { name: 'Yoruba', base: 21, type }, ...savanna }))!;
    for (let i = 0; i < 30; i++) {
      // A 2,389-person Nigerian burg, Nomadic or not, is a town: no kraal, no camp, its citadel kept. 500 is already a town.
      for (const population of [2389, 500]) {
        for (const type of ['Nomadic', 'Generic', 'Hunting']) {
          const town = nigerian(population, type, i);
          expect(TRIBAL_CULTURES.has(town.culture!), town.culture).toBe(false);
          expect(FMG_BASE_CULTURES.Nigerian).toContain(town.culture);
          expect(town).toMatchObject({ citadel: true, walls: true });
          expect(town.palisade).toBeUndefined();
        }
      }
      // A band of 499 nomads camps.
      const band = nigerian(499, 'Nomadic', i);
      expect(TRIBAL_CULTURES.has(band.culture!), band.culture).toBe(true);
      expect(band).toMatchObject({ citadel: false, palisade: true });
      // An Inuit people has only tribal cultures: a larger town takes the closest settled one.
      const inuit = pickMuCulture('Inuit', 'Generic', `i-${i}`, { zone: 'arctic', relief: 'flat', coast: true, population: 2000 })!;
      expect(TRIBAL_CULTURES.has(inuit), inuit).toBe(false);
      expect(['norse-ringfort', 'hanseatic', 'russian-kremlin']).toContain(inuit);
      expect(pickMuCulture('Inuit', 'Generic', `i-${i}`, { zone: 'arctic', population: 200 })).toMatch(/^(inuit-camp|siberian-camp)$/);
      expect(TRIBAL_CULTURES.has(pickMuCulture('Human Generic', 'Nomadic', `h-${i}`, { zone: 'steppe', relief: 'flat', population: 5000 })!)).toBe(false);
    }
  });

  it('reads the export script object: culture base and type, biome and climate', () => {
    expect(() => new Function(FMG_EXPORT_SCRIPT)).not.toThrow();
    const burg = {
      format: 'fmg-burg-v1',
      i: 9,
      name: 'Skarholm',
      population: 4200,
      capital: false,
      port: false,
      citadel: false,
      walls: true,
      plaza: true,
      temple: false,
      shanty: false,
      type: 'Naval',
      elevation: 144,
      temperature: 2,
      precipitation: 800,
      biome: { id: 9, name: 'Taiga' },
      river: true,
      confluence: false,
      coast: { sea: 0.5, water: 'ocean' },
      culture: { name: 'Custom folk', base: 6, type: 'Naval' },
      state: 'Norse',
      mfcg: null,
      mfcgSeed: '1234560009',
    };
    const hints = parseAzgaarBurg(JSON.stringify(burg));
    expect(hints).toMatchObject({
      seed: 'mfcg-1234560009',
      population: 4200,
      river: 'river',
      // An older export gives no shore distance: a town that is not a port stays inland.
      coast: 'none',
      port: false,
      biome: 'forest',
      climateZone: 'nordic',
      temperature: 2.9,
      precipitation: 800,
      relief: 'flat',
      culture: oneOf(['norse-ringfort', 'hanseatic']),
      language: 'norse',
    });
    const { settings } = decodeCityCode(JSON.stringify(burg));
    expect(settings.options.biome).toBe('forest');
    expect(settings.terrain?.climate).toBe('nordic');
    expect(settings.terrain?.climateValues).toMatchObject({ temperature: 2.9, precipitation: 800 });
    expect(() => decodeCityCode('hello world')).toThrow(UNRECOGNISED_INPUT);
  });

  it('sizes the farmland of a cropped preview for the share of the town it shows', () => {
    const hints = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 5, name: 'Acre', population: 2389, culture: { name: 'Luari', base: 2, type: 'Generic' } }))!;
    const sized = (['normal', 'wide', 'large'] as const).map(size => cityEmbedSettings(hints, false, 'compact', { size }));
    const shares = sized.map(s => effectiveRegion(s).farmlandShare);
    expect(shares[0]).toBeCloseTo(((sized[0].extent as number) / (sized[1].extent as number)) ** 2, 2);
    expect(shares[0]).toBeLessThan(shares[1]);
    expect(shares[2]).toBe(1);
    expect(sized[2].region?.farmlandShare).toBeUndefined();
    // The studio's own import of the same burg is not cropped.
    expect(applyExternalCity(hints, defaultSettings()).region?.farmlandShare).toBeUndefined();
    // A share code carries the setting.
    const coded = defaultSettings();
    coded.region = { ...coded.region, farmlandShare: shares[0] };
    expect(decodeCityCode(encodeCityCode(coded)).settings.region?.farmlandShare).toBe(shares[0]);
  });

  it('keeps to the ways that FMG gives, and one lane for a burg without any', () => {
    const exits = (network?: object) => cityEmbedSettings(parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 1, name: 'Lone', population: 2500, network }))!, false).region?.roads;
    const trail = [
      [0, 0],
      [1, 0],
    ];
    expect(exits({ roads: [], trails: [trail] })).toMatchObject({ exits: { highway: 0, main: 0, local: 0, track: 0 }, activityAccess: false });
    expect(exits({ roads: [], trails: [] })).toMatchObject({ exits: { highway: 0, main: 0, local: 0, track: 1 }, activityAccess: false });
    expect(exits()?.activityAccess).not.toBe(false);
  });

  it('lays a finely measured shore as it is, a cape and a lake included', () => {
    // The sea lies to the south; a cape in front of the burg, the shore well behind it on both sides.
    const points = Array.from({ length: 19 }, (_, i) => [i / 9 - 1, -Math.min(0.5, Math.abs(i / 9 - 1) * 2)]);
    const settings = (water: string, port = false) => {
      const hints = parseAzgaarBurg(JSON.stringify({ format: 'fmg-burg-v1', i: 1, name: 'Cape', population: 5500, port, coast: { water, sea: 1.5, shore: { distance: 0.1, points, km: 0.45, unitKm: 4.5 } } }))!;
      return cityEmbedSettings(hints, false);
    };
    for (const [water, port] of [
      ['ocean', false],
      ['ocean', true],
      ['lake', false],
    ] as const) {
      const map = settings(water, port),
        n = 90,
        sea = rasterizeCoastTrace(map.terrain!.coastTrace!, n),
        wet = (east: number, south: number) => !!sea[Math.floor((0.5 + (south * 1000) / (map.extent as number)) * n) * n + Math.floor((0.5 + (east * 1000) / (map.extent as number)) * n)];
      expect([wet(0, 0), wet(0, 0.7), wet(-1.8, 0), wet(1.8, 0), wet(-1.8, -2)]).toEqual([false, true, true, true, false]);
    }
  });

  it('rejects text that is not an Azgaar burg', () => {
    expect(parseAzgaarBurg(LINK)).toBeNull();
    expect(parseAzgaarBurg('name,size\nfoo,3')).toBeNull();
    expect(parseAzgaarBurg('{"hello": 1}')).toBeNull();
  });
});
