// Batch export of V2 catalogue decors: neural relief + Rust rivers, settlements and roads.
// covering reliefs, coasts, rivers, road networks and settlement sizes.
//
//   npm run dev:v2                      (in another terminal)
//   npm run neural:serve                     (native neural service, in another terminal)
//   node scripts/export_decors.mjs [--count 100] [--from 0] [--force] [--cpu]
//                                  [--url http://127.0.0.1:5174] [--out decors] [--only d004]
//                                  [--neural http://127.0.0.1:8792] [--neural-source neural-wasm|neural|neural-python]
//   node scripts/export_decors.mjs --index   (rebuild decors/index.json only)
//   node scripts/export_decors.mjs --set city   ( 15 environments × 2 sizes,
//        one city at the map centre, neural relief from the Python/CUDA service on :8793)
//   node scripts/export_decors.mjs --set biome  ( 11 climate zones × coast/river × 2 sizes,
//        ids city-<zone>-<coast|river>-<s|l>; --only takes a comma list of id prefixes)
//   node scripts/export_decors.mjs --set biome --rows rows.json  (debug grid context objects from regen.mjs)
//   MAGNA_DEBUG_GRID_REJECTED_SEEDS may name a JSON file of rejected seeds by grid context.
//
// Decors land in web/decors/ (ignored by git) with a catalogue index.
// The variation list is deterministic: the same --count gives the same decors.
// The debug grid capture imports exportGridDecor to export in its own long-lived browser.
import { launchWebGpuChrome } from './webgpu_headless.mjs';
import { capturePage, launchV2Chrome, openV2, requireCaptureGpu, V2_BASE } from './v2_browser_driver.mjs';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gunzipSync } from 'fflate';

const web = fileURLToPath(new URL('..', import.meta.url));
// The debug grid plans each retained decor on a 1024 cell grid.
const ROW_PLANNING = 1024;
const DEFAULT_NEURAL = { city: 'http://127.0.0.1:8793', urban: 'http://127.0.0.1:8792' };

// ---------------------------------------------------------------- variations
function prng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Neural-supported families only: the bench silently maps the other families to mixed.
const RELIEFS = ['flat', 'hills', 'valley', 'mountains', 'mixed', 'plateau', 'high-mountains'];
const COASTS = [
  { id: 'inland', coasts: [] },
  { id: 'inland', coasts: [] },
  { id: 'inland', coasts: [] },
  { id: 'coast-S', coasts: ['S'] },
  { id: 'coast-E', coasts: ['E'] },
  { id: 'coast-N', coasts: ['N'] },
  { id: 'coast-W', coasts: ['W'] },
  { id: 'bay-NE', coasts: ['N', 'NE', 'E'] },
  { id: 'bay-SW', coasts: ['S', 'SW', 'W'] },
  { id: 'corner-SE', coasts: ['SE'] },
  { id: 'island', coasts: 'all', islands: 'island' },
  { id: 'archipelago', coasts: 'all', islands: 'archipelago' },
];
const RIVERS = ['auto', 'auto', 'river', 'major', 'stream', 'none'];
const MEANDERS = ['natural', 'natural', 'reduced', 'none'];
const LAKES = ['auto', 'auto', 'none', 'some'];
const ROAD_LEVELS = ['primitive', 'rural', 'rural', 'developed', 'imperial'];
const ROAD_CULTURES = ['auto', 'auto', 'auto', 'medieval', 'roman', 'east-asian', 'caravan', 'andean', 'mesoamerican', 'tribal', 'elven', 'dwarven'];
const SIZES = [
  // Explicit neighbours: automatic composition asks for the main place alone on small or steep maps.
  { size: 'hamlet', population: 150, width: 2400, counts: { hamlet: 3, farmstead: 3 } },
  { size: 'village', population: 600, width: 2400, counts: { village: 1, hamlet: 3, farmstead: 2 } },
  { size: 'town', population: 3000, width: 3600, counts: { village: 3, hamlet: 3, farmstead: 2 } },
  { size: 'city', population: 12000, width: 6000, counts: { town: 2, village: 4, hamlet: 3 } },
  { size: 'metropolis', population: 40000, width: 10000, counts: { city: 1, town: 3, village: 6, hamlet: 4 } },
];
const CULTURES = [
  'european-organic',
  'european-organic',
  'european-organic',
  'bastide',
  'hanseatic',
  'roman-core',
  'byzantine-greek',
  'venetian-lagoon',
  'medina',
  'ottoman',
  'persian',
  'chinese',
  'japanese-jokamachi',
  'korean',
  'indian-temple',
  'russian-kremlin',
  'aztec',
  'maya',
  'inca',
  'swahili-stone-town',
  'sahel',
  'khmer',
  'celtic-oppidum',
  'elven',
  'dwarven',
  'halfling',
  'gnomish',
  'stilt-town',
];

