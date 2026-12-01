import type { FrameStats } from '../cartography/contract';
import type { ResolvedAppearance } from '../appearanceRecipe';
import type { View } from '../view';
import type { ResolvedDisplayQuality } from '../displayQuality';
import { displayRecord } from '../displayReport';
import { LIVE_LAYER_ORDER, type LiveLayerName, type LiveStats } from '../live/contract';
import { liveStats } from '../live/liveStats';
import { isTilted } from '../world/camera';
import { PASSES, type PassName } from '../../v2/passes/pass';
import type { ExactFrameLayers } from '../../v2/display/exactFrame';
import type { NativeCityMapStats } from '../../v2/nativeCityMap';
import { styleStack } from './spec';

type StylePresentation =
  | { presenter: 'none' | 'previous-frame' }
  | { presenter: 'classic'; worker: boolean }
  | { presenter: 'minimal'; view: View; contours?: 'webgl2' | 'canvas2d'; cpuMs: number }
  | { presenter: 'fallback'; exact?: ExactFrameLayers }
  | { presenter: 'composed'; layers: { exact: readonly ('overlay' | 'city' | 'text')[]; furniture: boolean; groundWoods: boolean } };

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
  groundBackend?: 'webgl2' | 'webgpu' | 'cpu' | 'none';
  groundProgram?: string;
  groundDrawMs?: number;
  waterRegime?: string;
  overlay?: FrameStats;
  city?: NativeCityMapStats;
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
  state: 'drawn' | 'draped' | 'stand-in' | 'pending' | 'inactive';
  owner?: string;
  program?: string;
  inputs: Record<string, unknown>;
  passInputs?: Record<string, readonly string[]>;
  cost?: Record<string, number>;
}

const livePrograms: Readonly<Record<LiveLayerName, string>> = {
  ground: 'live/groundLayer',
  water: 'live/compositor raster quad',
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
const measured = (ms: number | undefined): LayerRow['cost'] => (ms === undefined ? undefined : { cpuMs: ms });

function layerInputs(r: ResolvedAppearance, frame: StyleReportInput): Record<LiveLayerName, Pick<LayerRow, 'inputs' | 'passInputs'>> {
  const { composition: c, ground, palette, city, cartography, vegetation } = r;
  const presentation = frame.presentation;
  const groundWoods = presentation.presenter === 'fallback' ? presentation.exact?.groundWoods : presentation.presenter === 'composed' ? presentation.layers.groundWoods : undefined;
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
      passInputs: dependencies('terrainData', 'terrainLook', 'forest', 'water'),
    },
    water: { inputs: { ...c.networks.water, lakes: ground.lakes, oxbows: ground.oxbows, palette: palette.mapStyle, regime: frame.waterRegime }, passInputs: dependencies('water', 'frame') },
    overlay: { inputs: { palette: palette.mapStyle, ...cartography, contours: ground.contours, roads: c.networks.roads, semantic: c.landuse, vegetation: c.vegetation, paperWoodsInGround: groundWoods }, passInputs: dependencies('cartography', 'semantic', 'overlays') },
    stamps: { inputs: { ...styleStack(r)?.passes.find(pass => pass.id === 'stamps')?.inputs }, passInputs: dependencies('terrainData', 'terrainLook', 'forest', 'water') },
    city: { inputs: { ...city, urbanLanduse: c.landuse.urban }, passInputs: dependencies('city', 'semantic') },
    buildings: { inputs: { ...c.buildings, palette: city.palette, style: city.buildingStyle, colorOverrides: palette.colors }, passInputs: dependencies('city') },
    trees: { inputs: { trees3d: city.trees3d, treeDistance: city.treeDistance, forest: vegetation.forestSettings, crownDetail: c.vegetation.crownDetail }, passInputs: dependencies('forest') },
    banks: { inputs: { trees3d: city.trees3d, treeDistance: city.treeDistance, water: c.networks.water }, passInputs: dependencies('water') },
    cave: { inputs: { underdark: r.underdark, cavern: c.recipe.effects.underdark } },
    text: { inputs: { ...c.text, visible: cartography.labels, palette: palette.mapStyle }, passInputs: dependencies('overlays') },
  };
}

