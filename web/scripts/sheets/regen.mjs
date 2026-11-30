// Full v7 regeneration (user rules, 2026-11-08): a fresh relief per row (80 % neural, 20 % procedural; 20k and 150k always neural),
// one season per row and a deterministic rotation of V2 composition presets.
//
//   node web/scripts/sheets/regen.mjs [--out web/out/v7regen] [--sections a,b] [--rows key,key]
//        [--plan-only] [--min-free-gb 14] [--affinity 0xFFFE00] [--no-cargo-guard] [--redo] [--gen tag]
// --gen <tag>: generation tag of the decor ids (`city-<tag>-<key>-hr`) and seeds (`<tag>-<key>`); a new tag gives every row a fresh relief.
// --sections mega1m (off by default): three towns of 1,000,000 inhabitants (megapoles.mjs, 16 km map).
// --redo: run the selected rows again even when their state says done (reshoot after a runner fix).
//
// Rows run sequentially (one run.mjs / megapoles.mjs process with one Chrome page); one export_decors.mjs process
// prepares a missing decor before its row (neural relief on the :8793 CUDA service, hydrology on the :8791 engine).
// Resumable: a row is skipped when <out>/state/<key>.done.json exists; a decor is skipped when web/decors/<id>.decor exists.
// Watch: <out>/status.json (rewritten every poll), <out>/regen.log (events), <out>/logs/<key>.log (one per row).
import { spawn, execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, appendFileSync, readdirSync, unlinkSync, openSync } from 'node:fs';
import { freemem, totalmem } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../..'),
  WEB = join(REPO, 'web'),
  SHEET_OUTPUT = join(WEB, 'out/planches-styles-v7'),
  DECORS = join(WEB, 'decors');
const args = process.argv.slice(2);
const captureFlags = args.filter(arg => arg === '--fresh-profile' || arg.startsWith('--angle='));
const flag = name => args.includes(`--${name}`);
const option = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
};
const OUTREL = option('out', 'web/out/v7regen'),
  OUT = resolve(REPO, OUTREL);
const MIN_FREE = Number(option('min-free-gb', 14)) * 2 ** 30;
const GEN = option('gen', 'v10r'); // v8r: the 2026-11-11 pass; a new tag regenerates every decor (the old decors stay on disk)
const AFFINITY = option('affinity', '0xFFFE00'); // cores 9–23 for the runner and its children