function variation(cfg, i, attempt = 0) {
  const r = prng(2026 + i * 7919),
    pick = list => list[Math.floor(r() * list.length)];
  const relief = RELIEFS[i % RELIEFS.length],
    size = SIZES[Math.floor(i / 10) % SIZES.length];
  const coast = pick(COASTS),
    river = pick(RIVERS),
    meanders = pick(MEANDERS),
    lakes = pick(LAKES);
  const level = pick(ROAD_LEVELS),
    roadCulture = pick(ROAD_CULTURES),
    culture = pick(CULTURES);
  const density = Math.round((0.15 + 0.8 * r()) * 20) / 20,
    exitCount = Math.floor(r() * 5);
  // Retries change the neural seed while preserving the catalogue classification.
  const seed = attempt ? `decor-${i}-${attempt}` : `decor-${i}`,
    width = size.width,
    motif = Math.max(1500, Math.min(6000, Math.round((width * (0.6 + 0.6 * r())) / 250) * 250)) * (1 + attempt);
  const params = new URLSearchParams({
    engine: 'rust',
    source: 'neural',
    neural: cfg.neural,
    v: '4',
    seed,
    width: String(width),
    motif: String(motif),
    relief,
    erosion: String(Math.round((0.6 + 0.8 * r()) * 20) / 20),
    auto: '1',
    style: 'atlas',
    hydro_main: river,
    hydro_meanders: meanders,
    hydro_lakes: lakes,
    compute: cfg.cpu ? 'wasm' : 'gpu-f32',
    generation: cfg.cpu ? 'cpu' : 'gpu-erosion',
    hydro_engine: 'rust',
    hydro_enabled: '1',
    hydro_compute: cfg.cpu ? 'cpu' : 'auto',
    fit: 'scale',
    slopes: '1',
  });
  if (relief === 'mixed') params.set('mix', String(Math.round(r() * 100) / 100));
  // On steep neural families, retries also soften local relief through the existing controls.
  if (attempt && !['flat', 'hills', 'plateau'].includes(relief)) {
    params.set('n_reliefMode', 'scale');
    params.set('n_reliefScale', String(0.7 ** attempt));
  }
  if (coast.coasts === 'all') {
    params.set('coasts', 'N,NE,E,SE,S,SW,W,NW');
    params.set('islands', coast.islands);
  } else if (coast.coasts.length) {
    params.set('coasts', coast.coasts.join(','));
    params.set('islands', 'island');
  }
  params.set('settlements', JSON.stringify({ config: { mode: 'counts', counts: size.counts, main: { population: size.population, culture } }, enabled: true, showPoints: true }));
  params.set('roads', JSON.stringify({ config: { level, culture: roadCulture, density, exits: { highway: 0, main: Math.ceil(exitCount / 2), local: Math.floor(exitCount / 2), track: 0 } }, enabled: true, show: true }));
  // The urban stages are what the decor is for: they stay off while exporting.
  params.set('urban', JSON.stringify({ enabled: false, parcelEnabled: false }));
  const id = `d${String(i).padStart(3, '0')}-${relief}-${coast.id}-${size.size}`;
  const label = `${String(i).padStart(3, '0')} · ${relief} · ${coast.id} · ${size.size} · ${culture}`;
  const tags = { source: 'neural', hydrology: 'rust', relief, coast: coast.id, river, meanders, lakes, roads: `${level}/${roadCulture}`, culture, size: size.size, seed };
  return { id, label, tags, query: params.toString() };
}

