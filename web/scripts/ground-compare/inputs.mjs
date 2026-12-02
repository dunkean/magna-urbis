import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const web = fileURLToPath(new URL('../..', import.meta.url));
export const runsDir = resolve(web, 'out/gpu-bake/compare/runs');
export const LOADED_GENERATION_MS = 25000;

export function selectedBackends(value) {
  if (value === 'both') return ['d3d11', 'vulkan'];
  if (value === 'd3d11' || value === 'vulkan') return [value];
  throw Error('--backend expects d3d11, vulkan or both');
}

export function qualificationRenderer(renderer, backend) {
  const angle = backend === 'vulkan' ? /Vulkan/i : /Direct3D11|D3D11/i;
  return /RTX 4090.*\(0x0*2684\)/i.test(renderer ?? '') && angle.test(renderer);
}

export async function registerPath(value = process.env.MAGNA_BUILD_REGISTER) {
  const path = resolve(value ?? resolve(web, '../BUILD_COORDINATION.md'));
  try {
    await readFile(path, 'utf8');
  } catch (error) {
    throw Error(`Build register unavailable at ${path}. Set MAGNA_BUILD_REGISTER (or --register where supported) to the shared BUILD_COORDINATION.md.`, { cause: error });
  }
  return path;
}

const json = async (label, path) => {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    throw Error(`Could not read ${label} at ${path}: ${error.message}`, { cause: error });
  }
};

export async function loadInputs(recipePath = new URL('./fixtures/recipe.json', import.meta.url), cameraPath = new URL('./fixtures/cameras.json', import.meta.url)) {
  const [recipe, cameras] = await Promise.all([json('recipe', recipePath), json('cameras', cameraPath)]);
  if (!recipe?.options?.seed || !recipe.appearance?.composition || !recipe.terrain || !recipe.runtime) throw Error(`Expected V2 board settings (options.seed, appearance.composition, terrain and runtime) in ${recipePath}`);
  for (const [name, fields] of [
    ['top-overview', ['cx', 'cy', 'scale']],
    ['tilt-low', ['cx', 'cy', 'scale', 'pitch', 'yaw']],
  ]) {
    if (!fields.every(key => Number.isFinite(cameras?.[name]?.[key])) || cameras[name].scale <= 0) throw Error(`Invalid or missing camera ${name} in ${cameraPath}`);
  }
  return { recipe, cameras };
}

export function inputHash(...inputs) {
  return createHash('sha256').update(JSON.stringify(inputs)).digest('hex');
}

export function matchesRecipe(actual, expected) {
  return actual !== null && typeof actual === 'object' && Object.entries(expected).every(([key, value]) => (typeof value === 'object' && value !== null ? matchesRecipe(actual[key], value) : actual[key] === value));
}
