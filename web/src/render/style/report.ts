import type { ResolvedAppearance } from '../appearanceRecipe';
import type { View } from '../view';
import type { ResolvedDisplayQuality } from '../displayQuality';
import { displayRecord } from '../displayReport';
import { LIVE_LAYER_ORDER, type LiveLayerName, type LiveStats } from '../live/contract';
import { liveStats } from '../live/liveStats';
import { isTilted } from '../world/camera';
import { PASSES, type PassName } from '../../v2/passes/pass';
import { styleStack } from './spec';

type StylePresentation = { presenter: 'none' | 'previous-frame' } | { presenter: 'fallback' } | { presenter: 'composed'; layers: { furniture: boolean; groundWoods: boolean } };

export interface StyleReportInput {
  requested?: ResolvedAppearance;
  presentedLook?: ResolvedAppearance;
  presentation: StylePresentation;
  tier: ResolvedDisplayQuality;
  view?: View;
  request?: number;
  /** Request of the drawn frame, including a previous frame held through a style change. */
  presentedRequest?: number;
  material?: MaterialPresentation;
  waterRegime?: string;
  readback?: Readonly<{ output: 'view' | 'map' | 'ground'; width: number; height: number; request?: number; ms: number }>;
}

export interface MaterialPresentation {
  producer?: string;
  presentedRevision?: number | string;
  cacheStatus?: 'memory' | 'disk' | 'producer' | 'disabled' | 'pending';
  timings?: Readonly<Record<string, number>>;
}

interface LayerRow {
  id: string;
  state: 'drawn' | 'draped' | 'pending' | 'inactive';
  owner?: string;
  program?: string;
  inputs: Record<string, unknown>;
  passInputs?: Record<string, readonly string[]>;
  cost?: Record<string, number>;
}

const livePrograms: Readonly<Record<LiveLayerName, string>> = {
  ground: 'live/groundLayer',
  water: 'live/waterLayer vector replay',
  overlay: 'gpu live rasterizer and contour ink',
  stamps: 'live/stampLayer brush atlas',
  city: 'city/gl/shaders',
  buildings: 'world/buildingsShader',
  trees: 'world/treesShader',
  banks: 'world/bankPlantsLayer shaders',
  cave: 'world/caveLayer shaders',
  text: 'live/textLayer glyph atlas',
};
const dependencies = (...passes: PassName[]): LayerRow['passInputs'] => Object.fromEntries(passes.map(pass => [pass, PASSES[pass].inputs]));

function layerInputs(r: ResolvedAppearance, frame: StyleReportInput): Record<LiveLayerName, Pick<LayerRow, 'inputs' | 'passInputs'>> {
  const { composition: c, ground, palette, city, cartography, vegetation } = r;
  const presentation = frame.presentation;
  const groundWoods = presentation.presenter === 'composed' ? presentation.layers.groundWoods : undefined;
  return {
    ground: {
      inputs: {
        style: ground.style,
        palette: palette.mapStyle,
        colorOverrides: palette.applicableColors,
        lighting: ground.lighting,
        layers: ground.layers,
        material: ground.traits,
        naturalWater: c.networks.water.look === 'natural' ? { ...c.networks.water, regime: frame.waterRegime } : undefined,
        forest: vegetation.forestSettings,
        vegetation: c.vegetation,
        ownsPaperWoods: groundWoods,
      },
      passInputs: dependencies('terrainLook', 'water'),
    },
    water: { inputs: { ...c.networks.water, lakes: ground.lakes, oxbows: ground.oxbows, palette: palette.mapStyle, regime: frame.waterRegime }, passInputs: dependencies('water', 'frame') },
    overlay: { inputs: { palette: palette.mapStyle, ...cartography, contours: ground.contours, roads: c.networks.roads, semantic: c.landuse, vegetation: c.vegetation, paperWoodsInGround: groundWoods }, passInputs: dependencies('cartography', 'semantic', 'overlays') },
    stamps: { inputs: { ...styleStack(r)?.passes.find(pass => pass.id === 'stamps')?.inputs }, passInputs: dependencies('terrainLook', 'water') },
    city: { inputs: { ...city, urbanLanduse: c.landuse.urban }, passInputs: dependencies('city', 'semantic') },
    buildings: { inputs: { ...c.buildings, palette: city.palette, style: city.buildingStyle, colorOverrides: palette.colors }, passInputs: dependencies('city') },
    trees: { inputs: { trees3d: city.trees3d, treeDistance: city.treeDistance, forest: vegetation.forestSettings, crownDetail: c.vegetation.crownDetail }, passInputs: dependencies('terrainLook') },
    banks: { inputs: { trees3d: city.trees3d, treeDistance: city.treeDistance, water: c.networks.water }, passInputs: dependencies('water') },
    cave: { inputs: { underdark: r.underdark, cavern: c.recipe.effects.underdark } },
    text: { inputs: { ...c.text, visible: cartography.labels, palette: palette.mapStyle }, passInputs: dependencies('overlays') },
  };
}