function canvasLayer(id: LiveLayerName, frame: StyleReportInput): Pick<LayerRow, 'owner' | 'program' | 'cost'> {
  if (id === 'city') {
    const { city } = frame;
    return { owner: 'NativeCityMap on exact canvas', program: city?.renderer === 'webgl2' ? 'city/gl/shaders, composited on Canvas 2D' : 'Canvas 2D town painter', cost: city && { cpuMs: city.ms, ...(city.paintMs ? { completedPaintCpuMs: city.paintMs } : {}) } };
  }
  if (id === 'overlay') return { owner: 'CanvasRenderer on exact canvas', program: 'cartography exact tiles and Canvas 2D', cost: measured(frame.overlay?.ms) };
  if (id === 'water') return { owner: 'ExactFrame', program: 'SVG water raster on Canvas 2D' };
  return { owner: 'CanvasRenderer on exact canvas', program: 'Canvas 2D text' };
}

function groundProducer(frame: StyleReportInput, material: boolean): string {
  if (frame.material?.producer) return frame.material.producer;
  if (material) return 'Rust material tile producer';
  if (frame.groundBackend === 'webgl2') return `TerrainGl${frame.groundProgram ? ` ${frame.groundProgram}` : ''}`;
  if (frame.groundBackend === 'webgpu') return 'TerrainGpu terrain pipelines';
  return 'CPU terrain raster';
}

function composedStack(frame: StyleReportInput, inputs: ReturnType<typeof layerInputs>, stats: LiveStats): LayerRow[] {
  const presentation = frame.presentation;
  if (presentation.presenter !== 'composed') return [];
  const tilted = !!frame.view && isTilted(frame.view),
    { exact, furniture } = presentation.layers;
  const layers: LayerRow[] = LIVE_LAYER_ORDER.map(id => {
    const row = { id, ...inputs[id] };
    const state = stats.layers[id];
    if (!state || (!state.standIn && !state.drawCalls && !(id === 'ground' && state.ready))) return { ...row, state: stats.pending[id] ? 'pending' : 'inactive' };
    const { ms: cpuMs, drawCalls, triangles, bakeMs, bytes, baked, tiles, tier } = state;
    const cost = { cpuMs, drawCalls, triangles, ...(typeof bytes === 'number' ? { bytes } : {}), ...(typeof bakeMs === 'number' && bakeMs > 0 ? { bakeMs } : {}) };
    if (state.standIn) return { ...row, state: 'stand-in', owner: 'LiveCompositor', program: 'cached raster quad', cost };
    if (id === 'ground')
      return { ...row, inputs: { ...row.inputs, producer: groundProducer(frame, typeof state.presentedRevision === 'number'), baked, tiles, tileTier: tier }, state: 'drawn', owner: 'WebGL2 ground tiles', program: tilted ? 'world/terrainShader' : livePrograms.ground, cost };
    return { ...row, state: 'drawn', owner: 'WebGL2 compositor', program: livePrograms[id], cost };
  });
  if (tilted && layers[0]?.state === 'drawn' && stats.drape?.tiles) {
    const draped = (stats.drapeLayers ?? []).map((id): LayerRow => ({ id, ...inputs[id], state: 'draped', owner: 'MapDrape via ground', program: id === 'water' ? 'SVG water raster → world/terrainShader' : `${livePrograms[id]} → world/terrainShader` }));
    for (const layer of draped) {
      const index = layers.findIndex(row => row.id === layer.id);
      if (index >= 0) layers.splice(index, 1);
    }
    layers.splice(1, 0, ...draped);
  }
  for (const id of exact) {
    const index = layers.findIndex(row => row.id === id);
    if (index >= 0 && layers[index].state !== 'drawn' && layers[index].state !== 'stand-in') layers.splice(index, 1);
    layers.push({ id, ...inputs[id], state: 'drawn', ...canvasLayer(id, frame) });
  }
  const look = frame.presentedLook ?? frame.requested;
  if (furniture && look) layers.push({ id: 'furniture', state: 'drawn', owner: 'CanvasRenderer', program: 'Canvas 2D furniture', inputs: { ...look.composition.recipe.annotations, frame: look.ground.layers.frame } });
  return layers;
}