// ------------------------------------------------------------------ plan
const CULTURES = JSON.parse(readFileSync(join(HERE, 'cultures.json'), 'utf8'));
const UTIL = JSON.parse(readFileSync(join(HERE, 'utility.json'), 'utf8'));
const FORMS = JSON.parse(readFileSync(join(HERE, 'forms.json'), 'utf8'));
// Same table as run.mjs (it checks the plan's zone against its own).
const ZONES = {
  temperate:
    'european-organic bastide flemish-cloth-town celtic-oppidum barbarian-celtic elven halfling gnomish wizard-city japanese-jokamachi native-iroquoian maori-pa industrial-victorian haussmannian garden-city european-contemporary eco-city japanese-contemporary cyberpunk solarpunk',
  mediterranean: 'roman-core byzantine-greek italian-comune al-andalus levantine-tell ottoman mediterranean-modern american-suburbia latin-american-grid north-african-contemporary middle-eastern-contemporary australian-suburban',
  continental: 'hanseatic rynek-town russian-kremlin chinese korean necropolis american-grid belle-epoque art-deco-metropolis soviet-socialist chinese-megacity korean-high-rise post-socialist-european dieselpunk dystopian-brutalism',
  nordic: 'barbarian barbarian-norse norse-ringfort pnw-plank-village giant-hold slavic-gord',
  alpine: 'dwarven duergar-hold caucasian-highland himalayan-terraces newar inca ethiopian-highland drow-enclave',
  arctic: 'inuit-camp siberian-camp',
  steppe: 'mongol-ordu native-plains nomad-camp orcish goblin-warren persian post-apocalyptic-ruins',
  desert: 'medina egyptian-planned nubian-fortified mesopotamian oasis-caravan ksar-oasis hadhrami-tower native-pueblo indus-planned gulf-contemporary atompunk-retrofuturist corporate-arcology futuristic-space-colony',
  savanna: 'sahel hausa-kano kraal great-zimbabwe yoruba swahili-stone-town rajput-fort indian-temple dravidian-temple bagan modernist-functionalist informal-urban-expansion south-asian-metropolis sub-saharan-african-metropolis',
  tropical: 'maya khmer javanese-courts vietnamese-citadel guarani-village myconid-colony global-high-rise southeast-asian-tropical latin-american-hillside biopunk-organic-city',
  wetland: 'venetian-lagoon stilt-town merfolk-tidal mississippian budj-bim',
  snow: 'tibetan-monastery aztec',
  swamp: 'lizardfolk-swamp',
};
const ZONE = c => {
  const z = Object.keys(ZONES).find(k => ZONES[k].split(' ').includes(c));
  if (!z) throw new Error(`No climate zone for ${c}`);
  return z;
};
// Plan-time consistency: run.mjs holds its own copy of the zone table (it refuses a plan whose zone differs), and every culture of the
// Rust catalogue should be in cultures.json (a new catalogue culture is a new row in village / ville / riviere unless it is a camp).
{
  const norm = table => Object.fromEntries(Object.entries(table).map(([z, l]) => [z, l.split(' ').sort().join(' ')]));
  const mine = norm(ZONES),
    theirs = norm(eval('(' + /const ZONES = (\{[\s\S]*?\n\});/.exec(readFileSync(join(HERE, 'run.mjs'), 'utf8'))[1] + ')'));
  if (JSON.stringify(mine) !== JSON.stringify(theirs)) throw new Error('ZONES differs between regen.mjs and run.mjs: keep the two tables identical');
  const catalogue = Object.keys(JSON.parse(readFileSync(resolve(REPO, 'rust/crates/core/src/urban/catalogue.json'), 'utf8')).cultures);
  const missing = catalogue.filter(c => !CULTURES.includes(c)),
    unknown = CULTURES.filter(c => !catalogue.includes(c));
  if (missing.length) console.log(`WARNING: ${missing.length} catalogue cultures are not in cultures.json: ${missing.join(' ')}`);
  if (unknown.length) throw new Error(`cultures.json lists cultures missing from the catalogue: ${unknown.join(' ')}`);
  CULTURES.forEach(ZONE);
}
const SKIP10K = new Set(['nomad-camp', 'inuit-camp', 'siberian-camp', 'mongol-ordu', 'kraal', 'native-plains', 'pnw-plank-village', 'guarani-village', 'budj-bim', 'maori-pa', 'myconid-colony', 'halfling']);
const CAMP_LIST = ['nomad-camp', 'inuit-camp', 'siberian-camp', 'mongol-ordu', 'native-plains', 'kraal'];
const VILLAGE2K = ['bastide', 'chinese', 'dwarven', 'elven', 'european-organic', 'japanese-jokamachi', 'maya', 'medina', 'roman-core', 'russian-kremlin', 'swahili-stone-town', 'venetian-lagoon'];
const MEGA = [
  ['european-organic', 'temperate'],
  ['chinese', 'continental'],
  ['aztec', 'wetland'],
  ['wizard-city+elven', 'temperate'],
  ['persian+medina', 'desert'],
];
// Towns of 1,000,000 inhabitants (megapoles.mjs, ids `<culture>-1m`, 16 km map: extent radius 4.5 km): off by default, run with --sections mega1m.
const MEGA1M = [
  ['european-organic-1m', 'temperate'],
  ['chinese-1m', 'continental'],
  ['american-grid-1m', 'continental'],
];
const isMega = section => section === 'mega' || section === 'mega1m';
// EXTRA_OPTS (env): extra option keys for every town section, e.g. a new road switch to show in a reshoot.
const ROAD = ['streetFrontage,alignEnclosedGrid,hideUnusedQuarters,naturalCampApproaches', process.env.EXTRA_OPTS].filter(Boolean).join(','),
  CAMP = `roadMouths,roadRemnants,roadEndJoins,smallPlaceCapacity,${ROAD}`;
