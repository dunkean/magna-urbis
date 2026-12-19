// The debug grid has one plan for terrain export, V2 capture and the static gallery.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = resolve(HERE, '../../..');
const URBAN = join(REPO, 'rust/crates/core/src/urban');
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));

const RULES = {
  seed: 20261202,
  cultures: 115,
  settlementsPerMap: 1,
  largeTownEras: { modern: 'modern', futuristic: 'futuristic', alien: 'futuristic' },
  contexts: {
    village: { population: 250, mapSizeM: 2400, views: ['village-2d', 'village-3d'] },
    inland: { population: 15000, modernPopulation: 50000, mapSizeM: 6000, views: ['inland-far-2d', 'inland-close-2d', 'inland-close-3d'] },
    coast: { population: 15000, mapSizeM: 6000, views: ['coast-far-2d', 'coast-close-2d', 'coast-far-3d', 'coast-close-3d'], river: 'major', site: 'estuary' },
  },
  views: {
    'village-2d': { label: 'Village or tribe · 2D', camera: '2d' },
    'village-3d': { label: 'Village or tribe · 3D', pairedWith: 'village-2d' },
    'inland-far-2d': { label: 'Inland · 2D far', camera: '2d' },
    'inland-close-2d': { label: 'Inland · 2D close', camera: '2d-core' },
    'inland-close-3d': { label: 'Inland · 3D close', pairedWith: 'inland-close-2d' },
    'coast-far-2d': { label: 'Coast and river · 2D far', camera: '2d' },
    'coast-close-2d': { label: 'Coast and river · 2D close', camera: '2d-core' },
    'coast-far-3d': { label: 'Coast and river · 3D far', pairedWith: 'coast-far-2d' },
    'coast-close-3d': { label: 'Coast and river · 3D close', pairedWith: 'coast-close-2d' },
  },
  // V2 presets (render/style/index.ts) with their English UI labels. The `illustration` preset is hidden in V2 (no
  // selector entry, a saved recipe falls back to Parchment), so Illustration keeps the custom Parchment fantasy recipe.
  styles: {
    satellite: { label: 'Satellite' },
    'satellite-2': { label: 'Painted satellite' },
    'painted-map': { label: 'Painted map' },
    parchment: { label: 'Parchment' },
    illustration: { label: 'Illustration', recipe: { preset: 'custom', ground: { look: 'parchment', variants: ['fantasy-color', 'fantasy-ink'] } } },
    cadastre: { label: 'Cadastre', restricted: true },
    atlas: { label: 'Atlas', restricted: true },
    topographic: { label: 'Topographic', restricted: true },
    minimal: { label: 'Minimal', restricted: true },
  },
  // Every capture: Full quality and the Extra building detail (RoofMode `crafted`), checked on each settled frame.
  display: { quality: 'full', buildingDetail: 'crafted', label: 'Full quality, Extra building detail' },
  restrictedStyles: { share: 0.1, view: 'inland-far-2d' },
  seasons: { winter: { value: 0, share: 0.2 }, spring: { value: 0.25, share: 0.2 }, summer: { value: 0.5, share: 0.3 }, autumn: { value: 0.75, share: 0.3 } },
  // The eleven V2 climate zones and the snowy custom profile already used by the decor exporter.
  biomes: ['temperate', 'mediterranean', 'continental', 'nordic', 'alpine', 'arctic', 'steppe', 'desert', 'savanna', 'tropical', 'wetland', 'snow'],
  terrains: { neural: ['flat', 'hills', 'valley', 'mountains', 'mixed', 'plateau', 'high-mountains'], procedural: ['flat', 'hills', 'valley', 'canyon', 'mountains', 'mixed', 'plateau', 'high-mountains', 'volcano', 'caldera'] },
  // A mountains-and-valley map uses a valley sketch on the neural mountain family.
  coastTerrains: { flat: 'flat', valley: 'valley', mountains: 'mountains', 'mountains+valley': 'mountains' },
  coastForms: [['coast'], ['island'], ['archipelago'], ['peninsula'], ['coast', 'island'], ['coast', 'archipelago'], ['peninsula', 'island'], ['peninsula', 'archipelago']],
};

