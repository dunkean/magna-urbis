import type { MapRecipe, RecipeStage, RecipeTerrain } from './recipe';
import { decorColdStates, encodeDecorAsync, type Decor } from './decor';
import { readDecorFile, type DecorFileOptions } from './decorFile';
import { encodeDecorFileBytes } from './decorFileBytes';
import { saveHistory } from './benchHistory';
import { encodeSketch, readStoredSketch } from './terrainSketchSharing';
import recipeDefaults from './recipeDefaults.json';

const catalogueTerrains = new Set(recipeDefaults.terrains);

async function portableQuery(query: string): Promise<URLSearchParams> {
  const params = new URLSearchParams(query);
  if (params.has('heightmap')) {
    params.set('sketch', encodeSketch(await readStoredSketch(params.get('heightmap')!)));
    params.delete('heightmap');
  }
  return params;
}

/** A generation recipe never reads retained building chunks or embeds geometry. */
export async function generationRecipe(stage: RecipeStage, query: string, decor?: Decor): Promise<MapRecipe> {
  const params = await portableQuery(query);
  for (const key of ['profile', 'localServer']) params.delete(key);
  if (!params.has('artifact') && !params.has('decor')) return { stage, query: params.toString() };
  if (!decor) throw new Error('Attendez le chargement du terrain conservé.');
  // Catalogue terrain is already available on the receiving machine.
  if (catalogueTerrains.has(decor.meta.id)) {
    params.set('artifact', decor.meta.id);
    params.delete('decor');
    return { stage: 'city', query: params.toString() };
  }
  const regeneration = decor.meta.regeneration;
  if (!regeneration) throw new Error('Terrain importé sans recette : utilisez l’export complet .decor.');
  const source = await portableQuery(regeneration.query);
  for (const key of ['artifact', 'decor', 'stage', 'pipeline', 'settlements', 'roads', 'urban', 'profile', 'localServer']) source.delete(key);
  source.set('auto', '0');
  params.set('artifact', 'recipe');
  params.delete('decor');
  // Only reconstruction metadata. No sites, roads, cadastre, meshes or native frames.
  const meta: RecipeTerrain['meta'] = {
    format: 'magna-decor',
    version: 1,
    id: 'recipe',
    label: 'Recette',
    tags: {},
    seed: decor.meta.seed,
    width: decor.meta.width,
    query: source.toString(),
    created: '',
    settlements: [],
    roads: null,
    roadConfig: null,
    stats: { land: 0, minHeight: 0, maxHeight: 0, riverKm: 0, roadKm: 0 },
  };
  // Recalculate placement before the urban stages when reconstructing local terrain.
  return { stage: stage === 'city' || stage === 'urban' ? 'settlements' : stage, query: params.toString(), terrain: { query: source.toString(), crops: regeneration.crops, meta } };
}

/** Resolve browser-local inputs so a code also works in another browser or machine. */
export async function portableRecipe(stage: RecipeStage, query: string, decor?: Decor, options: DecorFileOptions = {}): Promise<MapRecipe> {
  const params = await portableQuery(query);
  const retainUrban = (stage === 'urban' || stage === 'settlements') && !!decor?.meta.pipeline?.urban?.layouts?.length;
  if (decor) {
    params.set('artifact', decor.meta.id);
    if (stage === 'urban') params.set('decor', decor.meta.id);
    if (stage === 'urban' && decor.meta.pipeline?.urban?.layouts) params.delete('workshop');
    // Applied city plans require their exact sites, cadastre and native scene in
    // either city view. Other states retain the existing procedural replay.
    decor = {
      ...decor,
      meta: { ...decor.meta, ...(stage === 'settlements' && !retainUrban ? { settlements: [], roads: null, roadConfig: null } : {}), pipeline: decor.meta.pipeline && { ...decor.meta.pipeline, ...(stage === 'urban' || retainUrban ? {} : { urban: undefined }) } },
    };
  }
  if (params.has('artifact') && !decor) throw new Error('Attendez le chargement du terrain conservé.');
  // A remaining cold reference (including a draft snapshot) always needs its
  // exact native frames; a procedural terrain recipe cannot carry local refs.
  if (decor?.meta.regeneration && !retainUrban && !decorColdStates(decor).length) {
    const source = await portableQuery(decor.meta.regeneration.query);
    for (const key of ['artifact', 'stage', 'pipeline', 'pins', 'view', 'showPins', 'settlements', 'roads', 'urban']) source.delete(key);
    source.set('auto', '0');
    const { waterSvg: _water, waterMaterialSvg: _waterMaterial, waterMaterial: _neutralWater, regeneration, ...meta } = decor.meta;
    meta.query = (await portableQuery(meta.query)).toString();
    return { stage, query: params.toString(), terrain: { query: source.toString(), crops: regeneration.crops, meta } };
  }
  const portable = params.toString();
  return { stage, query: portable, ...(decor ? { decor: decorColdStates(decor).length ? await encodeDecorFileBytes(decor, { ...options, maxBytes: 24 * 1024 * 1024 }) : await encodeDecorAsync(decor) } : {}) };
}

export async function restoreRecipe(recipe: MapRecipe, signal?: AbortSignal, options: DecorFileOptions = {}): Promise<MapRecipe> {
  if (recipe.terrain) throw new Error('Open a V2 generation recipe to reconstruct terrain.');
  if (recipe.decor) {
    const params = new URLSearchParams(recipe.query);
    const validate = (decor: Decor): void => {
      if (params.get('artifact') !== decor.meta.id || (recipe.stage === 'urban' && params.get('decor') !== decor.meta.id)) throw new Error('Le terrain intégré ne correspond pas à la recette.');
    };
    const decor = await readDecorFile(new Blob([new Uint8Array(recipe.decor)]), { ...options, signal: signal ?? options.signal, validate });
    signal?.throwIfAborted();
    validate(decor);
    // Imported cold references point to a newly committed local generation;
    // portable container bytes must never masquerade as local history gzip.
    const saved = await saveHistory(decor, false);
    params.set('artifact', saved.meta.id);
    if (recipe.stage === 'urban') params.set('decor', saved.meta.id);
    return { ...recipe, query: params.toString() };
  } else {
    const id = new URLSearchParams(recipe.query).get('artifact');
    if (id && !(recipe.stage === 'city' && catalogueTerrains.has(id))) throw new Error('Terrain conservé absent du code.');
  }
  return recipe;
}