const P = 'organicBranchVariation=0.5,ribbonWidthVariation=0.5';
// Sections of the previous full v7 (V7FULL-*.DONE): runner scale, view count, options, stage timeout, wall cap, season offset.
// Season offsets differ per section, so one culture gets a different season at each scale (village / 10k / river / 20k).
const SECTIONS = {
  village: { scale: 'village', views: 3, opts: ROAD, params: P, tms: 240000, capMin: 25, season: 0, ids: () => [...CULTURES, 'european-organic@ruined', 'european-organic@abandoned'] },
  utility: { scale: 'utility', views: 3, opts: ROAD, params: P, tms: 300000, capMin: 25, season: 2, ids: () => UTIL.map(u => u.id) },
  camps: { scale: 'camps', views: 3, opts: CAMP, params: P, tms: 300000, capMin: 30, season: 1, ids: () => CAMP_LIST, subdir: 'camps-1500' },
  'camps-concentric': { scale: 'camps', views: 3, opts: CAMP, params: `campGrowth=concentric,${P}`, tms: 300000, capMin: 30, season: 2, ids: () => CAMP_LIST, subdir: 'camps-1500-concentric' },
  'camps-clusters': { scale: 'camps', views: 3, opts: CAMP, params: `campGrowth=clusters,${P}`, tms: 300000, capMin: 30, season: 3, ids: () => CAMP_LIST, subdir: 'camps-1500-clusters' },
  ville: { scale: 'ville', views: 4, opts: ROAD, params: P, tms: 480000, capMin: 35, season: 1, ids: () => CULTURES.filter(c => !SKIP10K.has(c)) },
  riviere: { scale: 'riviere', views: 4, opts: ROAD, params: P, tms: 480000, capMin: 35, season: 2, ids: () => CULTURES.filter(c => !SKIP10K.has(c)) },
  // 20k on the large City Bench map (16 km above 10k inhabitants, as the city set): a 4 km map is narrower than its 2D frame.
  formes: { scale: 'formes', views: 4, opts: ROAD, params: P, tms: 480000, capMin: 45, season: 3, ids: () => FORMS, neural: true, size: 'l', decorSuffix: '-l' },
  mega: { scale: 'mega', views: 5, capMin: 150, season: 3, ids: () => MEGA.map(m => m[0]), neural: true, size: 'l', subdir: 'megapoles-150k' },
  // Villages of 2000 (2026-11-09): appended last so the preset rotation of the sections above is unchanged.
  village2k: { scale: 'village2k', views: 3, opts: ROAD, params: P, tms: 300000, capMin: 30, season: 1, ids: () => VILLAGE2K, subdir: 'village-2k' },
  // 2026-11-14: appended after village2k so the rotation of every section above is unchanged. 1M towns need the generation performance round:
  // 5 h wall cap and a 90 min stage timeout per page (150k: 2.5 h and 40 min; mean 31 min, max 62 min in v8).
  mega1m: { scale: 'mega1m', views: 5, capMin: 300, season: 1, ids: () => MEGA1M.map(m => m[0]), neural: true, size: 'l', subdir: 'megapoles-1m', megaT: 5400000, pop: '1000000' },
};
// Relief pools per zone (v8, 2026-11-11: cover the whole relief spectrum). Index 0 is the zone's former default relief;
// rows rotate through the pool by a key hash, so cultures meet volcanoes, calderas, canyons, plateaus and mountains.
const RELIEF_POOLS = {
  temperate: ['default', 'hills', 'valley', 'mixed', 'volcano'],
  mediterranean: ['default', 'hills', 'caldera', 'canyon', 'mountains'],
  continental: ['default', 'flat', 'hills', 'plateau'],
  nordic: ['default', 'mountains', 'caldera', 'valley'],
  alpine: ['default', 'mountains', 'high-mountains', 'valley'],
  arctic: ['default', 'hills', 'flat'],
  steppe: ['default', 'plateau', 'hills'],
  desert: ['default', 'canyon', 'plateau', 'valley'],
  savanna: ['default', 'hills', 'plateau', 'volcano'],
  tropical: ['default', 'volcano', 'mountains', 'hills'],
  wetland: ['default'],
  snow: ['default', 'mountains'],
  swamp: ['default'],
};
const keyHash = key => [...key].reduce((h, ch) => (h * 33 + ch.charCodeAt(0)) >>> 0, 5381);
const SEASONS = [0, 0.25, 0.5, 0.75],
  SEASON_NAMES = ['winter', 'spring', 'summer', 'autumn'];
// Presets of the V2 `#map-style` select (web/src/ui/compositionControls.ts PRESET_ENTRIES): atlas, cadastre, topographic, satellite, satellite-light,
// satellite-2 (painted satellite), parchment, parchment-light and illustration, which composition.ts HIDDEN_STYLE_IDS removes from the select since
// 2026-11-13 (the runners throw "Composition preset unavailable: illustration"). The `-light` presets are display tiers of the same look and the sheet
// shoots at full quality, so they are not rotated. Put 'illustration' back in OTHERS when it is un-hidden.
const MAIN = ['parchment', 'satellite', 'satellite-2'],
  OTHERS = ['atlas', 'cadastre', 'topographic'];
/** Shot p of the whole sheet: every block of 8 shots holds 3 parchment, 3 of the satellite family (painted satellite 1 or 2 times, alternating
 * by block) and 2 of the other presets (rotating through all of them), in an order shuffled per block by a seeded PRNG, so every preset
 * lands on every view position, 2D and 3D. 75 % parchment or satellite family, 25 % the others. */