// City Bench: contrasted climates, reliefs and coasts, each in a small and a large frame.
// Neural families only (see RELIEFS); one listed settlement at the centre of the map.
const ENVIRONMENTS = [
  { id: 'river-plain', label: 'Plaine fluviale tempérée', climate: 'temperate', relief: 'flat', coast: 'inland', river: 'major', lakes: 'auto', culture: 'european-organic', level: 'rural' },
  { id: 'atlantic-coast', label: 'Côte atlantique vallonnée', climate: 'oceanic', relief: 'hills', coast: 'coast-W', river: 'river', lakes: 'auto', culture: 'hanseatic', level: 'developed' },
  { id: 'aegean-hills', label: 'Collines méditerranéennes littorales', climate: 'mediterranean', relief: 'hills', coast: 'coast-S', river: 'stream', lakes: 'none', culture: 'byzantine-greek', level: 'developed' },
  { id: 'mountain-bay', label: 'Baie montagneuse méditerranéenne', climate: 'mediterranean', relief: 'mountains', coast: 'bay-NE', river: 'auto', lakes: 'auto', culture: 'roman-core', level: 'imperial' },
  { id: 'arid-plateau', label: 'Plateau aride', climate: 'arid', relief: 'plateau', coast: 'inland', river: 'none', lakes: 'auto', culture: 'medina', level: 'rural' },
  { id: 'desert-valley', label: 'Vallée fluviale désertique', climate: 'arid', relief: 'valley', coast: 'inland', river: 'major', lakes: 'none', culture: 'egyptian-planned', level: 'developed' },
  { id: 'arid-shore', label: 'Littoral aride', climate: 'arid', relief: 'flat', coast: 'coast-E', river: 'none', lakes: 'none', culture: 'swahili-stone-town', level: 'rural' },
  { id: 'cold-peaks', label: 'Haute montagne froide', climate: 'cold', relief: 'high-mountains', coast: 'inland', river: 'stream', lakes: 'auto', culture: 'himalayan-terraces', level: 'primitive' },
  { id: 'boreal-river', label: 'Collines boréales et rivière', climate: 'cold', relief: 'mixed', coast: 'inland', river: 'river', lakes: 'some', culture: 'russian-kremlin', level: 'rural' },
  { id: 'tropical-island', label: 'Île tropicale', climate: 'tropical', relief: 'hills', coast: 'island', river: 'auto', lakes: 'none', culture: 'javanese-courts', level: 'rural' },
  { id: 'monsoon-plain', label: 'Plaine tropicale humide', climate: 'tropical', relief: 'flat', coast: 'inland', river: 'major', lakes: 'some', culture: 'khmer', level: 'developed' },
  { id: 'rainforest-ridges', label: 'Reliefs tropicaux forestiers', climate: 'tropical', relief: 'mountains', coast: 'inland', river: 'river', lakes: 'auto', culture: 'maya', level: 'primitive' },
  { id: 'temperate-valley', label: 'Vallée tempérée', climate: 'temperate', relief: 'valley', coast: 'inland', river: 'river', lakes: 'auto', culture: 'chinese', level: 'imperial' },
  { id: 'oceanic-archipelago', label: 'Archipel océanique', climate: 'oceanic', relief: 'mixed', coast: 'archipelago', river: 'auto', lakes: 'none', culture: 'japanese-jokamachi', level: 'rural' },
  { id: 'lake-plateau', label: 'Haut plateau lacustre', climate: 'temperate', relief: 'plateau', coast: 'inland', river: 'auto', lakes: 'some', culture: 'aztec', level: 'developed' },
];
// Biome set: every V2 climate zone with a coast and a river site (sent as custom climate values;
// the zone name stays in the tags). Values mirror CLIMATE_ZONE_VALUES in rust/bridge/terrainClimate.ts.
const ZONE_CLIMATE = {
  temperate: [11, 520, 800, 18, 'oceanic'],
  mediterranean: [15.5, 620, 620, 55, 'mediterranean'],
  continental: [8, 850, 620, 32, 'cold'],
  nordic: [4.5, 720, 850, 22, 'cold'],
  alpine: [9, 650, 1500, 20, 'oceanic'],
  arctic: [-2, 850, 550, 25, 'cold'],
  steppe: [9.5, 1050, 380, 42, 'arid'],
  desert: [24, 780, 70, 95, 'arid'],
  savanna: [28, 380, 600, 115, 'arid'],
  tropical: [27, 130, 2500, 55, 'tropical'],
  wetland: [10.5, 560, 750, 16, 'oceanic'],
  snow: [-2, 800, 1300, 22, 'cold'],
  swamp: [24, 150, 2000, 40, 'tropical'], // snow: high mountains with snow (tibetan, aztec tests); swamp: lizardfolk site distinct from stilt-town
};
const BIOMES = [
  ['temperate', 'coast', 'Côte tempérée vallonnée', 'hills', 'coast-W', 'river', 'auto', 'hanseatic', 'developed'],
  ['temperate', 'river', 'Plaine fluviale tempérée', 'flat', 'inland', 'major', 'auto', 'european-organic', 'rural'],
  ['mediterranean', 'coast', 'Collines méditerranéennes littorales', 'hills', 'coast-S', 'stream', 'none', 'byzantine-greek', 'developed'],
  ['mediterranean', 'river', 'Vallée méditerranéenne', 'valley', 'inland', 'river', 'none', 'roman-core', 'imperial'],
  ['continental', 'coast', 'Littoral continental plat', 'flat', 'coast-N', 'river', 'some', 'rynek-town', 'developed'],
  ['continental', 'river', 'Plaine continentale et grand fleuve', 'mixed', 'inland', 'major', 'some', 'russian-kremlin', 'rural'],
  ['nordic', 'coast', 'Fjord nordique', 'mountains', 'coast-W', 'stream', 'auto', 'barbarian-norse', 'primitive'],
  ['nordic', 'river', 'Collines boréales et rivière', 'hills', 'inland', 'river', 'some', 'slavic-gord', 'rural'],
  ['alpine', 'coast', 'Baie montagneuse alpine', 'mixed', 'bay-NE', 'auto', 'auto', 'dwarven', 'rural'],
  ['alpine', 'river', 'Haute vallée alpine', 'valley', 'inland', 'river', 'auto', 'himalayan-terraces', 'primitive'],
  ['arctic', 'coast', 'Côte arctique', 'flat', 'coast-N', 'stream', 'some', 'inuit-camp', 'primitive'],
  ['arctic', 'river', 'Toundra et rivière', 'hills', 'inland', 'river', 'some', 'siberian-camp', 'primitive'],
  ['steppe', 'coast', 'Rivage de steppe', 'flat', 'coast-E', 'stream', 'none', 'nomad-camp', 'rural'],
  ['steppe', 'river', 'Steppe et grand fleuve', 'flat', 'inland', 'major', 'auto', 'mongol-ordu', 'primitive'],
  ['desert', 'coast', 'Littoral désertique', 'flat', 'coast-E', 'none', 'none', 'hadhrami-tower', 'rural'],
  ['desert', 'river', 'Vallée fluviale désertique', 'valley', 'inland', 'major', 'none', 'egyptian-planned', 'developed'],
  ['savanna', 'coast', 'Côte de savane', 'hills', 'coast-S', 'river', 'none', 'swahili-stone-town', 'rural'],
  ['savanna', 'river', 'Savane et fleuve', 'flat', 'inland', 'major', 'auto', 'sahel', 'rural'],
  ['tropical', 'coast', 'Île tropicale', 'hills', 'island', 'auto', 'none', 'javanese-courts', 'rural'],
  ['tropical', 'river', 'Plaine tropicale humide', 'flat', 'inland', 'major', 'some', 'khmer', 'developed'],
  ['wetland', 'coast', 'Lagune et marais littoraux', 'flat', 'corner-SE', 'river', 'some', 'venetian-lagoon', 'rural'],
  ['wetland', 'river', 'Delta et marais', 'flat', 'inland', 'major', 'some', 'mississippian', 'rural'],
  ['snow', 'coast', 'Haute montagne enneigée et lac', 'high-mountains', 'coast-W', 'stream', 'some', 'tibetan-monastery', 'rural'],
  ['snow', 'river', 'Vallée enneigée de haute montagne', 'high-mountains', 'inland', 'river', 'some', 'tibetan-monastery', 'rural'],
  ['swamp', 'coast', 'Marécage côtier', 'flat', 'coast-E', 'river', 'some', 'lizardfolk-swamp', 'primitive'],
  ['swamp', 'river', 'Marais fluvial', 'flat', 'inland', 'major', 'some', 'lizardfolk-swamp', 'primitive'],
].map(([zone, site, label, relief, coast, river, lakes, culture, level]) => ({ id: `${zone}-${site}`, zone, label, climate: zone, relief, coast, river, lakes, culture, level }));
const CITY_SIZES = [
  { id: 's', size: 'small', label: 'petite carte', width: 4000, population: 5000, exits: { highway: 0, main: 2, local: 1, track: 0 } },
  { id: 'l', size: 'large', label: 'grande carte', width: 16000, population: 100000, exits: { highway: 0, main: 2, local: 2, track: 0 } },
];

const DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const STANDARD_CITY_SEEDS = 6;

/** A coast or peninsula with offshore islands, or an archipelago with room for a town on its largest island. */
function tracedGridCoast(forms, draw) {
  const n = 96;
  const mask = Buffer.alloc((n * n) / 8);
  const angle = (Math.floor(draw() * 4) * Math.PI) / 2;
  const phase = draw() * 2 * Math.PI;
  const offshoreOnly = forms.length === 1 && forms[0] === 'archipelago';
  const peninsular = forms.includes('peninsula');
  const peninsula = forms.length === 1 ? { base: 0.19, head: 0.46, neck: 0.12, radius: 0.31 } : { base: 0.08, head: 0.37, neck: 0.075, radius: 0.25 };
  const islandCount = forms.includes('archipelago') ? 3 : Number(forms.includes('island'));
  const islands = (
    offshoreOnly
      ? [
          { x: 0.43, y: 0.5, radius: 0.34 },
          { x: 0.85, y: 0.16, radius: 0.09 },
          { x: 0.85, y: 0.84, radius: 0.08 },
        ]
      : [
          { x: 0.26, y: 0.76, radius: 0.09 },
          { x: 0.55, y: 0.84, radius: 0.055 },
          { x: 0.77, y: 0.72, radius: 0.068 },
        ]
  )
    .slice(0, islandCount)
    .map(island => ({ ...island, x: island.x + (draw() - 0.5) * 0.06, radius: island.radius * (0.85 + draw() * 0.3) }));
  for (let i = 0; i < n * n; i++) {
    const u = ((i % n) + 0.5) / n - 0.5;
    const v = (Math.floor(i / n) + 0.5) / n - 0.5;
    const x = 0.5 + u * Math.cos(angle) - v * Math.sin(angle);
    const y = 0.5 + u * Math.sin(angle) + v * Math.cos(angle);
    const mainland =
      !offshoreOnly && (peninsular ? y < peninsula.base || (y < peninsula.head + 0.02 && Math.abs(x - 0.5) < peninsula.neck) || Math.hypot((x - 0.51) * 0.9, y - peninsula.head) < peninsula.radius + 0.02 * Math.sin(14 * x + phase) : y < 0.47 + 0.07 * Math.sin(8 * x + phase));
    if (!mainland && !islands.some(island => Math.hypot(x - island.x, y - island.y) < island.radius)) mask[i >> 3] |= 1 << (i & 7);
  }
  return `traced:${n}:${mask.toString('hex')}`;
}

function gridCoast(forms, draw, attempt) {
  if (!forms.length) return { id: 'inland', coasts: [] };
  const [form] = forms;
  if (forms.length > 1 || (['archipelago', 'peninsula'].includes(form) && attempt >= STANDARD_CITY_SEEDS)) {
    return { id: forms.join('+'), coasts: 'all', islands: tracedGridCoast(forms, draw) };
  }
  if (form !== 'coast') return { id: form, coasts: 'all', islands: form };
  const direction = Math.floor(draw() * DIRECTIONS.length);
  const span = 1 + Math.floor(draw() * 3);
  return { id: form, coasts: Array.from({ length: span }, (_, i) => DIRECTIONS[(direction + i) % DIRECTIONS.length]) };
}