function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
}

function shuffled(items, draw) {
  const values = [...items];
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(draw() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

function quotaCounts(total, shares) {
  const quotas = Object.entries(shares).map(([id, share]) => {
    const exact = total * share;
    const count = Math.floor(exact);
    return { id, count, remainder: exact - count };
  });
  const unassigned = total - quotas.reduce((sum, quota) => sum + quota.count, 0);
  for (const quota of [...quotas].sort((a, b) => b.remainder - a.remainder).slice(0, unassigned)) quota.count++;
  return Object.fromEntries(quotas.map(({ id, count }) => [id, count]));
}

const rotation = (values, count) => Array.from({ length: count }, (_, i) => values[i % values.length]);
const tally = values => {
  const counts = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return counts;
};
const percentage = (count, total) => Number(((100 * count) / total).toFixed(2));
const title = id => id.replaceAll('-', ' ').replaceAll('+', ' + ');
const terrainName = id => (id === 'flat' ? 'plain' : title(id));

function cultureProfiles() {
  const ids = readJson(join(HERE, 'cultures.json'));
  const { cultures, presets } = readJson(join(URBAN, 'catalogue.json'));
  const eraData = readJson(join(URBAN, 'forms/styles_modern.json')).cultures;
  const { classes } = readJson(join(URBAN, '../settlements/demographic_classes.json'));
  const population = RULES.contexts.village.population;
  if (population < classes.village.minimum || population >= classes.town.minimum) throw new Error('The small context is outside the engine village range');
  if (ids.length !== RULES.cultures || new Set(ids).size !== ids.length || Object.keys(cultures).length !== ids.length || ids.some(id => !cultures[id])) {
    throw new Error('cultures.json must list each of the 115 catalogue cultures once');
  }

  return ids.map(id => {
    const base = cultures[id];
    const grown = base.growth?.minPop <= population;
    const data = grown ? base.growth : base;
    const preset = name =>
      [grown && `grown-${name}`, name]
        .filter(Boolean)
        .map(recipe => `${id}/${recipe}`)
        .find(key => presets[key]);
    const villageRecipe = preset('village');
    const coreRecipe = preset('core');
    const params = presets[coreRecipe]?.params;
    const villageForm = data.village?.form;
    if (!villageForm || !villageRecipe || !params) throw new Error(`Missing small-settlement form or recipe for ${id}`);

    // Match cultural_camp in urban/kinds/camp_profiles.rs at 250 inhabitants.
    const organicCamp = params.parcellation === 'organic' && params.footpathWidth > 0 && villageForm === 'ring';
    const campLayout = organicCamp ? 'organic footpaths' : (params.campLayout ?? (data.camp?.layout === 'ring' ? 'ring' : undefined));
    const villageLayout = villageForm === 'auto' ? (data.village.enclosure?.shape ?? 'site-adapted') : villageForm;
    const era = eraData[id]?.traits?.era ?? null;
    const group = RULES.largeTownEras[era] ?? null;
    if (eraData[id] && !group) throw new Error(`Unknown catalogue era for ${id}: ${era}`);
    return { id, era, modernOrFuturistic: group !== null, group, smallSettlement: campLayout ? { kind: 'tribe', form: campLayout, recipe: coreRecipe } : { kind: 'village', form: villageLayout, recipe: villageRecipe } };
  });
}

function inlandRotation(count, draw) {
  const biomes = shuffled(RULES.biomes, draw);
  const terrains = shuffled(
    Object.entries(RULES.terrains).flatMap(([source, reliefs]) => reliefs.map(relief => ({ source, relief }))),
    draw,
  );
  const combinations = biomes.flatMap(biome => terrains.map(terrain => ({ biome, ...terrain })));
  // A complete pass through the matrix, then an evenly spread repeat. 12 and 17
  // are coprime, so cycling both axes visits distinct pairs throughout the repeat.
  const repeats = Array.from({ length: count - combinations.length }, (_, i) => ({ biome: biomes[i % biomes.length], ...terrains[i % terrains.length] }));
  return shuffled([...combinations, ...repeats], draw);
}

function chooseStyles(shots, draw) {
  const definitions = Object.entries(RULES.styles);
  const main = definitions.filter(([, style]) => !style.restricted).map(([id]) => id);
  const restricted = definitions.filter(([, style]) => style.restricted).map(([id]) => id);
  const count = Math.round(shots.length * RULES.restrictedStyles.share);
  const eligible = shots.filter(shot => shot.view === RULES.restrictedStyles.view);
  if (eligible.length < count) throw new Error('Too few eligible inland far views for the restricted styles');
  const restrictedShots = new Set(shuffled(eligible, draw).slice(0, count));
  const mainStyles = shuffled(rotation(main, shots.length - count), draw);
  const restrictedStyles = shuffled(rotation(restricted, count), draw);
  for (const shot of shots) shot.style = restrictedShots.has(shot) ? restrictedStyles.pop() : mainStyles.pop();

  const { illustration } = RULES.styles;
  const illustratedShots = shots.filter(shot => shot.style === 'illustration');
  const variants = shuffled(rotation(illustration.recipe.ground.variants, illustratedShots.length), draw);
  for (const shot of illustratedShots) {
    shot.composition = { preset: illustration.recipe.preset, ground: { look: illustration.recipe.ground.look, variant: variants.pop() } };
  }
}

function chooseSeasons(shots, draw) {
  const seasons = Object.keys(RULES.seasons);
  const quotas = quotaCounts(shots.length, Object.fromEntries(seasons.map(season => [season, RULES.seasons[season].share])));
  for (const style of Object.keys(RULES.styles)) {
    const matching = shuffled(
      shots.filter(shot => shot.style === style),
      draw,
    );
    if (matching.length < seasons.length) throw new Error(`Too few shots to give ${style} all seasons`);
    for (const [i, season] of seasons.entries()) {
      matching[i].season = season;
      quotas[season]--;
    }
  }
  const remaining = shuffled(
    Object.entries(quotas).flatMap(([season, count]) => Array(count).fill(season)),
    draw,
  );
  for (const shot of shots) {
    shot.season ??= remaining.pop();
    shot.seasonValue = RULES.seasons[shot.season].value;
  }
}

function buildPlan(generation) {
  const profiles = cultureProfiles();
  const draw = random(RULES.seed);
  const inland = inlandRotation(profiles.length * 2, draw);
  const coastBiomes = shuffled(rotation(RULES.biomes, profiles.length), draw);
  const coastTerrains = shuffled(rotation(Object.keys(RULES.coastTerrains), profiles.length), draw);
  const coastForms = shuffled(rotation(RULES.coastForms, profiles.length), draw);
  const contexts = profiles.flatMap((profile, i) =>
    Object.entries(RULES.contexts).map(([context, rule]) => {
      const coastal = context === 'coast';
      const terrain = coastTerrains[i];
      const environment = coastal ? { biome: coastBiomes[i], source: 'neural', relief: RULES.coastTerrains[terrain], terrain, coastForms: coastForms[i] } : { ...inland.pop(), coastForms: [] };
      const population = rule.modernPopulation && profile.modernOrFuturistic ? rule.modernPopulation : rule.population;
      const key = `${profile.id}--${context}`;
      return {
        key,
        context,
        culture: profile.id,
        population,
        form: context === 'village' ? `${profile.smallSettlement.form} ${profile.smallSettlement.kind}` : population >= 50000 ? 'city' : 'town',
        mapSizeM: rule.mapSizeM,
        settlementCount: RULES.settlementsPerMap,
        ...environment,
        terrain: environment.terrain ?? environment.relief,
        site: rule.site ?? 'auto',
        river: rule.river ?? 'auto',
        decorId: `debug-grid-${generation}-${key}`,
        seed: `debug-grid-${generation}-${key}`,
        shots: rule.views.map(view => ({ view, image: `shots/${generation}/${profile.id}/${view}.png` })),
      };
    }),
  );
  const baseShots = contexts.flatMap(row => row.shots.filter(shot => !RULES.views[shot.view].pairedWith));
  chooseStyles(baseShots, draw);
  chooseSeasons(baseShots, draw);
  for (const row of contexts) {
    for (const shot of row.shots) {
      const { pairedWith } = RULES.views[shot.view];
      if (!pairedWith) continue;
      const pair = row.shots.find(candidate => candidate.view === pairedWith);
      if (!pair?.style) throw new Error(`Missing 2D pair for ${row.key}/${shot.view}`);
      const { style, season, seasonValue, composition } = pair;
      Object.assign(shot, { style, season, seasonValue, ...(composition && { composition }) });
    }
  }
  const plan = { name: 'Debug grid', generation, rules: RULES, cultures: profiles, contexts };
  return { ...plan, summary: summarize(plan) };
}

function summarize({ cultures, contexts }) {
  const shots = contexts.flatMap(row => row.shots);
  const baseShots = shots.filter(shot => !RULES.views[shot.view].pairedWith);
  const inland = contexts.filter(row => row.context !== 'coast');
  const coast = contexts.filter(row => row.context === 'coast');
  const byStyle = Object.fromEntries(
    Object.keys(RULES.styles).map(style => {
      const matches = baseShots.filter(shot => shot.style === style);
      const seasons = tally(matches.map(shot => shot.season));
      if (Object.keys(seasons).length !== Object.keys(RULES.seasons).length) throw new Error(`Missing season for ${style}`);
      return [style, { count: matches.length, percent: percentage(matches.length, baseShots.length), seasons }];
    }),
  );
  const restricted = Object.entries(byStyle)
    .filter(([id]) => RULES.styles[id].restricted)
    .reduce((sum, [, style]) => sum + style.count, 0);
  for (const shot of shots) {
    if (RULES.styles[shot.style].restricted && shot.view !== RULES.restrictedStyles.view) throw new Error(`Restricted style on ${shot.view}`);
  }
  const biomeTerrain = tally(inland.map(row => `${row.biome}/${row.source}/${row.terrain}`));
  const expectedPairs = RULES.biomes.length * Object.values(RULES.terrains).flat().length;
  if (Object.keys(biomeTerrain).length !== expectedPairs) throw new Error('The inland biome × terrain matrix is incomplete');
  if (new Set(contexts.map(row => row.seed)).size !== contexts.length || new Set(shots.map(shot => shot.image)).size !== shots.length) {
    throw new Error('Context seeds and shot paths must be unique');
  }
  return {
    cultureCount: cultures.length,
    contextCount: contexts.length,
    shotCount: shots.length,
    baseShotCount: baseShots.length,
    extraShotCount: shots.length - baseShots.length,
    styles: { main: baseShots.length - restricted, restricted, mainPercent: percentage(baseShots.length - restricted, baseShots.length), restrictedPercent: percentage(restricted, baseShots.length), byStyle },
    seasons: tally(baseShots.map(shot => shot.season)),
    illustrationVariants: tally(baseShots.filter(shot => shot.composition).map(shot => shot.composition.ground.variant)),
    inland: { contexts: inland.length, uniquePairs: Object.keys(biomeTerrain).length, expectedPairs, biomeTerrain },
    coast: { contexts: coast.length, terrains: tally(coast.map(row => row.terrain)), forms: tally(coast.map(row => row.coastForms.join('+'))) },
    mapSizesM: tally(contexts.map(row => row.mapSizeM)),
    populations: tally(contexts.map(row => row.population)),
    smallSettlementKinds: tally(cultures.map(profile => profile.smallSettlement.kind)),
  };
}

function formatSummary(plan) {
  const s = plan.summary;
  const styles = Object.entries(s.styles.byStyle).map(
    ([id, style]) =>
      `| ${RULES.styles[id].label} | ${style.count} | ${style.percent.toFixed(2)}% | ${Object.keys(RULES.seasons)
        .map(season => style.seasons[season])
        .join(' | ')} |`,
  );
  const coasts = Object.entries(s.coast.forms)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([form, count]) => `| ${title(form)} | ${count} |`);
  const coastTerrains = Object.entries(s.coast.terrains).map(([terrain, count]) => `| ${terrainName(terrain)} | ${count} |`);
  const matrix = Object.entries(RULES.terrains).flatMap(([source, terrains]) => terrains.map(terrain => ({ source, terrain })));
  const coverage = RULES.biomes.map(biome => `| ${biome} | ${matrix.map(({ source, terrain }) => s.inland.biomeTerrain[`${biome}/${source}/${terrain}`]).join(' | ')} |`);
  const mapping = plan.cultures.map(({ id, era, smallSettlement: small, modernOrFuturistic }) => `| ${id} | ${small.form} ${small.kind} | ${small.recipe} | ${era ?? '—'} | ${modernOrFuturistic ? '50,000' : '15,000'} |`);
  return [
    '# Debug grid plan',
    '',
    `Fixed draw seed ${RULES.seed}, terrain generation tag \`${plan.generation}\`.`,
    '',
    `- ${s.cultureCount} cultures, ${s.contextCount} contexts and ${s.shotCount} shots (${s.baseShotCount} in 2D and ${s.extraShotCount} in 3D). Each map has one planned settlement and its own terrain seed.`,
    `- ${s.mapSizesM[2400]} maps at 2.4 km and ${s.mapSizesM[6000]} at 6 km. The small contexts have ${s.smallSettlementKinds.village} village forms and ${s.smallSettlementKinds.tribe} tribal forms.`,
    `- ${s.populations[250]} settlements of 250, ${s.populations[15000]} of 15,000 and ${s.populations[50000]} of 50,000. The 50,000 population applies only to inland towns in the V2 Modern or Futuristic group.`,
    `- ${s.inland.uniquePairs}/${s.inland.expectedPairs} biome × terrain pairs across ${s.inland.contexts} inland maps. ${s.inland.contexts - s.inland.uniquePairs} pairs repeat with distinct seeds.`,
    `- ${s.styles.main} main-style shots (${s.styles.mainPercent}%) and ${s.styles.restricted} restricted-style shots (${s.styles.restrictedPercent}%). All restricted styles are on inland 2D far shots.`,
    `- Every view uses ${RULES.display.label} (roof mode \`${RULES.display.buildingDetail}\`).`,
    `- Illustration uses the qualification ground look and custom preset, with ${s.illustrationVariants['fantasy-color']} watercolour and ${s.illustrationVariants['fantasy-ink']} ink shots.`,
    '',
    '## Styles and seasons of the 2D views',
    '',
    '| Style | Shots | Share | Winter | Spring | Summer | Autumn |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...styles,
    `| **All** | **${s.baseShotCount}** | **100%** | ${Object.keys(RULES.seasons)
      .map(season => `${s.seasons[season]} (${percentage(s.seasons[season], s.baseShotCount)}%)`)
      .join(' | ')} |`,
    '',
    'Each 3D view shares its paired 2D view’s terrain, settlement, style, season and Illustration variant.',
    '',
    '## Inland biome × terrain rotation',
    '',
    'The matrix uses the 11 V2 climate zones plus the exporter’s snowy custom climate. N indicates neural terrain and P indicates procedural terrain.',
    '',
    `| Biome | ${matrix.map(({ source, terrain }) => `${source === 'neural' ? 'N' : 'P'} ${terrainName(terrain)}`).join(' | ')} |`,
    `| --- | ${matrix.map(() => '---:').join(' | ')} |`,
    ...coverage,
    '',
    '## Coast and river',
    '',
    '| Coast form | Contexts |',
    '| --- | ---: |',
    ...coasts,
    '',
    '| Neural terrain | Contexts |',
    '| --- | ---: |',
    ...coastTerrains,
    '',
    '## Culture mapping',
    '',
    'The 250-person form comes from each culture’s village profile and the Rust cultural-camp rules. Site-adapted villages use the engine’s automatic layout. The era comes from the catalogue’s `traits.era`. The V2 culture browser groups the alien biopunk culture with the Futuristic cultures.',
    '',
    '| Culture | Form at 250 | Catalogue recipe | Era | Inland town population |',
    '| --- | --- | --- | --- | ---: |',
    ...mapping,
    '',
  ].join('\n');
}

const { values } = parseArgs({
  options: {
    'plan-only': { type: 'boolean' },
    capture: { type: 'boolean' },
    out: { type: 'string', default: 'web/out/debug-grid' },
    gen: { type: 'string', default: '01' },
    rows: { type: 'string' },
    redo: { type: 'boolean' },
    angle: { type: 'string' },
    v2: { type: 'string' },
    engine: { type: 'string' },
    'neural-source': { type: 'string' },
    neural: { type: 'string' },
    'fresh-profile': { type: 'boolean' },
    'profile-worker': { type: 'string' },
    slots: { type: 'string', default: '1' },
    help: { type: 'boolean' },
  },
});
if (values.help || (!values['plan-only'] && !values.capture)) {
  console.log(
    'Usage: node web/scripts/sheets/regen.mjs --plan-only [--out path] [--gen tag]\n       node web/scripts/sheets/regen.mjs --capture [--rows culture--context,...] [--redo] [--slots 1-6] [--profile-worker name] [--v2 url] [--engine url] [--neural-source neural-wasm|neural|neural-python] [--neural url]',
  );
  process.exit(values.help ? 0 : 1);
}
if (values['plan-only'] && values.capture) throw new Error('Choose --plan-only or --capture');
if (values['plan-only'] && (values.rows || values.redo)) throw new Error('--rows and --redo apply to capture runs');
if (!/^[1-6]$/.test(values.slots)) throw new Error('--slots takes 1 to 6 capture lanes');
if (!/^[a-z0-9][a-z0-9-]{0,23}$/.test(values.gen)) throw new Error('Use a lowercase alphanumeric generation tag, with optional hyphens');
const out = resolve(REPO, values.out);
const plan = buildPlan(values.gen);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'debug-grid-plan.json'), `${JSON.stringify(plan, null, 2)}\n`);
writeFileSync(join(out, 'PLAN-SUMMARY.md'), formatSummary(plan));

const s = plan.summary;
console.log(`Debug grid: ${s.cultureCount} cultures, ${s.contextCount} contexts, ${s.shotCount} shots`);
console.log(`Styles: ${s.styles.mainPercent}% main, ${s.styles.restrictedPercent}% inland far only. All ${Object.keys(RULES.styles).length} styles in every season.`);
console.log(
  `Seasons: ${Object.keys(RULES.seasons)
    .map(season => `${season} ${s.seasons[season]}`)
    .join(', ')}`,
);
console.log(`Terrain: ${s.inland.uniquePairs}/${s.inland.expectedPairs} inland pairs, ${s.coast.contexts} coast and river contexts, ${Object.keys(s.coast.forms).length} coast forms`);
console.log(`Map sizes: ${s.mapSizesM[2400]} × 2.4 km, ${s.mapSizesM[6000]} × 6 km. Output: ${out}`);

if (values.capture) {
  const { captureGrid } = await import('./v2drive.mjs');
  await captureGrid(plan, out, values);
}
