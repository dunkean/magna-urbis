import { fmgBurgSettings } from '../../src/v2/externalCity/fmgBurgSettings';
import { effectiveRegion } from '../../src/v2/regionSettings';
import { parseProject, serializeProject } from '../../src/v2/project';
import { cityEmbedBounds, cityEmbedSettings, compactTownBounds } from '../../src/v2/cityEmbedGeneration';
import { effectiveTerrainSettings } from '../../src/v2/terrainSettings';
import { applyExternalCity } from '../../src/v2/externalCity/apply';
import { defaultSettings } from '../../src/v2/settings';
import { describe, expect, it } from 'vitest';
import { cityEmbedClampCamera, cityEmbedHints, cityEmbedEditorUrl, cityEmbedMinZoom, cityEmbedSource, cityEmbedView, clampCityEmbedView } from '../../src/v2/cityEmbedInput';
import type { World } from '../../src/gen/types';
import { viewRect, worldToScreen } from '../../src/render/view';
import { decodeCityCode } from '../../src/v2/cityCode';
import { cityEmbedPopulationUrl, randomCityEmbedUrl } from '../../src/v2/cityEmbedDemo';
import { cityEmbedSummary, cityEmbedText, cityEmbedProgress, embedLocale, loadEmbedLocale } from '../../src/v2/cityEmbedMessages';
import { cityEmbedShowsStreet } from '../../src/v2/cityEmbedStreets';
import { embedStyle } from '../../src/render/style';
import { minimalFeatures } from '../../src/v2/minimalFeatures';
import { landHeightRange, planRelief } from '../../src/v2/cityEmbedRelief';
import { planInk, planPaper } from '../../src/v2/cityEmbedCompact';
import { embedCultureChoices, embedOptions, payloadBurg, payloadOptions, resolveEmbedOptions, withPayloadOptions } from '../../src/v2/cityEmbedOptions';

const read = (url: URL) => cityEmbedHints(cityEmbedSource(url));