/** Seeded cross-section conditioning for a winding valley between two ridges. */
function mountainValleySketch(draw) {
  const resolution = 32;
  const angle = draw() * Math.PI * 2;
  const phase = draw() * Math.PI * 2;
  const bend = 0.05 + draw() * 0.1;
  const heights = Array.from({ length: resolution ** 2 }, (_, i) => {
    const x = ((i % resolution) + 0.5) / resolution - 0.5;
    const y = (Math.floor(i / resolution) + 0.5) / resolution - 0.5;
    const along = x * Math.cos(angle) + y * Math.sin(angle);
    const across = y * Math.cos(angle) - x * Math.sin(angle);
    const distance = Math.abs(across - bend * Math.sin(5 * along + phase));
    const sides = 1 - Math.exp(-((distance / 0.2) ** 2));
    return Math.round(120 + 100 * along + sides * (620 + 125 * Math.sin(7 * along + phase)));
  });
  return { version: 1, resolution, heights };
}

/** `central`: the exact centre is too steep or wet; placement picks the best site of the central area instead. */
function cityVariation(cfg, i, attempt = 0, central = false) {
  const { biome } = cfg;
  const ENVS = biome ? BIOMES : ENVIRONMENTS,
    row = cfg.rows?.[i];
  const coastal = Boolean(row?.coastForms.length);
  const env = row ? BIOMES.find(b => b.id === `${row.biome}-${coastal ? 'coast' : 'river'}`) : ENVS[i % ENVS.length];
  const sizes = CITY_SIZES[Math.floor(i / ENVS.length) % CITY_SIZES.length];
  const size = row ? { width: row.mapSizeM, population: row.population, label: `${row.mapSizeM / 1000} km`, size: row.context, exits: sizes.exits } : sizes;
  if (!env) throw new Error(`Unknown biome for ${row?.key}: ${row?.biome}`);
  // Retries change the neural seed; the last one lets placement choose the best site of the central area.
  const seedBase = row ? row.seed : `city-${env.id}-${size.id}`;
  const seed = attempt ? `${seedBase}-${attempt}` : seedBase,
    width = size.width,
    centred = !coastal && attempt < 3 && !central;
  const draw = prng([...seed].reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) | 0, 0));
  const coast = row ? gridCoast(row.coastForms, draw, attempt) : COASTS.find(c => c.id === env.coast);
  const source = row?.source === 'procedural' ? 'procedural' : cfg.neuralSource,
    culture = row?.culture ?? env.culture;
  const relief = row?.relief ?? env.relief;
  const params = new URLSearchParams({
    // Biome set on the fastest engines: neural relief on the CUDA service, hydrology and settlements on the native Rust engine.
    engine: 'rust',
    profile: biome ? 'local' : 'web',
    source,
    neural: cfg.neural,
    v: '4',
    seed,
    width: String(width),
    relief,
    climate: env.zone ? 'custom' : env.climate,
    erosion: '1',
    auto: '1',
    style: 'atlas',
    hydro_main: row?.river ?? env.river,
    hydro_meanders: 'natural',
    hydro_lakes: env.lakes,
    compute: cfg.cpu ? 'wasm' : 'gpu-f32',
    generation: cfg.cpu ? 'cpu' : 'gpu-erosion',
    hydro_engine: 'rust',
    hydro_enabled: '1',
    hydro_compute: cfg.cpu ? 'cpu' : 'auto',
    fit: 'scale',
    slopes: '1',
  });
  if (row?.terrain === 'mountains+valley') params.set('sketch', JSON.stringify(mountainValleySketch(draw)));
  if (relief === 'mixed') params.set('mix', '0.5');
  // Procedural maps sample at the planning spacing. Neural sources retain their native 30 m spacing.
  if (row && source === 'procedural') params.set('sampleSpacing', String(width / ROW_PLANNING));
  if (env.zone) {
    const [temperature, temperatureStd, precipitation, precipitationCv, base] = ZONE_CLIMATE[env.zone];
    if (row) params.set('climateZone', env.zone);
    for (const [k, v] of Object.entries({ temperature, temperatureStd, precipitation, precipitationCv, climateBase: base })) params.set(k, String(v));
  }
  if (coast.coasts === 'all') {
    params.set('coasts', DIRECTIONS.join(','));
    params.set('islands', coast.islands);
  } else if (coast.coasts.length) {
    params.set('coasts', coast.coasts.join(','));
    params.set('islands', 'island');
  }
  const place = { key: 'city', name: row ? '' : env.label, population: size.population, culture, kind: 'settlement', siteType: row?.site ?? 'auto', sitePrefs: {}, ...(centred ? { position: { x: width / 2, y: width / 2 } } : {}) };
  // Without a position the site stays in the central 60 % of the map (edge margin 0.2, plus the city's own extent);
  // Later trials accept sites across the map. A late trial for a 50,000-person grid city keeps room to frame the full site.
  const broadSearch = coastal || centred || (attempt >= 3 && !(row?.population >= 50000 && attempt >= STANDARD_CITY_SEEDS));
  params.set('settlements', JSON.stringify({ config: { mode: 'list', list: [place], edgeMargin: broadSearch ? 0.03 : 0.2, counts: { city: 0, town: 0, village: 0, hamlet: 0, farmstead: 0 }, main: { population: size.population, culture } }, enabled: true, showPoints: true }));
  params.set('roads', JSON.stringify({ config: { level: env.level, culture: 'auto', density: 0.6, exits: size.exits }, enabled: true, show: true }));
  params.set('urban', JSON.stringify({ enabled: false, parcelEnabled: false }));
  const n = String((i % ENVS.length) + 1).padStart(2, '0');
  const id = row ? row.decorId : biome ? `city-${env.id}-${size.id}` : `city-${n}-${env.id}-${size.id}`;
  const label = row ? `${env.zone} · ${env.label} · ${size.label} · ${row.decorId}` : biome ? `${env.zone} · ${env.label} · ${size.label}` : `${n} · ${env.label} · ${size.label}`;
  const tags = {
    kit: 'city',
    environment: env.id,
    size: size.size,
    climate: env.climate,
    relief,
    coast: coast.id,
    river: row?.river ?? env.river,
    lakes: env.lakes,
    culture,
    roads: env.level,
    placement: centred ? 'centre' : 'central-best',
    source,
    hydrology: 'rust',
    seed,
    ...(row ? { debugGrid: row.key, terrain: row.terrain, requestedSeed: seedBase } : {}),
  };
  return { id, label, tags, query: params.toString() };
}

