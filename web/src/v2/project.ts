import { siteVisualScene } from '../ui/urbanSilhouettes';
import { validPavilion } from './culturePavilion';
import { validateLandEdits } from './landEdits';
import type { Options, World } from '../gen/types';
import { BIOME_NAMES } from '../gen/biomes';
import type { V2Settings, V2Project } from './contracts';
import { V2_ENGINE_VERSION } from './cache';
import { CULTURES, SITE_ARCHETYPES, WALL_STYLES } from '../gen/options';
import { normalizeRuntime } from './runtimeChoices';
import { validateTerrainSettings, migrateTerrainClimate, TERRAIN_EXTENT_MIN, TERRAIN_EXTENT_MAX } from './terrainSettings';
import { validateRegionSettings } from './regionSettings';
import { defaultSettings, adaptedExtent } from './settings';
import { effectiveTerrainSettings } from './terrainSettings';
import { sourceDefinition, terrainCapability } from '../../../rust/bridge/terrainDefinition';
import { projectJsonChunks } from './projectJson';
import { validateAppearance } from './appearance';
import { validTracing } from './beta/tracing/model';
import { validPalettes } from './buildingPalettes';
import { validateSceneClock } from './sceneClock';
import { NAME_FAMILIES } from '../gen/names/types';
import { TOPONYM_PROFILES } from '../gen/names/profiles';
import { URBAN_SEED_STAGES } from './urbanSeeds';
import { seedRoot } from '../../../rust/bridge/generationSeed';
import { ANNOTATION_MAX_LENGTH, isLabelZoomRange, normalizeRpgPins, POPULATION_MARKER_ZOOM } from '../render/mapLabels';
import { isLabelTypography } from '../render/labelStyles';
import { isSettlementIconSet } from '../render/settlementIcon';
import { NAME_LEVELS } from '../render/textLayer';
import { validNote } from './gameNotes';
import { GROWTH_POPULATION_ERROR, validTownGrowth } from './townGrowth';

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function checkEnum(value: unknown, values: readonly unknown[], name: string): void {
  if (value !== undefined && !values.includes(value)) throw new Error(`${name} : valeur inconnue.`);
}
function finite(value: unknown, name: string, lo: number, hi: number): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < lo || value > hi) throw new Error(`${name} : nombre attendu entre ${lo} et ${hi}.`);
}
function validateOptions(o: unknown, partial = false): asserts o is Options {
  if (!isRecord(o)) throw new Error('Paramètres de génération invalides.');
  if (!partial || o.seed !== undefined) if (typeof o.seed !== 'string' || o.seed.length > 65536 || seedRoot(o.seed).length > 1000) throw new Error('Graine invalide.');
  for (const [key, values] of Object.entries({
    size: ['hamlet', 'village', 'town', 'city', 'metropolis'],
    relief: ['flat', 'hills', 'valley', 'mountains'],
    coast: ['none', 'N', 'E', 'S', 'W', 'random'],
    river: ['none', 'stream', 'river', 'major'],
    style: ['parchment', 'atlas'],
    walls: ['auto', 'yes', 'no', 'none', 'single', 'double'],
    castle: ['auto', 'yes', 'no'],
    biome: BIOME_NAMES,
  })) {
    if (!partial && ['size', 'relief', 'coast', 'river', 'style', 'walls', 'castle'].includes(key) && o[key] === undefined) throw new Error(`Paramètre manquant : ${key}`);
    checkEnum(o[key], values, key);
  }
  if (!partial || o.population !== undefined) finite(o.population, 'population', 0, 5e6);
  if (!partial || o.roads !== undefined) finite(o.roads, 'routes', 0, 20);
  if (!partial || o.culture !== undefined) if (typeof o.culture !== 'string' || o.culture.length > 200) throw new Error('Culture invalide.');
  if (o.culture !== undefined && !CULTURES.includes(o.culture as string)) throw new Error('Culture inconnue.');
  checkEnum(o.siteType, ['auto', ...SITE_ARCHETYPES], 'type de site');
  checkEnum(o.language, ['auto', ...TOPONYM_PROFILES.map(p => p.id)], 'langue des noms');
  checkEnum(o.nameSource, ['auto', 'geographic', 'invented', 'mixed'], 'source des noms');
  checkEnum(o.workflow, ['environment', 'automatic', 'list'], 'parcours');
  for (const key of ['moat', 'cathedral', 'palace', 'monasteries', 'port', 'arena', 'activities']) checkEnum(o[key], ['auto', 'yes', 'no'], key);
  checkEnum(o.wallStyle, WALL_STYLES, 'style de fortification');
  for (const key of ['suburbs', 'shantytowns']) checkEnum(o[key], ['auto', 'none', 'some', 'many'], key);
  checkEnum(o.castles, ['auto', '0', '1', '2', '3'], 'châteaux');
  checkEnum(o.lakes, ['auto', 'none', 'some'], 'lacs');
  if (o.mapSize !== undefined) finite(o.mapSize, 'taille', TERRAIN_EXTENT_MIN, TERRAIN_EXTENT_MAX);
  if (o.mapDimensions !== undefined) {
    if (!isRecord(o.mapDimensions)) throw new Error('Dimensions de carte invalides.');
    for (const axis of ['width', 'height']) {
      finite(o.mapDimensions[axis], axis, TERRAIN_EXTENT_MIN, TERRAIN_EXTENT_MAX);
      if (!Number.isInteger(o.mapDimensions[axis])) throw new Error('Les dimensions sont en mètres entiers.');
    }
  }
  if (o.sprawl !== undefined) finite(o.sprawl, 'étalement', 0.5, 2);
  if (o.seaLevel !== undefined) finite(o.seaLevel, 'niveau marin', -10, 10);
  if (o.heightScale !== undefined) finite(o.heightScale, 'amplitude heightmap', 0, 20000);
  if (o.importSea !== undefined) finite(o.importSea, 'niveau marin heightmap', -20000, 20000);
  for (const field of ['contours', 'landuse', 'labels', 'legend']) if (o[field] !== undefined && typeof o[field] !== 'boolean') throw new Error(`${field} : booléen attendu.`);
  if (o.importedHeight !== undefined) {
    const image = o.importedHeight;
    if (!isRecord(image)) throw new Error('Heightmap invalide.');
    finite(image.w, 'largeur heightmap', 1, 32768);
    finite(image.h, 'hauteur heightmap', 1, 32768);
    const elevations = image.elevations;
    if (
      !Number.isInteger(image.w) ||
      !Number.isInteger(image.h) ||
      Number(image.w) * Number(image.h) > 16777216 ||
      !(image.rgba instanceof Uint8Array || image.rgba instanceof Uint8ClampedArray) ||
      (elevations !== undefined ? !(elevations instanceof Float32Array) || elevations.length !== Number(image.w) * Number(image.h) || !elevations.every(Number.isFinite) : image.rgba.length !== Number(image.w) * Number(image.h) * 4)
    )
      throw new Error('Les dimensions de la heightmap ne correspondent pas aux pixels.');
  }
}
export function validateSettings(value: unknown): asserts value is V2Settings {
  if (!isRecord(value)) throw new Error('Projet V2 invalide.');
  validateOptions(value.options);
  if (value.extent !== 'auto') finite(value.extent, 'étendue', TERRAIN_EXTENT_MIN, TERRAIN_EXTENT_MAX);
  const d = value.options.mapDimensions;
  if (d && Math.max(d.width, d.height) !== value.extent) throw new Error('Étendue et dimensions de carte incohérentes.');
  if (value.terrain !== undefined) validateTerrainSettings(value.terrain);
  if (value.region !== undefined) validateRegionSettings(value.region);
  if (value.decor !== undefined && (!isRecord(value.decor) || typeof value.decor.id !== 'string' || !/^[\w.-]{1,160}$/.test(value.decor.id) || !(value.decor.bytes instanceof Uint8Array) || value.decor.bytes.length < 12)) throw new Error('Invalid saved decor.');
  finite(value.settlementCount, 'nombre de lieux', 0, 100);
  if (!Number.isInteger(value.settlementCount)) throw new Error('Le nombre de lieux doit être entier.');
  checkEnum(value.generation, ['procedural', 'neural'], 'génération');
  if (value.generation === undefined || !isRecord(value.local) || Object.keys(value.local).length > 2000) throw new Error('Paramètres locaux invalides.');
  for (const [key, options] of Object.entries(value.local)) {
    if (!/^[\w:-]{1,80}$/.test(key)) throw new Error('Clé de lieu invalide.');
    validateOptions(options, true);
  }
  if (value.runtime !== undefined) {
    if (!isRecord(value.runtime)) throw new Error('Configuration du moteur invalide.');
    checkEnum(value.runtime.compute, ['auto', 'cpu', 'gpu'], 'calcul');
    checkEnum(value.runtime.backend, ['typescript', 'rust', 'native'], 'moteur');
    if (value.runtime.autoBackend !== undefined && typeof value.runtime.autoBackend !== 'boolean') throw new Error('Configuration du moteur invalide.');
    checkEnum(value.runtime.source, ['procedural', 'procedural-phasor', 'neural-wasm', 'neural-python', 'neural'], 'source de relief');
    if (!value.runtime.compute || !value.runtime.backend || !value.runtime.source) throw new Error('Configuration du moteur incomplète.');
    if (value.runtime.resolution !== undefined) finite(value.runtime.resolution, 'résolution moteur', 64, 1024);
    if (value.runtime.erosion !== undefined) finite(value.runtime.erosion, 'érosion moteur', 0, 10);
  }
  const physicalSettings = value as unknown as V2Settings;
  const physicalWidth = adaptedExtent(physicalSettings);
  if (physicalSettings.runtime?.backend === 'typescript') {
    const capability = terrainCapability({ backend: 'typescript' });
    finite(physicalWidth, 'étendue TypeScript', capability.minWidth, capability.maxWidth);
  } else sourceDefinition(effectiveTerrainSettings(physicalSettings, physicalWidth));
  if (value.landEdits !== undefined) validateLandEdits(value.landEdits);
  if (value.appearance !== undefined) validateAppearance(value.appearance);
  if (value.scene !== undefined) validateSceneClock(value.scene);
  if (value.tracing !== undefined && !validTracing(value.tracing)) throw new Error('Calque invalide.');
  if (value.interiors !== undefined && (!isRecord(value.interiors) || !Object.values(value.interiors).every(draw => Number.isSafeInteger(draw) && (draw as number) >= 0))) throw new Error('Plans intérieurs invalides.');
  if (value.palettes !== undefined && !validPalettes(value.palettes)) throw new Error('Palettes invalides.');
  if (value.pins !== undefined) {
    if (!Array.isArray(value.pins)) throw new Error('Épingles invalides.');
    for (const pin of value.pins) {
      if (
        !isRecord(pin) ||
        typeof pin.x !== 'number' ||
        !Number.isFinite(pin.x) ||
        typeof pin.y !== 'number' ||
        !Number.isFinite(pin.y) ||
        (pin.text !== undefined && typeof pin.text !== 'string') ||
        (pin.showText !== undefined && typeof pin.showText !== 'boolean') ||
        (pin.typography !== undefined && !isLabelTypography(pin.typography)) ||
        !validNote(pin)
      )
        throw new Error('Épingle invalide.');
    }
  }
  if (value.naming !== undefined) {
    if (!isRecord(value.naming)) throw new Error('Nommage invalide.');
    checkEnum(value.naming.toponymCulture, CULTURES, 'culture des toponymes');
    checkEnum(value.naming.mode, ['cultural', 'localized'], 'mode des toponymes');
    checkEnum(value.naming.displayLanguage, ['fr', 'en', 'ja', 'ar', 'es', 'pt', 'zh', 'ru', 'de', 'it', 'pl', 'ko'], 'langue d’affichage des toponymes');
    checkEnum(value.naming.mapLanguage, ['ui', 'fr', 'en', 'ja', 'ar', 'es', 'pt', 'zh', 'ru', 'de', 'it', 'pl', 'ko'], 'langue de la carte');
    checkEnum(value.naming.script, ['source', 'latin'], 'écriture des noms');
    const policy = (v: unknown) => {
      if (!isRecord(v)) throw new Error('Profil de nommage invalide.');
      checkEnum(v.profile, ['auto', ...TOPONYM_PROFILES.map(p => p.id)], 'profil des noms');
      checkEnum(v.source, ['auto', 'geographic', 'invented', 'mixed'], 'source des noms');
    };
    policy(value.naming);
    if (value.naming.region !== undefined) policy(value.naming.region);
    for (const key of ['local', 'features'] as const)
      if (value.naming[key] !== undefined) {
        const map = value.naming[key];
        if (!isRecord(map) || Object.keys(map).length > 50000) throw new Error('Portées de nommage invalides.');
        for (const [id, v] of Object.entries(map)) {
          if (!id || id.length > 500) throw new Error('Identité de nommage invalide.');
          policy(v);
        }
      }
    if (value.naming.variations !== undefined) {
      if (!isRecord(value.naming.variations) || Object.keys(value.naming.variations).length > 50000) throw new Error('Variations invalides.');
      for (const [id, v] of Object.entries(value.naming.variations)) if (!id || id.length > 510 || typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw new Error('Variation de nom invalide.');
    }
    // RPG pins: imported lists keep their well-formed pins (render/mapLabels.ts normalizeRpgPins), the drawing and the editor read them.
    const pins = normalizeRpgPins(value.naming.rpgPins);
    if (pins) value.naming.rpgPins = pins;
    else delete value.naming.rpgPins;
    if (value.naming.rpgLabels !== undefined && typeof value.naming.rpgLabels !== 'boolean') delete value.naming.rpgLabels;
    if (value.naming.labelTypography !== undefined) {
      const categories = value.naming.labelTypography;
      if (!isRecord(categories) || Object.entries(categories).some(([key, style]) => !NAME_LEVELS.some(category => key === category) || !isLabelTypography(style))) throw new Error('Typographie des catégories invalide.');
    }
    if (value.naming.populationMarkers !== undefined) {
      const markers = value.naming.populationMarkers;
      if (!isRecord(markers) || (markers.enabled !== undefined && typeof markers.enabled !== 'boolean') || !isLabelZoomRange({ ...POPULATION_MARKER_ZOOM, ...markers }) || (markers.icons !== undefined && !isSettlementIconSet(markers.icons)))
        throw new Error('Repères de population invalides.');
    }
    if (value.naming.title !== undefined && (typeof value.naming.title !== 'string' || value.naming.title.length > 200)) throw new Error('Titre de carte invalide.');
    if (value.naming.places !== undefined) {
      if (!isRecord(value.naming.places) || Object.keys(value.naming.places).length > 2000) throw new Error('Noms des lieux invalides.');
      for (const [key, name] of Object.entries(value.naming.places)) if (!/^[\w:-]{1,80}$/.test(key) || typeof name !== 'string' || name.length > 200) throw new Error('Nom de lieu invalide.');
    }
    if (value.naming.labels !== undefined) {
      if (!isRecord(value.naming.labels) || Object.keys(value.naming.labels).length > 50000) throw new Error('Étiquettes invalides.');
      for (const [id, edit] of Object.entries(value.naming.labels)) {
        if (!id || id.length > 500 || !isRecord(edit) || (edit.text !== undefined && (typeof edit.text !== 'string' || edit.text.length > 200))) throw new Error('Étiquette invalide.');
        checkEnum(edit.mode, ['label', 'proper'], 'mode de renommage');
        checkEnum(edit.kind, ['free', 'quarter', 'parcel', 'building'], 'type d’étiquette');
        if (edit.anchor !== undefined) {
          if (!isRecord(edit.anchor)) throw new Error('Position d’étiquette invalide.');
          finite(edit.anchor.x, 'position x', -1e9, 1e9);
          finite(edit.anchor.y, 'position y', -1e9, 1e9);
        }
        if (edit.style !== undefined && !isLabelTypography(edit.style)) throw new Error('Style d’étiquette invalide.');
        for (const key of ['description', 'activity']) if (edit[key] !== undefined && (typeof edit[key] !== 'string' || edit[key].length > ANNOTATION_MAX_LENGTH)) throw new Error('Annotation d’étiquette invalide.');
      }
    }
  }
  if (value.urban !== undefined) {
    if (!isRecord(value.urban)) throw new Error('Moteur urbain invalide.');
    if (value.urban.backend !== undefined) checkEnum(value.urban.backend, ['typescript', 'rust', 'native'], 'moteur urbain');
    const stages = ['layout', 'parcels', 'programme', 'buildings'];
    const validateUrbanSeed = (seed: unknown): void => {
      if (seed !== undefined && (typeof seed !== 'string' || seed.length > 1000)) throw new Error('Graine urbaine invalide.');
    };
    const validateStageSeeds = (seeds: unknown): void => {
      if (seeds === undefined) return;
      if (!isRecord(seeds) || Object.keys(seeds).some(key => !(URBAN_SEED_STAGES as readonly string[]).includes(key))) throw new Error('Graines des étapes urbaines invalides.');
      Object.values(seeds).forEach(validateUrbanSeed);
    };
    validateUrbanSeed(value.urban.seed);
    validateStageSeeds(value.urban.seeds);
    checkEnum(value.urban.through, stages, 'étape urbaine');
    delete value.urban.architecture;
    if (value.urban.local !== undefined) {
      if (!isRecord(value.urban.local)) throw new Error('Contrôles urbains locaux invalides.');
      for (const local of Object.values(value.urban.local)) {
        if (!isRecord(local)) throw new Error('Contrôles urbains locaux invalides.');
        validateUrbanSeed(local.seed);
        validateStageSeeds(local.seeds);
        checkEnum(local.through, stages, 'étape urbaine locale');
        checkEnum(local.streetSurface, ['earth', 'asphalt'], 'sol des rues');
        if (local.pavilion !== undefined && !validPavilion(local.pavilion)) throw new Error('Pavillon de toiture invalide.');
        delete local.architecture;
        if (local.growth !== undefined && !validTownGrowth(local.growth)) throw new Error(GROWTH_POPULATION_ERROR);
      }
    }
    if (value.urban.buildings !== undefined && !isRecord(value.urban.buildings)) throw new Error('Contrôles des maisons invalides.');
  }
  checkTree(value, false);
}

/** A 4 GiB binary project holds at most ~500 M JSON values (8 bytes each at least); bound the walk to that, not to a town count. */
const MAX_NODES = 500e6;
/** Bound nesting and reject non-finite parameters before any geometry is computed. */
function checkTree(root: unknown, allowNonFinite: boolean): void {
  const pending: [unknown, number][] = [[root, 0]];
  let nodes = 0;
  while (pending.length) {
    const [value, depth] = pending.pop()!;
    if (++nodes > MAX_NODES || depth > 50) throw new Error('Structure du projet trop complexe.');
    if (typeof value === 'number' && !Number.isFinite(value) && !allowNonFinite) throw new Error('Paramètre numérique non fini.');
    if (!value || typeof value !== 'object') continue;
    if (ArrayBuffer.isView(value)) continue;
    for (const key in value) {
      if (!Object.hasOwn(value, key)) continue;
      if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('Champ de projet interdit.');
      const child = (value as Record<string, unknown>)[key];
      if (child && typeof child === 'object') pending.push([child, depth + 1]);
      else {
        if (++nodes > MAX_NODES || depth + 1 > 50) throw new Error('Structure du projet trop complexe.');
        if (typeof child === 'number' && !Number.isFinite(child) && !allowNonFinite) throw new Error('Paramètre numérique non fini.');
      }
    }
  }
}

const arrayTypes = { Float32Array, Float64Array, Int8Array, Int16Array, Int32Array, Uint8Array, Uint8ClampedArray, Uint16Array, Uint32Array };
/** Numeric raster elements need no JSON reviver call; only objects can contain our tags. */
export function reviveProject(value: unknown): unknown {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) if (value[i] && typeof value[i] === 'object') value[i] = reviveProject(value[i]);
    return value;
  }
  const record = value as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw new Error('Champ de projet interdit.');
    if (record[key] && typeof record[key] === 'object') record[key] = reviveProject(record[key]);
  }
  if (!('$mu' in record)) return record;
  if (record.$mu === 'number' && ['Infinity', '-Infinity', 'NaN'].includes(String(record.value))) return Number(record.value);
  const type = Object.hasOwn(arrayTypes, String(record.$mu)) ? arrayTypes[record.$mu as keyof typeof arrayTypes] : undefined;
  if (!type || !Array.isArray(record.data) || record.data.length > 67108864) throw new Error('Tableau numérique du projet invalide.');
  for (let i = 0; i < record.data.length; i++) if (typeof record.data[i] !== 'number') throw new Error('Tableau numérique du projet invalide.');
  return new type(record.data);
}
export function validateWorld(world: unknown): asserts world is World {
  if (!isRecord(world) || !isRecord(world.terrain) || !isRecord(world.stats)) throw new Error('Carte du projet invalide.');
  validateOptions(world.options);
  finite(world.mapSize, 'taille de carte', TERRAIN_EXTENT_MIN, TERRAIN_EXTENT_MAX);
  const d = world.options.mapDimensions;
  if (d && Math.max(d.width, d.height) !== world.mapSize) throw new Error('Dimensions de carte incohérentes.');
  if (typeof world.seed !== 'string') throw new Error('Graine de carte invalide.');
  const terrain = world.terrain;
  const grid = terrain.height;
  if (!isRecord(grid)) throw new Error('Grille d’altitude absente.');
  finite(grid.w, 'largeur de grille', 1, 4096);
  finite(grid.h, 'hauteur de grille', 1, 4096);
  if (!Number.isInteger(grid.w) || !Number.isInteger(grid.h)) throw new Error('Dimensions de grille invalides.');
  const length = Number(grid.w) * Number(grid.h);
  for (const key of ['height', 'slope', 'flow']) {
    const field = terrain[key];
    if (!isRecord(field) || field.w !== grid.w || field.h !== grid.h || !(field.data instanceof Float32Array) || field.data.length !== length) throw new Error(`Grille ${key} incompatible.`);
    finite(field.cell, `résolution ${key}`, 0.001, TERRAIN_EXTENT_MAX);
    if (!field.data.every(Number.isFinite)) throw new Error(`Grille ${key} non finie.`);
  }
  for (const [key, type] of [
    ['water', Uint8Array],
    ['receiver', Int32Array],
    ['filled', Float32Array],
  ] as const)
    if (!(terrain[key] instanceof type) || (terrain[key] as Uint8Array).length !== length) throw new Error(`Champ ${key} incompatible.`);
  if (!(terrain.filled as Float32Array).every(Number.isFinite) || !(terrain.receiver as Int32Array).every(n => n >= -1 && n < length)) throw new Error('Drainage de la carte invalide.');
  if (!Array.isArray(terrain.rivers) || !Array.isArray(terrain.lakes) || !Array.isArray(terrain.coastline)) throw new Error('Couches d’eau absentes.');
  if (!(terrain.water as Uint8Array).every(n => n <= 4)) throw new Error('Masque d’eau invalide.');
  function geometry(value: unknown): void {
    if (Array.isArray(value)) {
      for (const child of value) if (child && typeof child === 'object') geometry(child);
      return;
    }
    if (!isRecord(value) || ArrayBuffer.isView(value)) return;
    if ('x' in value || 'y' in value) {
      finite(value.x, 'coordonnée x', -1e7, 1e7);
      finite(value.y, 'coordonnée y', -1e7, 1e7);
    }
    for (const key in value) if (Object.hasOwn(value, key) && value[key] && typeof value[key] === 'object') geometry(value[key]);
  }
  checkTree(world, true);
  geometry(world);
}
/** The map a project file or the autosave holds: the generated map under an open stage preview, before building and
 * label edits (the file carries those as `mods` and naming settings and reapplies them when opened). */