const mulberry = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const BLOCKS = new Map();
// v10 (2026-11-24): 19 shots in 22 are satellite, the 3 others rotate through parchment, cadastre and topographic.
const V10_OTHERS = ['parchment', 'topographic', 'topographic']; // cadastre left out: its HD loading never ended in the frozen build
// v11 (2026-11-28): 16 shots in 20 are satellite or painted satellite (8 + 8), the 4 others are parchment, topographic, atlas and cadastre.
const V11_OTHERS = (process.env.V11_OTHERS ?? 'parchment,topographic,atlas,cadastre').split(',');
const styleAt = p => {
  const b = Math.floor(p / 20);
  if (!BLOCKS.has(b)) {
    const r = mulberry(7001 + b),
      block = [...Array(8).fill('satellite'), ...Array(8).fill('satellite-2'), ...Array.from({ length: 4 }, (_, i) => V11_OTHERS[(b + i) % V11_OTHERS.length])];
    for (let i = 19; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [block[i], block[j]] = [block[j], block[i]];
    }
    BLOCKS.set(b, block);
  }
  return BLOCKS.get(b)[p % 20];
};
function buildPlan() {
  const rows = [];
  let shot = 0;
  for (const [section, S] of Object.entries(SECTIONS))
    S.ids().forEach((id, k) => {
      const [family, styled] = section === 'formes' || section === 'utility' ? id.split('--') : [null, id];
      const culture = section === 'mega1m' ? id.replace(/-1m$/, '') : section === 'mega' ? id.split('+')[0] : (section === 'utility' ? id.split('--')[1] : styled).split('@')[0];
      const u = section === 'utility' ? UTIL.find(x => x.id === id) : null;
      const zone = u ? u.zone : section === 'mega1m' ? MEGA1M.find(m => m[0] === id)[1] : section === 'mega' ? MEGA.find(m => m[0] === id)[1] : ZONE(culture);
      // Coast/river strategy of the sheet (run.mjs): villages and camps alternate by culture, 10k on the coast, river and 20k on the river.
      const site = u ? u.site : section === 'ville' ? 'coast' : ['riviere', 'formes', 'mega', 'mega1m'].includes(section) ? 'river' : CULTURES.indexOf(culture) % 2 ? 'coast' : 'river';
      const state = styled?.split('@')[1];
      // Culture-indexed where one culture recurs across scales (village / 10k / river / 20k); row-indexed in the small sections.
      const ord = ['camps', 'camps-concentric', 'camps-clusters', 'utility', 'mega', 'mega1m'].includes(section) ? k : CULTURES.indexOf(culture);
      const season = (ord + S.season + (state === 'ruined' ? 1 : state === 'abandoned' ? 2 : 0)) % 4;
      const source = S.neural || k % 5 !== 3 ? 'neural' : 'procedural';
      const key = `${section}--${id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
      const styles = Array.from({ length: S.views }, () => styleAt(shot++));
      // The plan styles are drawn flat: a 3D position gives them to a 2D one, or turns to parchment.
      if (!isMega(section)) {
        const n2d = S.views === 4 ? 2 : 1;
        for (let j = n2d; j < styles.length; j++)
          if (['cadastre', 'topographic'].includes(styles[j])) {
            const f = styles.findIndex((x, k) => k < n2d && x === 'satellite');
            if (f >= 0) [styles[f], styles[j]] = [styles[j], styles[f]];
            else styles[j] = 'parchment';
          }
      }
      // One row in three gets night in 2D and 3D, on parchment or satellite.
      if (!isMega(section) && [...key].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 3 === 0) {
        const n2d = S.views === 4 ? 2 : 1,
          k2 = [...Array(n2d).keys()].reverse().find(k => MAIN.includes(styles[k]));
        if (k2 !== undefined) styles[k2] = `${styles[k2]}-night`;
        const k3 = [...Array(S.views - n2d).keys()]
          .map(k => k + n2d)
          .reverse()
          .find(k => MAIN.includes(styles[k]));
        if (k3 !== undefined) styles[k3] = `${styles[k3]}-night`;
      }
      const pool = RELIEF_POOLS[zone] ?? ['default'],
        pick = pool[keyHash(key) % pool.length],
        relief = pick === 'default' ? undefined : pick;
      rows.push({ key, section, scale: S.scale, id, culture, zone, site, size: S.size ?? 's', source, season: SEASONS[season], seasonName: SEASON_NAMES[season], styles, relief, decorId: `city-${GEN}-${key}${S.decorSuffix ?? ''}-hr`.toLowerCase(), seed: `${GEN}-${key}` });
    });
  return rows;
}
const PLAN = buildPlan();
// --styles-from <plan.json>: keep the per-view presets of an earlier plan (reshoot of marked views in their original styles).
// --style-override key:viewIndex:preset[,..]: force one view's preset (e.g. a 3D night demo).
{
  const from = option('styles-from', '');
  if (from) {
    const old = new Map(JSON.parse(readFileSync(from, 'utf8')).map(r => [r.key, r.styles]));
    for (const r of PLAN) if (old.has(r.key)) r.styles = [...old.get(r.key)];
  }
  for (const o of (option('style-override', '') ?? '').split(',').filter(Boolean)) {
    const [k, i, s] = o.split(':');
    const r = PLAN.find(x => x.key === k);
    if (r) r.styles[+i] = s;
  }
}
// mega1m (1,000,000 inhabitants) is not in the default list: it needs the generation performance round and hours of wall time (--sections mega1m).
const wanted = option('sections', 'village,village2k,utility,camps,camps-concentric,camps-clusters,ville,riviere,formes,mega').split(',');
for (const w of wanted) if (!(w in SECTIONS)) throw new Error(`Unknown section ${w}; sections: ${Object.keys(SECTIONS).join(', ')}`);
const onlyRows = option('rows', '')?.split(',').filter(Boolean);
const ROWS = PLAN.filter(r => wanted.includes(r.section) && (!onlyRows?.length || onlyRows.includes(r.key)));
mkdirSync(join(OUT, 'state'), { recursive: true });
mkdirSync(join(OUT, 'logs'), { recursive: true });
mkdirSync(join(OUT, 'decor-rows'), { recursive: true });
writeFileSync(join(OUT, 'regen-plan.json'), JSON.stringify(PLAN, null, 1));
{
  const count = (f, v) => PLAN.filter(r => r[f] === v).length,
    shots = PLAN.flatMap(r => r.styles);
  const tally = list => Object.fromEntries([...new Set(list)].sort().map(v => [v, list.filter(x => x === v).length]));
  console.log(`plan: ${PLAN.length} rows, ${shots.length} shots (all sections); selected ${ROWS.length} rows, ${ROWS.flatMap(r => r.styles).length} shots`);
  console.log(`  selected rows per section: ${JSON.stringify(tally(ROWS.map(r => r.section)))}`);
  console.log(`  relief: neural ${count('source', 'neural')}, procedural ${count('source', 'procedural')}; seasons ${JSON.stringify(tally(PLAN.map(r => r.seasonName)))}`);
  console.log(`  styles ${JSON.stringify(tally(shots))}`);
  // Share of the presets, and where they land: 2D positions are the first views of a row, 3D ones the rest ('2d','2d-core','2d-b' | '3d','3d-near' for 5 views; '2d','2d-b' | '3d','3d-b' for 4).
  const pos = which =>
    ROWS.flatMap(r => {
      const n2d = r.styles.length === 3 ? 1 : 2;
      return which === '2d' ? r.styles.slice(0, n2d) : r.styles.slice(n2d);
    }).map(x => x.replace(/-night$/, ''));
  const sel = ROWS.flatMap(r => r.styles).map(x => x.replace(/-night$/, '')),
    main = sel.filter(x => ['parchment', 'satellite', 'satellite-2'].includes(x)).length;
  console.log(`  parchment + satellite family: ${((100 * main) / sel.length).toFixed(1)} % of the selected shots; 2D ${JSON.stringify(tally(pos('2d')))}; 3D ${JSON.stringify(tally(pos('3d')))}; night shots ${ROWS.flatMap(r => r.styles).filter(x => x.endsWith('-night')).length}`);
  // Wall-time estimate from the v8 pass (web/out/v8regen/regen.log, 5 slots): mean seconds per row, decors 18 s each (one export at a time).
  // mega1m has no measurement: 3,600 s a row is a guess (the 150k rows took 31 min on average, 62 min at most).
  const EST = { village: 58, village2k: 68, utility: 58, camps: 97, 'camps-concentric': 79, 'camps-clusters': 187, ville: 91, riviere: 89, formes: 118, mega: 1867, mega1m: 3600 };
  const sec = ROWS.reduce((a, r) => a + EST[r.section], 0),
    megaSec = ROWS.filter(r => isMega(r.section)).reduce((a, r) => a + EST[r.section], 0),
    decorSec = ROWS.length * 18;
  const hours = x => `${(x / 3600).toFixed(1)} h`;
  console.log(`  estimate (one page, no failure, no retry): shots ${hours(sec)}, decors ${hours(decorSec)}, mega rows ${hours(megaSec)}; wall about ${hours(sec + decorSec)}, plus about 25 % for the failed rows retried`);
}
if (flag('plan-only')) process.exit(0);

// ------------------------------------------------------------------ run
mkdirSync(SHEET_OUTPUT, { recursive: true });
const LOCK = join(SHEET_OUTPUT, option('lock', '.regen.lock')); // --lock <name>: a separate output run
if (existsSync(LOCK)) {
  const owner = Number(readFileSync(LOCK, 'utf8'));
  let alive = true;
  try {
    process.kill(owner, 0);
  } catch (e) {
    if (e.code === 'ESRCH') alive = false;
  }
  if (alive) throw new Error(`regen already running: PID ${owner}`);
  unlinkSync(LOCK);
}
const runnerLock = join(SHEET_OUTPUT, '.runner.lock');
if (!option('lock') && existsSync(runnerLock)) {
  const owner = Number(readFileSync(runnerLock, 'utf8'));
  try {
    process.kill(owner, 0);
    throw new Error(`run.mjs runner active: PID ${owner}`);
  } catch (e) {
    if (e.code !== 'ESRCH') throw e;
  }
}
writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
process.on('exit', () => {
  try {
    if (readFileSync(LOCK, 'utf8') === String(process.pid)) unlinkSync(LOCK);
  } catch {}
});
const ps = cmd => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', timeout: 60000 }).trim();
ps(`(Get-Process -Id ${process.pid}).ProcessorAffinity = ${AFFINITY}`);
const log = m => {
  const line = `${new Date().toISOString().slice(11, 19)} ${m}`;
  console.log(line);
  appendFileSync(join(OUT, 'regen.log'), `${line}\n`);
};
const ENV = { ...process.env, V2_BASE: process.env.V2_BASE ?? 'http://127.0.0.1:5191', AFFINITY, CACHE: '0', V7REGEN: '1', ONLY_VIEWS: '2d,2d-core,3d,3d-b,3d-near' };
const done = r => existsSync(join(OUT, 'state', `${r.key}.done.json`));
const decorReady = r => existsSync(join(DECORS, `${r.decorId}.decor`));
const pending = ROWS.filter(r => flag('redo') || !done(r)).sort((a, b) => isMega(b.section) - isMega(a.section)); // the long rows first
log(`start: ${pending.length}/${ROWS.length} rows to do, one page, affinity ${AFFINITY}, min free ${MIN_FREE / 2 ** 30} GB, out ${OUTREL}`);

const decorFailed = new Set(),
  decorTimes = [];
let decorBusy = null;
async function generateDecor(row) {
  if (decorReady(row)) return true;
  await waitBudget(`decor ${row.key}`);
  const file = join(OUT, 'decor-rows', `${row.key}.json`),
    t0 = Date.now();
  writeFileSync(file, JSON.stringify([row]));
  decorBusy = row.key;
  const code = await runChild(process.execPath, ['scripts/export_decors.mjs', '--set', 'biome', '--rows', file, ...captureFlags], { cwd: WEB, env: ENV, log: join(OUT, 'logs', `decor-${row.key}.log`), capMin: row.size === 'l' ? 40 : 15, key: `decor-${row.key}` });
  decorBusy = null;
  if (code !== 0 || !decorReady(row)) {
    decorFailed.add(row.key);
    log(`DECOR FAIL ${row.key} (exit ${code})`);
    return false;
  }
  decorTimes.push((Date.now() - t0) / 1000);
  log(`decor ${row.key} ${row.source} ${Math.round((Date.now() - t0) / 1000)} s`);
  return true;
}

// Children, process-tree memory sampling and kill by PID.
const children = new Map(); // key -> { pid, started, peak, child }
function runChild(cmd, argv, { cwd, env, log: file, capMin, key }) {
  return new Promise(res => {
    const fd = openSync(file, 'a');
    const child = spawn(cmd, argv, { cwd, env, stdio: ['ignore', fd, fd], windowsHide: true });
    const entry = { pid: child.pid, started: Date.now(), peak: 0, child, pids: new Set() };
    children.set(key, entry);
    const cap = setTimeout(() => {
      log(`CAP ${key} after ${capMin} min: killing tree ${child.pid}`);
      try {
        execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
      } catch {}
    }, capMin * 60000);
    child.on('exit', code => {
      clearTimeout(cap);
      // A headless Chrome can outlive its runner (orphaned, so not in the tree any more): kill the descendants seen by the sampler, by PID.
      // PIDs seen in the row's tree may have been reused by unrelated processes (this killed the launcher's supervisor):
      // only stop recorded PIDs that are still headless Chrome processes, never by tree.
      if (entry.pids.size) {
        const list = [...entry.pids].filter(pid => pid !== process.pid).join(',');
        try {
          execFileSync(
            'powershell.exe',
            [
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              `$ids = @(${list}); Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $ids -contains $_.ProcessId -and $_.CommandLine -like '*--headless*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
            ],
            { stdio: 'ignore', timeout: 60000 },
          );
        } catch {}
      }
      entry.code = code;
      children.delete(key);
      entry.ms = Date.now() - entry.started;
      res(code ?? 1);
      lastExit.set(key, entry);
    });
  });
}
const lastExit = new Map();
let lastSample = { freeGb: freemem() / 2 ** 30, engineGb: 0, neuralGb: 0 };
const psAsync = cmd => new Promise((res, rej) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', timeout: 60000, maxBuffer: 64 << 20 }, (e, out) => (e ? rej(e) : res(out.trim()))));
let sampling = false;
async function sample() {
  if (sampling) return;
  sampling = true;
  try {
    const rows = JSON.parse(await psAsync('Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize,Name | ConvertTo-Json -Compress'));
    const kids = new Map();
    for (const p of rows) {
      if (!kids.has(p.ParentProcessId)) kids.set(p.ParentProcessId, []);
      kids.get(p.ParentProcessId).push(p);
    }
    const tree = (pid, pids) => {
      let sum = 0;
      const stack = [pid],
        seen = new Set();
      while (stack.length) {
        const q = stack.pop();
        if (seen.has(q)) continue;
        seen.add(q);
        const me = rows.find(p => p.ProcessId === q);
        if (me) {
          sum += me.WorkingSetSize;
          if (q !== pid) pids.add(q);
        }
        for (const c of kids.get(q) ?? []) stack.push(c.ProcessId);
      }
      return sum;
    };
    for (const [key, e] of children) {
      e.peak = Math.max(e.peak, tree(e.pid, e.pids));
      // Memory cap per row (2026-11-11: a 20k V2 page's GPU process reached 72 GB): kill the live row tree, the row fails.
      const memCapGb = key.startsWith('mega1m--') ? 56 : 40; // a 1M page holds hundreds of thousands of buildings (the machine has 128 GB)
      if (e.peak > memCapGb * 2 ** 30 && !e.memKilled) {
        e.memKilled = true;
        log(`MEMCAP ${key} at ${(e.peak / 2 ** 30).toFixed(1)} GB: killing tree ${e.pid}`);
        try {
          execFileSync('taskkill', ['/PID', String(e.pid), '/T', '/F'], { stdio: 'ignore' });
        } catch {}
      }
    }
    const ws = name => rows.filter(p => p.Name === name).reduce((s, p) => s + p.WorkingSetSize, 0) / 2 ** 30;
    lastSample = { freeGb: freemem() / 2 ** 30, engineGb: ws('magna-urbis-local.exe'), neuralGb: ws('python3.12.exe') + ws('python.exe') };
  } catch {
    lastSample = { ...lastSample, freeGb: freemem() / 2 ** 30 };
  }
  sampling = false;
}
const cargoBusy = () => {
  if (flag('no-cargo-guard')) return false;
  try {
    return /cargo\.exe|rustc\.exe/i.test(execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8' }));
  } catch {
    return false;
  }
};
const later = ms => new Promise(res => setTimeout(res, ms));
let pausedFor = '';
async function waitBudget(what) {
  for (;;) {
    const free = freemem();
    if (free >= MIN_FREE && !cargoBusy()) {
      if (pausedFor) log(`resume (${what})`);
      pausedFor = '';
      return;
    }
    const why = free < MIN_FREE ? `free RAM ${(free / 2 ** 30).toFixed(1)} GB < ${MIN_FREE / 2 ** 30} GB` : 'cargo/rustc running';
    if (pausedFor !== why) log(`pause before ${what}: ${why}`);
    pausedFor = why;
    await later(15000);
  }
}

const results = [];
function rowEnv(r) {
  const S = SECTIONS[r.section];
  return {
    ...ENV,
    V7ROW: JSON.stringify({ key: r.key, id: r.id, decorId: r.decorId, season: r.season, styles: r.styles, zone: r.zone, source: r.source, pop: S.pop }),
    OUTDIR: OUTREL,
    CONC: '1',
    OPTS: S.opts ?? '',
    PARAMS: S.params ?? '',
    T_MS: String(S.tms ?? ''),
    VIEW_MS: '240000',
    SUBDIR: S.subdir ?? '',
    MEGA_T: String(S.megaT ?? 2400000),
    TAG: '',
    MAPOVR: '',
    FLAT3D: '',
    NO_NEAR: (process.env.NO_NEAR_ROWS ?? '').split(',').includes(r.key) ? '1' : '',
    RESUME: '',
    ENGINES: '8791',
    CAPTURE: '',
  };
}
async function shotRow(r) {
  const S = SECTIONS[r.section],
    file = join(OUT, 'logs', `${r.key}.log`),
    t0 = Date.now();
  const argv = isMega(r.section) ? [join(HERE, 'megapoles.mjs'), r.id, ...captureFlags] : [join(HERE, 'run.mjs'), S.scale, r.id, ...captureFlags];
  const code = await runChild(process.execPath, argv, { cwd: WEB, env: rowEnv(r), log: file, capMin: S.capMin, key: r.key });
  const exit = lastExit.get(r.key);
  const dir = S.subdir ?? { village: 'village-500', utility: 'utility', ville: 'ville-10k', riviere: 'ville-10k-riviere', formes: 'formes-20k' }[r.section];
  let rep;
  try {
    rep = JSON.parse(readFileSync(join(OUT, dir, 'rows', `${r.id.replace(/[^A-Za-z0-9_.-]/g, '_')}.json`), 'utf8')).at(-1);
  } catch {}
  const ok = code === 0 && rep?.ok === true;
  const result = { key: r.key, ok, code, ms: Date.now() - t0, peakGb: +((exit?.peak ?? 0) / 2 ** 30).toFixed(2), count: rep?.count, error: rep?.error, stuck: rep?.stuck?.view };
  results.push(result);
  writeFileSync(join(OUT, 'state', `${r.key}.${ok ? 'done' : 'fail'}.json`), JSON.stringify(result));
  if (ok && existsSync(join(OUT, 'state', `${r.key}.fail.json`))) unlinkSync(join(OUT, 'state', `${r.key}.fail.json`));
  mergeReport(dir);
  log(`${ok ? 'OK  ' : 'FAIL'} ${r.key} ${Math.round(result.ms / 1000)} s peak ${result.peakGb} GB${ok ? ` ${result.count} buildings` : ` ${result.error ?? `exit ${code}`}`}`);
}
/** report.json per scale folder, merged from the per-row files (the sheet tools read report.json). */
function mergeReport(dir) {
  const rowsDir = join(OUT, dir, 'rows');
  if (!existsSync(rowsDir)) return;
  const all = readdirSync(rowsDir)
    .filter(f => f.endsWith('.json'))
    .flatMap(f => {
      try {
        return JSON.parse(readFileSync(join(rowsDir, f), 'utf8'));
      } catch {
        return [];
      }
    });
  writeFileSync(join(OUT, dir, 'report.json'), JSON.stringify(all, null, 1));
}
const running = new Set();
function status(final = false) {
  const total = ROWS.length,
    finished = ROWS.filter(done).length,
    ms = results.filter(r => r.ok).map(r => r.ms);
  const avg = ms.length ? ms.reduce((a, b) => a + b, 0) / ms.length : 0,
    left = ROWS.filter(r => !done(r)).length;
  writeFileSync(
    join(OUT, 'status.json'),
    JSON.stringify(
      {
        at: new Date().toISOString(),
        final,
        done: finished,
        total,
        failedThisRun: results.filter(r => !r.ok).map(r => r.key),
        running: [...running].map(k => ({ key: k, s: Math.round((Date.now() - (children.get(k)?.started ?? Date.now())) / 1000), peakGb: +((children.get(k)?.peak ?? 0) / 2 ** 30).toFixed(2) })),
        decor: { busy: decorBusy, ready: ROWS.filter(decorReady).length, failed: [...decorFailed], avgS: decorTimes.length ? Math.round(decorTimes.reduce((a, b) => a + b, 0) / decorTimes.length) : null },
        memory: { freeGb: +lastSample.freeGb.toFixed(1), totalGb: +(totalmem() / 2 ** 30).toFixed(1), engineGb: +lastSample.engineGb.toFixed(1), neuralGb: +lastSample.neuralGb.toFixed(1) },
        paused: pausedFor || null,
        etaMin: avg ? Math.round((left * avg) / 60000) : null,
      },
      null,
      1,
    ),
  );
}
const sampler = setInterval(() => {
  sample().finally(() => status());
}, 10000);
try {
  for (const r of pending) {
    if (!(await generateDecor(r))) continue;
    await waitBudget(r.key);
    running.add(r.key);
    status();
    try {
      await shotRow(r);
    } catch (error) {
      log(`ERROR ${r.key} ${error.message}`);
    } finally {
      running.delete(r.key);
      status();
    }
  }
} finally {
  clearInterval(sampler);
}
await sample();
status(true);
try {
  execFileSync(process.execPath, ['scripts/export_decors.mjs', '--index'], { cwd: WEB, stdio: 'ignore' });
} catch {}
const ok = results.filter(r => r.ok).length;
log(`end: ${ok} ok, ${results.length - ok} failed this run; ${ROWS.filter(done).length}/${ROWS.length} rows done in total`);
if (ROWS.every(done)) writeFileSync(join(OUT, 'V7REGEN.DONE'), new Date().toISOString());
process.exitCode = decorFailed.size || ok !== pending.length ? 1 : 0;