// ---------------------------------------------------------------- index
function readHeader(file) {
  return headerOf(readFileSync(file));
}
function headerOf(bytes) {
  const raw = gunzipSync(bytes),
    view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  if (view.getUint32(0, true) !== 0x4344554d) throw new Error('not a decor');
  return JSON.parse(new TextDecoder().decode(raw.subarray(12, 12 + view.getUint32(8, true)))).meta;
}
function writeIndex(out) {
  const decors = [];
  for (const file of readdirSync(out)
    .filter(f => f.endsWith('.decor'))
    .sort()) {
    try {
      const m = readHeader(join(out, file));
      decors.push({ id: m.id, label: m.label, file, tags: m.tags, width: m.width, settlements: m.settlements.length, roadKm: m.stats.roadKm, riverKm: m.stats.riverKm });
    } catch (error) {
      console.warn(`index: ${file} skipped (${error.message})`);
    }
  }
  writeFileSync(join(out, 'index.json'), JSON.stringify({ version: 1, decors }, null, 1));
  console.log(`index.json: ${decors.length} decors in ${out}`);
}
async function openExportPage(browser, base, cpu) {
  const page = await capturePage(browser);
  try {
    await openV2(page, base);
    if (!cpu) console.log(await requireCaptureGpu(page));
    return page;
  } catch (error) {
    await page.close();
    throw error;
  }
}

async function downloadDecor(job, query, file, variant) {
  const { page } = job;
  const extra = { id: variant.id, label: variant.label, tags: variant.tags, ...(job.cfg.rows ? { planning: ROW_PLANNING } : {}) };
  const [download, entry] = await Promise.all([page.waitForEvent('download', { timeout: 300000 }), page.evaluate(([query, file, extra]) => window.__v2Test.exportDecor(query, file, extra), [query.toString(), file, extra])]);
  const bytes = readFileSync(await download.path());
  await download.delete();
  return { bytes, entry, header: job.cfg.city && headerOf(bytes) };
}