describe('city iframe contract', () => {
  it('keeps the physical recipe and origin across FMG population requests and the studio hand-off', () => {
    const url = new URL('https://mu.test/embed.html?name=Levant&populationFrom=200&population=20000&cultureBase=English');
    const end = read(url);
    const earlier = cityEmbedPopulationUrl(url, 15000);
    const burg = read(earlier);
    expect(burg.seed).toBe(end.seed);
    expect(burg.population).toBe(15000);
    expect(burg.growth).toEqual({ from: 200, at: 15000, target: 20000 });
    expect(read(new URL(earlier.href.replace('15000', '200'))).seed).toBe(end.seed);
    const link = new URL(cityEmbedEditorUrl(earlier));
    expect(cityEmbedHints(new URLSearchParams(link.hash.slice(1)).get('city')!)).toEqual(burg);
    const studio = fmgBurgSettings(burg);
    const frame = cityEmbedSettings(burg, false);
    const target = cityEmbedSettings(end, false);
    for (const settings of [frame, studio, parseProject(serializeProject(studio)).settings]) {
      expect(settings.local.main.population).toBe(15000);
      expect(settings.urban?.local?.main.growth).toEqual(burg.growth);
      expect(settings.options.seed).toBe(target.options.seed);
      expect(settings.extent).toEqual(target.extent);
      expect(effectiveRegion(settings).placement.list).toEqual(effectiveRegion(target).placement.list);
      expect(settings.urban?.layout).toEqual(target.urban?.layout);
    }
    expect(frame.urban?.through).toBe('buildings');
    expect(target.urban?.through).toBe('layout');
  });

  it('keeps FMG history opt-in, uses people in rich payloads and rejects out-of-range dates', () => {
    const source = { format: 'fmg-burg-v1', i: 8, mfcgSeed: 'seed', name: 'Nacre', population: 2500 };
    expect(cityEmbedHints(JSON.stringify(source)).growth).toBeUndefined();
    const growth = { from: 200, target: 2500 };
    expect(cityEmbedHints(JSON.stringify({ ...source, populationFrom: 200 })).growth).toEqual(growth);
    for (const params of ['populationFrom=0', 'populationFrom=two', 'populationFrom=2500', 'populationFrom=100&populationTarget=2000', 'populationTarget=3000', 'populationFrom=1.5', 'populationFrom=100&populationTarget=7000000']) {
      expect(() => read(new URL('https://mu.test/embed.html?seed=foo&population=2500&' + params))).toThrow(/Invalid FMG history/);
    }
  });

  it('provides localized loading and generation messages for every bundled FMG locale', async () => {
    const catalogues = import.meta.glob<Record<string, string>>('../../src/v2/embedLocales/*.json', { eager: true, import: 'default' });
    const stages = ['unknown', 'terrain', 'roads', 'urban-layout', 'urban-parcels', 'urban-buildings', 'complete'];
    for (const [path, catalogue] of Object.entries(catalogues)) {
      const language = path.split('/').pop()!.replace('.json', '');
      expect(embedLocale(language)).toBe(language);
      await loadEmbedLocale(language);
      for (const stage of stages) {
        const key = cityEmbedProgress(stage, 'en');
        expect(catalogue[key], `${language}: ${key}`).toBeTruthy();
        expect(cityEmbedProgress(stage, language)).toBe(catalogue[key]);
        expect(cityEmbedProgress(stage, language)).not.toBe(key);
      }
    }
  });
  it('translates generation stages in the FMG locale rather than showing engine diagnostics', async () => {
    expect(cityEmbedProgress('terrain-projection', 'fr')).toBe('Préparation du terrain…');
    expect(cityEmbedProgress('roads', 'fr')).toBe('Tracé des routes…');
    expect(cityEmbedProgress('urban-layout', 'fr')).toBe('Tracé des îlots…');
    expect(cityEmbedProgress('urban-parcels', 'fr')).toBe('Découpage des parcelles…');
    expect(cityEmbedProgress('urban-buildings', 'fr')).toBe('Placement des bâtiments…');
    expect(cityEmbedProgress('unknown-native-stage', 'fr')).toBe('Génération de la ville…');
    await loadEmbedLocale('de');
    expect(cityEmbedProgress('urban-buildings', 'de')).toBe('Detaillierte Häuser…');
    expect(cityEmbedProgress('terrain', 'en')).toBe('Preparing terrain…');
  });
  it('filters small service ways while keeping public streets and crossings', () => {
    for (const role of ['lane', 'close', 'track', 'wall-lane']) expect(cityEmbedShowsStreet({ role })).toBe(false);
    for (const role of ['street', 'approach', 'gate-street', 'bridge', 'boardwalk', 'quay']) expect(cityEmbedShowsStreet({ role })).toBe(true);
  });
  it('uses the preferred FMG language, including regional variants, independently of the city seed', async () => {
    expect(embedLocale('de-AT', 'fr')).toBe('de');
    expect(embedLocale('zh-Hant-HK')).toBe('zh-TW');
    expect(embedLocale('pt-BR')).toBe('pt-BR');
    expect(embedLocale('xx', 'es-ES')).toBe('es');
    await loadEmbedLocale('de');
    expect(cityEmbedText('Painted map', 'de')).toBe('Gemalte Karte');
    const url = new URL('https://example.org/embed.html?preview=1&name=Harbour');
    const initial = read(url);
    url.searchParams.set('lang', 'de');
    expect(read(url)).toEqual(initial);
  });
  it('registers French UI copy and preserves the requested language in navigation', () => {
    expect(cityEmbedText('City preview', 'fr')).toBe('Aperçu de la ville');
    expect(cityEmbedText('Open in Magna Urbis ↗', 'fr')).toBe('Ouvrir dans Magna Urbis ↗');
    expect(cityEmbedText('🎲 Randomize city', 'fr')).toBe('🎲 Tout changer');
    const url = new URL('https://example.org/sub/embed.html?preview=1&name=Harbour&population=2500&lang=fr');
    expect(new URL(cityEmbedEditorUrl(url)).searchParams.get('lang')).toBe('fr');
    expect(randomCityEmbedUrl(url, () => 0.3).searchParams.get('lang')).toBe('fr');
    expect(cityEmbedSummary(read(url), 'Imported culture')).toContain('Imported culture');
  });

  it('applies a population change to the effective source without changing the burg seed', () => {
    const flat = new URL('https://example.org/sub/embed.html?preview=1&lang=fr&profile=local&name=Harbour&seed=42&coast=1&sea=0&population=2500');
    const flatEdit = cityEmbedPopulationUrl(flat, 6500);
    expect(read(flatEdit)).toMatchObject({ name: 'Harbour', seed: 'mfcg-42', population: 6500, coast: 'E' });
    expect(flat.searchParams.get('population')).toBe('2500');
    expect(flatEdit.searchParams.get('profile')).toBe('local');
    expect(flatEdit.searchParams.get('lang')).toBe('fr');

    const unseeded = new URL('https://example.org/embed.html?preview=1&name=Harbour&size=24');
    const unseededEdit = cityEmbedPopulationUrl(unseeded, 600);
    expect(read(unseededEdit)).toMatchObject({ seed: read(unseeded).seed, population: 600 });

    const rich = new URL(flat.href);
    const burg = { format: 'fmg-burg-v1', i: 42, name: 'Skarholm', mfcgSeed: '12340042', population: 2500, walls: true, port: true, coast: { water: 'ocean', sea: 0.5 } };
    rich.hash = new URLSearchParams({ burg: JSON.stringify(burg), lang: 'fr' }).toString();
    const richEdit = cityEmbedPopulationUrl(rich, 7500);
    expect(read(richEdit)).toMatchObject({ name: 'Skarholm', seed: 'mfcg-12340042', population: 7500, walls: true, coast: 'N' });
    expect(new URLSearchParams(richEdit.hash.slice(1)).get('lang')).toBe('fr');
    expect(JSON.parse(new URLSearchParams(new URL(cityEmbedEditorUrl(richEdit)).hash.slice(1)).get('city')!)).toEqual({ ...burg, population: 7500 });
  });

  it('randomizes the actual city inputs and replaces a rich payload', () => {
    const old = new URL('https://example.org/sub/embed.html?preview=1&cultureBase=English&population=2500&seed=old#burg=old-payload');
    const next = randomCityEmbedUrl(old, () => 0.3);
    expect(next.pathname).toBe('/sub/embed.html');
    expect(next.hash).toBe('');
    expect(next.searchParams.get('cultureBase')).toBe('Chinese');
    expect(next.searchParams.get('seed')).not.toBe('old');
    expect(read(next)).toMatchObject({ river: 'river', language: 'chinese' });
    expect(read(next).population).not.toBe(2500);
    expect(next.searchParams.get('demo')).toBe('1');
  });

  it('imports flat FMG parameters and keeps the original constraints in the studio link', () => {
    const url = new URL('https://example.org/sub/embed.html?preview=1&name=Harbour&population=3200&seed=12340007&coast=1&sea=0.5&river=1&walls=1&port=1&cultureBase=German&temperature=8&precipitation=900');
    expect(read(url)).toMatchObject({ name: 'Harbour', seed: 'mfcg-12340007', population: 3200, coast: 'N', river: 'river', walls: true, port: true, language: 'german' });
    const editor = new URL(cityEmbedEditorUrl(url));
    expect(editor.pathname).toBe('/sub/v2.html');
    expect(editor.searchParams.has('preview')).toBe(false);
    const full = decodeCityCode(editor.href).settings;
    expect(full.options).toMatchObject({ population: 3200, coast: 'N', river: 'river', walls: 'single', port: 'yes', language: 'german' });
    expect(full.region?.placement?.list?.[0].name).toBe('Harbour');
    expect(full.terrain?.climateValues).toMatchObject({ temperature: 8, precipitation: 900 });
  });

  it('preserves the source payload and coast direction, including zero east', () => {
    const data = { format: 'fmg-burg-v1', i: 7, name: 'Skarholm', population: 2500, mfcgSeed: 'map0007', river: false, port: true, coast: { water: 'ocean', sea: 0 }, culture: { base: 'Nordic', type: 'Generic' } };
    const url = new URL('https://example.org/embed.html?preview=1&population=1');
    url.hash = new URLSearchParams({ burg: JSON.stringify(data) }).toString();
    expect(read(url)).toMatchObject({ population: 2500, river: 'none', coast: 'E', language: 'norse' });
    expect(cityEmbedSettings(read(url), false)).toMatchObject({ runtime: { backend: 'rust', compute: 'cpu' }, urban: { backend: 'rust', architecture: 'silhouette', through: 'buildings' } });
    expect(cityEmbedSettings(read(url), true)).toMatchObject({ runtime: { backend: 'native' }, urban: { backend: 'native' } });
    expect(new URLSearchParams(new URL(cityEmbedEditorUrl(url)).hash.slice(1)).get('city')).toBe(JSON.stringify(data));
  });

  it('starts at blocks from 20,000 inhabitants and resumes silhouette buildings for the detail looks', () => {
    const hints = read(new URL('https://example.org/embed.html?preview=1&seed=42'));
    expect(cityEmbedSettings({ ...hints, population: 19_999 }, false).urban?.through).toBe('buildings');
    const city = { ...hints, population: 20_000 };
    expect(cityEmbedSettings(city, false).urban?.through).toBe('layout');
    expect(cityEmbedSettings(city, false, 'detailed').urban).toMatchObject({ through: 'buildings', architecture: 'silhouette' });
    // Physical quality follows the studio import, including resolution, erosion and landform scale.
    for (const relief of ['flat', 'hills', 'mountains', 'valley'] as const) {
      const source = { ...hints, relief },
        preview = cityEmbedSettings(source, false),
        studio = applyExternalCity(source, defaultSettings());
      expect(preview.extent).toBe(studio.extent);
      expect(preview.terrain).toEqual(studio.terrain);
      const physical = effectiveTerrainSettings(preview, preview.extent as number);
      expect(physical).toMatchObject({ resolution: 512, erosion: 1, motifSize: 10000 });
    }
  });

  it('uses the same physical recipe and city plan options for the export script, iframe and Open link', () => {
    const data = {
      format: 'fmg-burg-v1',
      i: 139,
      name: 'Fontejano',
      mfcgSeed: '8478116350139',
      population: 2498,
      river: true,
      port: true,
      walls: true,
      citadel: true,
      culture: { base: 'Italian', type: 'Generic' },
      network: {
        river: {
          points: [
            [-1, 0.1],
            [0, 0.1],
            [1, 0.1],
          ],
          widthKm: 0.06,
        },
        roads: [
          [
            [-1, 0],
            [1, 0],
          ],
        ],
      },
    };
    for (const options of [{}, { size: 'normal', culture: 'hanseatic', form: 'village' }, { size: 'large' }] as const) {
      const source = withPayloadOptions(JSON.stringify(data), options),
        hints = cityEmbedHints(source);
      const studio = decodeCityCode(source).settings,
        preview = cityEmbedSettings(hints, false, 'compact', options),
        detail = cityEmbedSettings(hints, false, 'detailed', options);
      for (const frame of [preview, detail]) {
        expect(frame.options).toEqual(studio.options);
        expect(frame.extent).toBe(studio.extent);
        expect(frame.terrain).toEqual(studio.terrain);
        expect(frame.region).toEqual({ ...studio.region, autoBuildPopulation: 0 });
        expect(frame.urban?.layout).toEqual(studio.urban?.layout);
        expect(frame.roadOverrides).toEqual(studio.roadOverrides);
        expect(frame.runtime?.compute).toBe(studio.runtime?.compute);
      }
      const url = new URL('https://example.org/embed.html');
      url.hash = new URLSearchParams({ burg: source }).toString();
      expect(decodeCityCode(cityEmbedEditorUrl(url)).settings).toEqual(studio);
    }
    expect(decodeCityCode(JSON.stringify(data)).settings.extent).toBe(applyExternalCity(cityEmbedHints(JSON.stringify(data)), defaultSettings()).extent);
  });

  it('shows one detailed view: the Satellite ground at Light under the Painted map town', () => {
    expect(embedStyle('painted-map')).toEqual({ button: 'painted', progress: 'Rendering painted map…', ground: 'satellite', quality: 'light', fullTown: true });
    expect(embedStyle('satellite')).toBeUndefined();
    expect(embedStyle('minimal')).toMatchObject({ button: 'plan' });
  });

  it('tints the plan paper by climate and keeps the town inks apart from it', () => {
    const ground = (zone: string, temperature = 12, precipitation = 800, underdark = false) => ({ zone, temperature, precipitation, underdark });
    const papers = ['temperate', 'desert', 'arctic', 'tropical', 'steppe'].map(zone => planPaper(ground(zone)));
    expect(new Set(papers).size).toBe(papers.length);
    expect(planPaper(ground('temperate', 12, 100))).not.toBe(planPaper(ground('temperate')));
    expect(planPaper(ground('desert', 25, 100, true))).toBe(planPaper(ground('arctic', -20, 100, true)));
    for (const zone of ['arctic', 'desert', 'tropical']) {
      const ink = planInk(ground(zone));
      expect(ink.block).not.toBe(ink.paper);
      expect(ink.roof).not.toBe(ink.paper);
    }
    const summer = planInk(ground('nordic', 2, 100));
    const winter = planInk({ ...ground('nordic', 2, 100), snow: 1, seaIce: 0.75 });
    expect(winter.paper).not.toBe(summer.paper);
    expect(winter.roof).not.toBe(summer.roof);
    expect(winter.sea).not.toBe(summer.sea);
    expect(winter.river).toBe(winter.water);
  });
  it('resolves the burg options from the frame, the payload or the storage, and carries them to the studio link', () => {
    const data = { format: 'fmg-burg-v1', i: 7, name: 'Skarholm', population: 2500, mfcgSeed: 'map0007', culture: { base: 'Nordic', type: 'Generic' } };
    const source = JSON.stringify(data);
    const automatic = cityEmbedHints(source);
    expect(payloadOptions(source)).toBeUndefined();
    const forced = withPayloadOptions(source, { culture: 'hanseatic', size: 'wide' });
    expect(JSON.parse(forced).magnaUrbis).toEqual({ culture: 'hanseatic', size: 'wide' });
    expect(cityEmbedHints(forced)).toEqual({ ...automatic, culture: 'hanseatic' });
    expect(cityEmbedHints(withPayloadOptions(source, { culture: 'not-a-culture' }))).toEqual(automatic);
    expect(JSON.parse(withPayloadOptions(forced, {}))).toEqual(data);
    expect(embedOptions({ culture: 'dwarven', size: 'normal', landuse: false })).toEqual({ culture: 'dwarven', size: 'normal' });
    expect(embedOptions({ size: 'large', landuse: true })).toEqual({ size: 'large' });
    expect(payloadBurg(source)).toBe(7);
    expect(resolveEmbedOptions(forced, automatic.seed, null)).toEqual({ culture: 'hanseatic', size: 'wide' });
    expect(resolveEmbedOptions(forced, automatic.seed, '{"culture":"dwarven","landuse":true}')).toEqual({ culture: 'dwarven' });
    expect(resolveEmbedOptions(forced, automatic.seed, '{}')).toEqual({});
    // The map size widens the generated extent; the shore and network are laid for it.
    const extent = (size?: 'normal' | 'wide' | 'large') => cityEmbedSettings(automatic, false, 'compact', size ? { size } : {}).extent as number;
    expect(extent('normal')).toBeLessThan(extent());
    expect(extent()).toBe(extent('wide'));
    expect(extent('wide')).toBeLessThan(extent('large'));
    const { fantasy, historical, modern } = embedCultureChoices(id => (id === 'american-grid' ? 'modern' : undefined));
    expect(fantasy).toEqual(expect.arrayContaining(['dwarven', 'drow-enclave']));
    expect(fantasy).not.toContain('elven');
    expect(embedOptions({ culture: 'elven' })).toEqual({});
    expect(historical).toContain('hanseatic');
    expect(modern).toEqual(['american-grid']);
  });
  it('puts each plan building in its roof colour layer when a colour is given', () => {
    const building = {
      id: 'b1',
      parcel_id: 'p',
      footprint: [
        {
          outer: [
            { x: 0, y: 0 },
            { x: 1, y: 0 },
            { x: 1, y: 1 },
          ],
          holes: [],
        },
      ],
    };
    const world = { terrain: { coastline: [], lakes: [], rivers: [] }, stats: {} } as unknown as World;
    const cities = [{ layouts: [], scene: { buildings: [building] }, sites: [] }] as never;
    expect([...minimalFeatures(world, { cities, cityByKey: {} }, false, undefined, id => (id === 'b1' ? '#a0522d' : undefined))].map(f => f.layer)).toEqual(['building#a0522d']);
    expect([...minimalFeatures(world, { cities, cityByKey: {} })].map(f => f.layer)).toEqual(['building']);
  });
  it('distinguishes reserves in the lightweight plan without changing its opening bounds', () => {
    const shape = (x: number) => ({
      outer: [
        { x, y: 0 },
        { x: x + 20, y: 0 },
        { x, y: 20 },
      ],
      holes: [],
    });
    const blocks = [
      { kind: 'block', shape: shape(0) },
      { kind: 'reserve', shape: shape(100) },
      { kind: 'reserve:programme', shape: shape(300) },
      { kind: 'deleted', shape: shape(600) },
    ];
    const world = { terrain: { coastline: [], lakes: [], rivers: [] }, stats: {} } as unknown as World;
    const cities = [{ layouts: [{ blocks, quarters: [], streets: [] }] }] as never;
    const scene = { cities, cityByKey: {} };
    const standard = [...minimalFeatures(world, scene)];
    const compact = [...minimalFeatures(world, scene, false, undefined, undefined, true)];
    expect(standard.map(feature => feature.layer)).toEqual(['block', 'block', 'block']);
    expect(compact.map(feature => feature.layer)).toEqual(['block', 'reserve', 'reserve']);
    expect(compactTownBounds(compact)).toEqual(compactTownBounds(standard));
  });
  it('retains sparse elevation contours once and leaves flat ground unmarked', () => {
    const terrain = (height: (x: number, y: number) => number) => ({ mapSize: 1000, terrain: { height: { w: 16, h: 16, data: Float32Array.from({ length: 256 }, (_, i) => height(i % 16, Math.floor(i / 16))) } } }) as unknown as World;
    expect(planRelief(terrain(() => 12))).toBeUndefined();
    expect(landHeightRange(terrain((x, y) => x + y))).toEqual([0, 30]);
    const hill = planRelief(terrain(x => (x < 8 ? x * 8 : (16 - x) * 8)))!;
    expect(hill.interval).toBeGreaterThanOrEqual(2);
    expect(hill.contours.length).toBeGreaterThan(0);
    expect(hill.contours.every(path => path.pts.every(p => p.x >= 0 && p.y >= 0 && p.x <= 1000 && p.y <= 1000))).toBe(true);
    expect(hill.contours.every(path => path.pts.length >= 2)).toBe(true);
    // Light from the west: the rising west slope is lit, the falling east slope is in shadow.
    const { side, data } = hill.shade!;
    expect(data[8 * side + 3]).toBeGreaterThan(128);
    expect(data[8 * side + 12]).toBeLessThan(128);
  });
  it('crops the relief to the town and its fringe, and stops zooming out near the generated map', () => {
    const hints = read(new URL('https://example.org/embed.html?preview=1&seed=42'));
    const extents = [500, 2500, 12_000, 50_000].map(population => cityEmbedSettings({ ...hints, population }, false, 'compact', { size: 'normal' }).extent);
    expect(extents).toEqual([1000, 1200, 2400, 4600]);
    const settings = cityEmbedSettings(
      {
        ...hints,
        population: 2500,
        network: {
          roads: [
            [
              [-1, 0],
              [1, 0],
            ],
          ],
        },
      } as typeof hints,
      false,
      'compact',
      { size: 'normal' },
    );
    // The FMG network is placed again at the cropped extent: the town stays centred and the routes reach its edges.
    expect(settings.region?.placement?.list?.[0].position).toEqual({ x: 600, y: 600 });
    const route = Object.values(settings.roadOverrides?.routes ?? {})[0]?.[0].path ?? [];
    expect(Math.max(...route.map(p => p.x))).toBeCloseTo(1200);
    const bounds = { minX: 300, minY: 300, maxX: 900, maxY: 900 };
    const min = cityEmbedMinZoom(bounds, 400, 300, 1200);
    expect(min).toBeLessThan(1);
    expect(400 / (cityEmbedView(bounds, 400, 300).scale * min)).toBeCloseTo(1200);
    expect(cityEmbedMinZoom({ minX: 100, minY: 100, maxX: 1100, maxY: 1100 }, 400, 300, 1200)).toBe(1);
    // Panning stops at the map edge, at any zoom; the overview itself is never moved.
    const base = cityEmbedView(bounds, 400, 300);
    const far = cityEmbedClampCamera({ cx: 0, cy: -1e6, scale: 2 }, bounds, 400, 300, 1200);
    expect(base.cy + far.cy / base.scale - 300 / (2 * base.scale * 2)).toBeCloseTo(0);
    expect(cityEmbedClampCamera({ cx: 0, cy: 0, scale: 1 }, { minX: -50, minY: 300, maxX: 550, maxY: 900 }, 400, 300, 1200)).toEqual({ cx: 0, cy: 0, scale: 1 });
  });

  it('keeps compact coastal overviews and navigation inside the generated map at every frame aspect', () => {
    const size = 1200;
    for (const [width, height] of [
      [390, 320],
      [1280, 320],
      [320, 1280],
    ]) {
      for (const bounds of [
        { minX: -50, minY: 0, maxX: 550, maxY: 600 },
        { minX: 650, minY: 650, maxX: 1250, maxY: 1250 },
        { minX: 300, minY: 0, maxX: 900, maxY: 1200 },
      ]) {
        const fit = cityEmbedView(bounds, width, height, size);
        for (const view of [fit, clampCityEmbedView({ cx: -1e6, cy: 1e6, scale: fit.scale * 3 }, width, height, size), clampCityEmbedView({ cx: 600, cy: 600, scale: 0.0001 }, width, height, size)]) {
          const visible = viewRect(view, width, height);
          expect(visible.minX).toBeGreaterThanOrEqual(-1e-6);
          expect(visible.minY).toBeGreaterThanOrEqual(-1e-6);
          expect(visible.maxX).toBeLessThanOrEqual(size + 1e-6);
          expect(visible.maxY).toBeLessThanOrEqual(size + 1e-6);
        }
      }
    }
  });

  it('shows invalid payload errors rather than generating an unrelated default city', () => {
    expect(() => read(new URL('https://example.org/embed.html#burg=bad'))).toThrow('Invalid city payload.');
    expect(() => read(new URL('https://example.org/embed.html?preview=1'))).toThrow('No city data');
    expect(() => read(new URL('https://example.org/embed.html#burg=%7B%22format%22:%22unknown%22%7D'))).toThrow('fmg-burg-v1');
    expect(() => read(new URL('https://example.org/embed.html#burg=' + 'x'.repeat(65537)))).toThrow('too large');
  });

  it('frames built geometry without fitting distant blocks or approaches or stretching the map', () => {
    const city = {
      mapSize: 8000,
      urban: {
        buildings: [
          {
            poly: [
              { x: 400, y: 400 },
              { x: 600, y: 500 },
            ],
          },
        ],
        blocks: [[{ x: 7500, y: 7500 }]],
        streets: [{ path: [{ x: 8000, y: 8000 }] }],
      },
    } as unknown as World;
    const bounds = cityEmbedBounds(city);
    expect(bounds.maxX).toBeLessThan(650);
    for (const [width, height] of [
      [620, 320],
      [190, 600],
    ]) {
      const view = cityEmbedView(bounds, width, height);
      expect(view.cx).toBe(500);
      expect(view.cy).toBe(450);
      const [cx, cy] = worldToScreen(view, width, height, 500, 450);
      const [x, y] = worldToScreen(view, width, height, 510, 460);
      expect(x - cx).toBeCloseTo(y - cy);
    }
    expect(cityEmbedView(bounds, 0, 0).scale).toBeGreaterThan(0);
  });

  it('fits the drawn roof pieces and town plots even when their edges outlie the main group', () => {
    const outlyingRoof = { x: 591, y: 610 };
    const outerPlot = { x: 574, y: 559 };
    const otherEdge = { x: 941, y: 952 };
    const bounds = compactTownBounds([
      { layer: 'building#908a78', points: [outlyingRoof] },
      { layer: 'landmark#a8967e', points: [{ x: 750, y: 700 }] },
      { layer: 'parcel', points: [outerPlot] },
      { layer: 'block', points: [otherEdge] },
      {
        layer: 'path',
        points: [
          { x: 0, y: 0 },
          { x: 1500, y: 1500 },
        ],
      },
    ])!;
    const visible = viewRect(cityEmbedView(bounds, 401, 322, 1500), 401, 322);
    for (const { x, y } of [outlyingRoof, outerPlot, otherEdge]) {
      expect(x).toBeGreaterThan(visible.minX);
      expect(x).toBeLessThan(visible.maxX);
      expect(y).toBeGreaterThan(visible.minY);
      expect(y).toBeLessThan(visible.maxY);
    }
    expect(visible.minX).toBeGreaterThan(450);
    expect(visible.maxX).toBeLessThan(1050);
  });

  it('does not frame an unwalled town by its citadel or a fortified quarter', () => {
    const city = {
      mapSize: 5000,
      urban: {
        buildings: [
          {
            poly: [
              { x: 1000, y: 1200 },
              { x: 2400, y: 2600 },
            ],
          },
        ],
        walls: [],
      },
    } as unknown as World;
    const town = cityEmbedBounds(city);
    for (const role of ['castle', 'quarter'] as const) {
      city.urban!.walls = [
        {
          closed: true,
          role,
          path: [
            { x: 1600, y: 1700 },
            { x: 1650, y: 1700 },
            { x: 1650, y: 1750 },
          ],
        },
      ] as NonNullable<World['urban']>['walls'];
      expect(cityEmbedBounds(city)).toEqual(town);
    }
    city.urban!.walls![0].role = 'town';
    expect(cityEmbedBounds(city).maxX).toBeLessThan(1700);
  });

  it('uses the preview height while keeping both groups of a scattered village in view', () => {
    const homes = (count: number, x: number, y: number) =>
      Array.from({ length: count }, (_, i) => {
        const bx = x + (i % 10) * 11;
        const by = y + Math.floor(i / 10) * 12;
        return {
          poly: [
            { x: bx, y: by },
            { x: bx + 8, y: by },
            { x: bx + 8, y: by + 8 },
            { x: bx, y: by + 8 },
          ],
        };
      });
    const town = { mapSize: 2000, urban: { buildings: [...homes(80, 450, 1400), ...homes(20, 870, 180)] } } as unknown as World;
    const view = cityEmbedView(cityEmbedBounds(town), 401, 322, town.mapSize);
    const visible = viewRect(view, 401, 322);
    expect(visible.minY).toBeLessThan(180);
    expect(visible.maxY).toBeGreaterThan(1492);
    expect((1492 - 180) * view.scale).toBeGreaterThan(280);
  });
});