export function projectWorld(state: { previewBase?: { world?: World; pristine?: World }; pristine?: World; world?: World }): World | undefined {
  const base = state.previewBase ?? state;
  return base.pristine ?? base.world;
}

/** A saved map owns its sites and partitions. Native query handles belong to the exporting process only. */
export function restoreProjectWorld(world: unknown): World {
  validateWorld(world);
  if (world.debug) delete world.debug.v2ActivityPlans;
  const cities = world.debug?.v2RustCities;
  if (isRecord(cities)) {
    for (const city of Object.values(cities)) {
      if (!isRecord(city)) continue;
      delete city.siteQuery;
      delete city.requests;
      delete city.capacityBasis;
      if (isRecord(city.scene) && city.scene.generator_version !== 'silhouette' && Array.isArray(city.sites)) {
        city.scene = siteVisualScene(city.sites);
        delete city.buildingKey;
      }
    }
  }
  return world;
}

export function serializeProject(settings: V2Settings, world?: World, mods: unknown[] = []): string {
  return serializeProjectChunks(settings, world, mods).join('');
}
/** Blob exports consume chunks directly, without another complete UTF-16 project string. */
export function serializeProjectChunks(settings: V2Settings, world?: World, mods: unknown[] = []): string[] {
  return projectJsonChunks(projectDocument(settings, world, mods));
}
/** The checked document every project format writes. */
export function projectDocument(settings: V2Settings, world?: World, mods: unknown[] = []): V2Project {
  validateSettings(settings);
  if (world) validateWorld(world);
  validateModifications(mods);
  return { format: 'magna-urbis-v2', version: 1, engine: V2_ENGINE_VERSION, settings, ...(world ? { world } : {}), mods };
}
export const MAX_JSON_PROJECT_BYTES = 256 * 1024 * 1024;
export function parseProject(text: string): V2Project {
  if (text.length > MAX_JSON_PROJECT_BYTES) throw new Error('Projet trop volumineux (256 Mio maximum).');
  return parsedProject(reviveProject(JSON.parse(text)));
}
/** Read the discriminator once, including whitespace and escaped JSON keys/values. */
export function parseProjectInput(text: string): V2Project {
  if (text.length > MAX_JSON_PROJECT_BYTES) throw new Error('Projet trop volumineux (256 Mio maximum).');
  const value: unknown = JSON.parse(text);
  if (isRecord(value) && value.format === 'magna-urbis-v2-seed') {
    if (value.version !== 1 || typeof value.seed !== 'string' || value.seed.length > 1000) throw new Error('Graine V2 invalide.');
    const settings = defaultSettings();
    settings.options.seed = value.seed;
    return { format: 'magna-urbis-v2', version: 1, engine: V2_ENGINE_VERSION, settings, mods: [] };
  }
  return parsedProject(reviveProject(value));
}
export function validateModifications(mods: unknown): asserts mods is unknown[] {
  if (!Array.isArray(mods) || mods.length > 100000) throw new Error('Historique de modifications invalide.');
  checkTree(mods, false);
}
/** Validation and normalization of a revived project. */
export function parsedProject(project: unknown): V2Project {
  if (!isRecord(project) || project.format !== 'magna-urbis-v2' || project.version !== 1 || typeof project.engine !== 'string') throw new Error('Format de projet V2 inconnu.');
  validateSettings(project.settings);
  migrateTerrainClimate((project.settings as { terrain?: { climate?: unknown } }).terrain);
  // Hand-edited or older recipes reach the engine with one coherent backend combination.
  if ((project.settings as V2Settings).runtime) normalizeRuntime(project.settings as V2Settings);
  if (project.world !== undefined) restoreProjectWorld(project.world);
  validateModifications(project.mods);
  return project as unknown as V2Project;
}