function composedStack(frame: StyleReportInput, inputs: ReturnType<typeof layerInputs>, stats: LiveStats): LayerRow[] {
  const presentation = frame.presentation;
  if (presentation.presenter !== 'composed') return [];
  const tilted = !!frame.view && isTilted(frame.view),
    { furniture } = presentation.layers;
  const layers: LayerRow[] = LIVE_LAYER_ORDER.map(id => {
    const row = { id, ...inputs[id] };
    const state = stats.layers[id];
    if (!state || (!state.drawCalls && !(id === 'ground' && state.ready))) return { ...row, state: stats.pending[id] ? 'pending' : 'inactive' };
    const { ms: cpuMs, drawCalls, triangles, bakeMs, bytes, baked, tiles, tier } = state;
    const cost = { cpuMs, drawCalls, triangles, ...(typeof bytes === 'number' ? { bytes } : {}), ...(typeof bakeMs === 'number' && bakeMs > 0 ? { bakeMs } : {}) };
    if (id === 'ground')
      return { ...row, inputs: { ...row.inputs, producer: frame.material?.producer ?? 'Rust material tile producer', baked, tiles, tileTier: tier }, state: 'drawn', owner: 'WebGL2 ground tiles', program: tilted ? 'world/terrainShader' : livePrograms.ground, cost };
    return { ...row, state: 'drawn', owner: 'WebGL2 compositor', program: livePrograms[id], cost };
  });
  if (tilted && layers[0]?.state === 'drawn' && stats.drape?.tiles) {
    const draped = (stats.drapeLayers ?? []).map((id): LayerRow => ({ id, ...inputs[id], state: 'draped', owner: 'MapDrape via ground', program: id === 'water' ? 'live/waterLayer → world/terrainShader' : `${livePrograms[id]} → world/terrainShader` }));
    for (const layer of draped) {
      const index = layers.findIndex(row => row.id === layer.id);
      if (index >= 0) layers.splice(index, 1);
    }
    layers.splice(1, 0, ...draped);
  }
  const look = frame.presentedLook ?? frame.requested;
  if (furniture && look) layers.push({ id: 'furniture', state: 'drawn', owner: 'CanvasRenderer', program: 'Canvas 2D furniture', inputs: { ...look.composition.recipe.annotations, frame: look.ground.layers.frame } });
  return layers;
}

/** Read the last presentation and existing measurements. Never requests a draw or enters a renderer. */
export function styleReport(frame: StyleReportInput) {
  const { presentation, requested } = frame,
    r = frame.presentedLook ?? requested;
  const view = frame.view;
  const stats = liveStats();
  const composed = presentation.presenter === 'composed' && stats.active;
  const records = displayRecord();
  const inputs = r && layerInputs(r, frame);
  let layers: LayerRow[] = [];
  if (r && inputs) {
    if (composed) layers = composedStack(frame, inputs, stats);
    else if (presentation.presenter === 'fallback') layers = [{ id: 'flat map', state: 'drawn', owner: 'MinimalFallback', program: 'Canvas 2D retained geometry', inputs: {} }];
  }
  const programs = composed ? records.programs.filter(p => p.owner === 'vector') : [];
  const recipe = requested?.composition.recipe;
  const wanted = styleStack(requested),
    shown = layers.length ? styleStack(r) : undefined;
  const liveGround = composed ? stats.layers.ground : undefined;
  const liveRevision = liveGround?.presentedRevision;
  const usingMaterial = frame.material !== undefined || typeof liveRevision === 'number';
  const presentedRevision = frame.material?.presentedRevision ?? (typeof liveRevision === 'number' && liveRevision >= 0 ? liveRevision : undefined);
  const cacheStatus = frame.material?.cacheStatus ?? (usingMaterial ? (liveGround?.materialPending ? 'pending' : 'unreported') : 'inactive');
  const materialPending = usingMaterial ? !!liveGround?.materialPending || cacheStatus === 'pending' : undefined;
  const frameCpuMs = composed ? stats.frameMs.at(-1) : undefined;
  const frameGpuMs = composed ? stats.gpuMs.at(-1) : undefined;
  const timings = { ...(frameCpuMs === undefined ? {} : { frameCpuMs }), ...(frameGpuMs === undefined ? {} : { frameGpuMs }), ...frame.material?.timings };
  const groundLayer = layers.find(layer => layer.id === 'ground');
  if (groundLayer) {
    Object.assign(groundLayer.inputs, { modules: shown?.modules, materialRecipe: shown?.material, cacheStatus, materialPending, presentedRevision, presentedRequest: frame.presentedRequest, timings: frame.material?.timings });
  }
  return structuredClone({
    requested: requested &&
      recipe && {
        id: wanted?.look ?? recipe.ground.look,
        preset: wanted?.preset ?? recipe.preset,
        variant: wanted?.requestedVariant ?? recipe.ground.variant,
        effectiveVariant: wanted?.effectiveVariant ?? requested.ground.style,
        ambience: wanted?.requestedAmbience ?? recipe.effects.ambience,
        effectiveAmbience: wanted?.ambience ?? requested.composition.ambience,
        season: requested.ground.season,
        target: requested.target,
        tier: wanted?.quality.requested ?? requested.quality,
        material: wanted?.material,
        modules: wanted?.modules,
        passes: wanted?.passes,
        recipe,
      },
    presenter: presentation.presenter,
    presentedVariant: layers.length ? (usingMaterial ? (shown?.effectiveVariant ?? r?.ground.style) : r?.ground.style) : undefined,
    materialModules: shown?.modules,
    request: frame.request,
    presentedRequest: frame.presentedRequest,
    presentedRevision,
    cacheStatus,
    materialPending,
    view,
    camera: view && isTilted(view) ? 'tilted' : 'top',
    displayTier: frame.tier,
    frameCpuMs,
    frameGpuMs,
    timings,
    drape: composed && view && isTilted(view) ? stats.drape : undefined,
    layers,
    programs,
    readback: frame.readback && { owner: 'WebGL2 compositor', ...frame.readback },
  });
}