function exactStack(frame: StyleReportInput, inputs: ReturnType<typeof layerInputs>, r: ResolvedAppearance, exact: ExactFrameLayers | undefined): LayerRow[] {
  return (exact?.order ?? []).map(id => {
    if (id === 'ground') return { id, state: 'drawn', owner: groundProducer(frame, frame.material !== undefined), program: frame.groundBackend === 'cpu' ? 'terrain raster on Canvas 2D' : 'terrain material', ...inputs.ground, cost: measured(frame.groundDrawMs) };
    if (id === 'wash' || id === 'stamps') return { id: `illustration ${id}`, state: 'drawn', owner: 'ExactFrame', program: id === 'wash' ? 'Canvas 2D fantasy wash' : 'Canvas 2D fantasy stamp raster', inputs: { style: r.ground.style, ...r.vegetation.fantasy } };
    if (id === 'export ground' || id === 'rural land use') return { id, state: 'drawn', owner: 'CartographyProducts', program: 'Canvas 2D land use', ...inputs.overlay };
    if (id === 'contours') return { id, state: 'drawn', owner: 'ContourInk', program: 'Canvas 2D contour ink', ...inputs.overlay };
    return { id, state: 'drawn', ...inputs[id], ...canvasLayer(id, frame) };
  });
}

function minimalStack(r: ResolvedAppearance, contours: 'webgl2' | 'canvas2d' | undefined): LayerRow[] {
  const c = r.composition;
  const row = (id: string, inputs: LayerRow['inputs'], enabled = true, program = 'retained Canvas 2D paths'): LayerRow => (enabled ? { id, state: 'drawn', owner: 'MinimalCanvasRenderer', program, inputs } : { id, state: 'inactive', inputs });
  return [
    row('ground', { paper: r.palette.mapStyle, relief: r.ground.layers.relief }),
    row('land use', c.landuse, c.landuse.rural !== 'off'),
    row('contours', { enabled: r.ground.contours }, !!contours, contours === 'webgl2' ? 'minimalContourPainter WebGL2 strip pass' : 'retained Canvas 2D contours'),
    row('water', c.networks.water),
    row('blocks and parcels', { blocks: c.buildings.blocks, parcels: c.buildings.parcels }, c.buildings.blocks || c.buildings.parcels),
    row('roads', c.networks.roads, c.networks.roads.visible),
    row('buildings', c.buildings, c.buildings.visible),
    row('districts', { visible: c.buildings.districts }, c.buildings.districts),
    row('bridges', c.networks.roads, c.networks.roads.visible),
    row('text', c.text, c.text.visible && c.text.groups.places, 'Canvas 2D place labels'),
  ];
}

/** Read the last presentation and existing measurements. Never requests a draw or enters a renderer. */
export function styleReport(frame: StyleReportInput) {
  const { presentation, requested } = frame,
    r = frame.presentedLook ?? requested;
  const view = presentation.presenter === 'minimal' ? presentation.view : frame.view;
  const stats = liveStats();
  const composed = presentation.presenter === 'composed' && stats.active;
  const records = displayRecord();
  const inputs = r && layerInputs(r, frame);
  let layers: LayerRow[] = [];
  if (r && inputs) {
    if (composed) layers = composedStack(frame, inputs, stats);
    else if (presentation.presenter === 'fallback') layers = exactStack(frame, inputs, r, presentation.exact);
    else if (presentation.presenter === 'minimal') layers = minimalStack(r, presentation.contours);
    else if (presentation.presenter === 'classic') layers = [{ id: 'classic frame', state: 'drawn', owner: presentation.worker ? 'Canvas render worker' : 'CanvasRenderer', program: 'Canvas 2D', inputs: { palette: r.palette.mapStyle, ...r.cartography } }];
  }
  const gpu = frame.groundBackend;
  const programs = records.programs.filter(p => (gpu === 'webgl2' && p.owner === 'ground-webgl' && frame.groundProgram && (p.key === frame.groundProgram || p.key === `aux.${frame.groundProgram}`)) || (composed && p.owner === 'vector'));
  const recipe = requested?.composition.recipe;
  const wanted = styleStack(requested),
    shown = layers.length ? styleStack(r) : undefined;
  const liveGround = composed ? stats.layers.ground : undefined;
  const liveRevision = liveGround?.presentedRevision;
  const usingMaterial = frame.material !== undefined || typeof liveRevision === 'number';
  const presentedRevision = frame.material?.presentedRevision ?? (typeof liveRevision === 'number' && liveRevision >= 0 ? liveRevision : undefined);
  const cacheStatus = frame.material?.cacheStatus ?? (usingMaterial ? (liveGround?.materialPending ? 'pending' : 'unreported') : 'inactive');
  const materialPending = usingMaterial ? !!liveGround?.materialPending || cacheStatus === 'pending' : undefined;
  const frameCpuMs = composed ? stats.frameMs.at(-1) : presentation.presenter === 'minimal' ? presentation.cpuMs : undefined;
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