/** Exports decor `i` of the job's list on `job.page`, retrying seeds; a crashed page is replaced through `job.reopen`. */
async function exportOne(job, i) {
  const { cfg, out, stats } = job;
  const ROWS = cfg.rows,
    city = cfg.city;
  const row = ROWS?.[i];
  const make = (...args) => (city ? cityVariation : variation)(cfg, ...args);
  const first = make(i),
    file = `${first.id}.decor`;
  if (job.only && !job.only.split(',').some(o => first.id.startsWith(o))) return;
  if (!job.force && existsSync(join(out, file))) {
    const previous = readHeader(join(out, file));
    if (ROWS && previous.tags?.debugGrid === first.tags.debugGrid && previous.tags?.source === first.tags.source && previous.tags?.hydrology === 'rust' && (previous.tags.requestedSeed ?? previous.seed) === first.tags.requestedSeed) {
      console.log(`${first.id}: exists (${first.tags.source} + Rust)`);
      return;
    }
    if (!ROWS && previous.tags?.source?.startsWith('neural') && previous.tags?.hydrology === 'rust') {
      console.log(`${first.id}: exists (neural + Rust)`);
      return;
    }
    console.log(`${first.id}: replacing old generators`);
  }
  // Another terrain seed when placement fails (steep or drowned maps) or generation stalls.
  // A central-area site must still hold a town: Rust placement falls back to the best-ranked dry land
  // when nothing passes its slope and buildable limits.
  // Such a site moves on to the next seed; after the last one the best site seen is kept.
  const MIN_BUILDABLE = 0.3,
    MAX_SLOPE = 0.3;
  let central = false,
    best;
  const save = bytes => {
    const target = join(out, file);
    const temporary = `${target}.${process.pid}.tmp`;
    writeFileSync(temporary, bytes);
    renameSync(temporary, target);
    stats.done++;
  };
  const keepBest = v => {
    save(best.bytes);
    console.log(`${v.id}: no seed gives a buildable site; keeping the best one (${(best.bf * 100).toFixed(0)} % buildable, slope ${best.slope.toFixed(2)}, seed ${best.seed})`);
  };
  // City maps use the whole map from seed 3 onwards. Grid rows can search
  // further when the terrain hasn't accommodated the requested settlement.
  const excluded = new Set(row ? (job.rejectedSeeds[row.key] ?? []) : []);
  const preferredAttempt = city ? STANDARD_CITY_SEEDS - 1 : 3;
  let lastAttempt = row ? 17 + excluded.size : preferredAttempt;
  while (row && excluded.has(`${row.seed}-${lastAttempt}`)) lastAttempt++;
  // A row whose previous terrain failed to build deserves the full search
  // before accepting another site below the preferred thresholds.
  const allowFallbackAt = excluded.size ? lastAttempt : preferredAttempt;
  for (let attempt = 0; attempt <= lastAttempt; attempt++) {
    job.signal?.throwIfAborted();
    const v = make(i, attempt, central),
      start = Date.now();
    if (excluded.has(v.tags.seed)) continue;
    try {
      const query = new URLSearchParams(v.query);
      query.set('localServer', job.server);
      let { bytes, entry, header } = await downloadDecor(job, query, file, v);
      const autoSite = header && header.settlements[0];
      // Fixed-size coastal towns and metropolises may outgrow the automatic
      // land search. Evaluate the native candidate at the requested radius
      // before keeping it as an explicitly located settlement.
      const fixedFootprint = row && (row.population >= 50000 || row.coastForms.length);
      const explicitSite = fixedFootprint && attempt >= STANDARD_CITY_SEEDS && autoSite?.culture === row.culture && autoSite.population < row.population;
      if (explicitSite) {
        const settlements = JSON.parse(query.get('settlements'));
        settlements.config.list[0].position = { x: autoSite.center.x, y: autoSite.center.y };
        query.set('settlements', JSON.stringify(settlements));
        ({ bytes, entry, header } = await downloadDecor(job, query, file, v));
      }
      if ((ROWS ? entry.tags.source !== v.tags.source : !entry.tags.source?.startsWith('neural')) || entry.tags.hydrology !== 'rust') throw new Error(`Unexpected terrain or hydrology generator: ${entry.tags.source}/${entry.tags.hydrology}`);
      const wanted = row?.settlementCount ?? (city ? 1 : 2);
      if (row && (entry.width !== row.mapSizeM || entry.settlements > wanted)) throw new Error('Decor does not match the planned map size and settlement count');
      if (row?.coastForms.length && (header.stats.minHeight >= 0 || entry.riverKm <= 0)) throw new Error('No sea or river in the generated coastal map');
      if (entry.settlements < wanted && attempt < (best ? allowFallbackAt : lastAttempt)) {
        console.log(`${v.id}: ${entry.settlements} place(s) with seed ${v.tags.seed}, retrying`);
        central = false;
        continue;
      }
      if (entry.settlements < wanted && best) {
        keepBest(v);
        break;
      }
      if (entry.settlements < wanted) throw new Error(`Fewer than ${wanted} settlement(s) after all retries`);
      // A city map must start on buildable land: same terrain, best site of the central area.
      const site = header && header.settlements[0];
      if (row && (site?.population !== row.population || site.culture !== row.culture)) {
        throw new Error(`The terrain placed ${site?.population ?? 0}/${row.population} inhabitants for ${row.culture} (seed ${v.tags.seed})`);
      }
      if (site) {
        const bf = site.scores.buildableFraction,
          slope = site.scores.slope ?? 0;
        // Keep the town's frame inside the map even when Rust relaxes the placement edge margin.
        const c = site.center,
          edge = Math.min(c.x, c.y, header.width - c.x, header.width - c.y),
          inside = !ROWS || edge >= 1.25 * site.radius + 60;
        const good = inside && (row?.coastForms.length || central || attempt >= 3 ? bf >= MIN_BUILDABLE && slope <= MAX_SLOPE : bf >= 0.6);
        if (explicitSite && !good) throw new Error(`The full settlement site is too steep, wet or near the map edge (seed ${v.tags.seed})`);
        if (!good) {
          if (!inside) console.log(`${v.id}: site ${Math.round(edge)} m from the map edge (radius ${Math.round(site.radius)} m)`);
          const usable = !row || (bf >= 0.05 && slope < 1);
          const rank = bf - slope - (inside ? 0 : 1) - (bf < 0.05 ? 20 : 0);
          if (usable && (!best || rank > best.rank)) best = { bytes, bf, slope, rank, seed: v.tags.seed };
          if (!row?.coastForms.length && !central && attempt < 3) {
            console.log(`${v.id}: centre ${(bf * 100).toFixed(0)} % buildable, placing in the central area`);
            central = true;
            attempt--;
            continue;
          }
          if (attempt < (best ? allowFallbackAt : lastAttempt)) {
            console.log(`${v.id}: central site ${(bf * 100).toFixed(0)} % buildable, slope ${slope.toFixed(2)} with seed ${v.tags.seed}, retrying`);
            central = false;
            continue;
          }
          if (!best) throw new Error(`No usable site for ${row.population} inhabitants after ${attempt + 1} seeds`);
          keepBest(v);
          break;
        }
      }
      save(bytes);
      console.log(`${v.id}: ${entry.settlements} places · ${entry.roadKm.toFixed(1)} km roads · ${entry.riverKm.toFixed(1)} km rivers · ${(bytes.length / 1e6).toFixed(2)} MB · ${((Date.now() - start) / 1000).toFixed(0)} s · seed ${v.tags.seed}`);
      break;
    } catch (error) {
      job.signal?.throwIfAborted();
      console.warn(`${v.id}: FAILED ${String(error.message ?? error).split('\n')[0]}`);
      if (/crash|closed|timeout/i.test(String(error.message ?? error))) await job.reopen();
      if (attempt >= allowFallbackAt && best) {
        keepBest(v);
        break;
      }
      if (attempt === lastAttempt) stats.failed++;
    }
  }
}

function exportJob(browser, cfg, { base, out, server, force, only = '', rejectedSeeds = {}, signal }) {
  const job = {
    cfg,
    out,
    server,
    force,
    only,
    rejectedSeeds,
    signal,
    stats: { done: 0, failed: 0 },
    page: undefined,
    async open() {
      job.page = await openExportPage(browser, base, cfg.cpu);
    },
    async reopen() {
      await job.page?.close().catch(() => {});
      job.page = undefined;
      signal?.throwIfAborted();
      await job.open();
    },
  };
  return job;
}

/**
 * Exports one debug grid context (a plan row from regen.mjs) in the caller's browser, which must have been launched
 * with `webgpu: true` for the neural-wasm source. Opens one page and closes it before returning.
 */
export async function exportGridDecor(browser, row, { url = V2_BASE, server, neural = DEFAULT_NEURAL.city, neuralSource, out = join(web, 'decors'), rejectedSeeds = {}, signal }) {
  const cfg = { biome: true, city: true, rows: [row], neural: neural.replace(/\/$/, ''), neuralSource, cpu: false };
  mkdirSync(out, { recursive: true });
  const job = exportJob(browser, cfg, { base: url.replace(/\/$/, ''), out, server, force: true, rejectedSeeds, signal });
  try {
    await job.open();
    await exportOne(job, 0);
  } finally {
    await job.page?.close().catch(() => {});
  }
  return job.stats;
}

async function main() {
  const args = process.argv.slice(2);
  const flag = name => args.includes(`--${name}`);
  const option = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : fallback;
  };
  const out = resolve(web, option('out', 'decors'));
  mkdirSync(out, { recursive: true });
  if (flag('index')) return writeIndex(out);
  const set = option('set', 'urban'),
    biome = set === 'biome',
    city = set === 'city' || biome;
  const rows = option('rows', '') ? JSON.parse(readFileSync(option('rows', ''), 'utf8')) : null;
  if (rows && !biome) throw new Error('--rows needs --set biome');
  const rejectFile = process.env.MAGNA_DEBUG_GRID_REJECTED_SEEDS;
  const rejectedSeeds = rows && rejectFile ? JSON.parse(readFileSync(rejectFile, 'utf8')) : {};
  // AFFINITY (hex mask): pin this process before the browser starts, so Chrome inherits the budget.
  if (process.env.AFFINITY && process.platform === 'win32') (await import('node:child_process')).execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${process.pid}).ProcessorAffinity = ${process.env.AFFINITY}`]);
  const cfg = {
    biome,
    city,
    rows,
    neural: option('neural', city ? DEFAULT_NEURAL.city : DEFAULT_NEURAL.urban).replace(/\/$/, ''),
    // --neural-source neural-wasm generates the neural relief in this browser's WebGPU (models from the V2 server's /neural/).
    neuralSource: option('neural-source', city ? 'neural-python' : 'neural'),
    cpu: flag('cpu'),
  };
  const count = rows ? rows.length : Number(option('count', biome ? 44 : city ? 30 : 100)),
    from = Number(option('from', 0));
  const browser = cfg.cpu ? await launchV2Chrome({ gpu: false, acceptDownloads: true }) : await launchWebGpuChrome({ acceptDownloads: true });
  const job = exportJob(browser, cfg, { base: option('url', V2_BASE).replace(/\/$/, ''), out, server: option('server', 'http://127.0.0.1:8791'), force: flag('force'), only: option('only', ''), rejectedSeeds });
  try {
    await job.open();
    for (let i = from; i < from + count; i++) await exportOne(job, i);
  } finally {
    await browser.close();
  }
  if (!rows || flag('index-after')) writeIndex(out);
  console.log(`${job.stats.done} exported, ${job.stats.failed} failed`);
  if (job.stats.failed) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
