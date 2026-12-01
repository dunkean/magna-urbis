import type { MapStyle } from '../styles';
import type { TerrainStyle } from '../terrainStyle';
import type { EmbedStyleSpec, GroundSpec, LightPresetSpec, MapDrawingSpec, MapGroundSpec, PresetSpec } from './spec';
import { ground as minimalGround, preset as minimalPreset } from './styles/minimal';
import { ground as parchmentGround, preset as parchmentPreset } from './styles/parchment';
import { ground as atlasGround, preset as atlasPreset } from './styles/atlas';
import { ground as watabouGround } from './styles/watabou';
import { ground as engravingGround } from './styles/engraving';
import { ground as cadastreGround, preset as cadastrePreset } from './styles/cadastre';
import { ground as blueprintGround } from './styles/blueprint';
import { ground as illuminatedGround } from './styles/illuminated';
import { ground as topographicGround, preset as topographicPreset } from './styles/topographic';
import { ground as whiteGround, preset as whitePreset } from './styles/white';
import { ground as nightGround } from './styles/parchment-night';
import { ground as renderGround } from './styles/render';
import { ground as render3dGround } from './styles/render3d';
import { ground as render3dBrushGround } from './styles/render3d-brush';
import { ground as renderV2Ground } from './styles/render-v2';
import { ground as renderV2SubstrateGround } from './styles/render-v2-substrate';
import { ground as renderV2MoistureGround } from './styles/render-v2-moisture';
import { ground as renderV2VegetationGround } from './styles/render-v2-vegetation';
import { ground as renderV2SnowGround } from './styles/render-v2-snow';
import { ground as parchmentRenderGround } from './styles/parchment-render';
import { ground as fantasyInkGround } from './styles/fantasy-ink';
import { ground as fantasyColorGround } from './styles/fantasy-color';
import { ground as copernicusGround } from './styles/copernicus';
import { preset as satellitePreset } from './styles/satellite';
import { preset as satellite2Preset } from './styles/satellite-2';
import { ground as paintedMapGround, preset as paintedMapPreset } from './styles/painted-map';
import { preset as illustrationPreset } from './styles/illustration';
import { preset as satelliteLightPreset } from './styles/satellite-light';
import { preset as parchmentLightPreset } from './styles/parchment-light';

// These orders are also used by the existing style selectors.
const presets = {
  minimal: minimalPreset,
  atlas: atlasPreset,
  cadastre: cadastrePreset,
  topographic: topographicPreset,
  white: whitePreset,
  satellite: satellitePreset,
  'satellite-2': satellite2Preset,
  'painted-map': paintedMapPreset,
  parchment: parchmentPreset,
  illustration: illustrationPreset,
} as const satisfies Readonly<Record<string, PresetSpec>>;

export const LIGHT_PRESETS = { 'satellite-light': satelliteLightPreset, 'parchment-light': parchmentLightPreset } as const satisfies Readonly<Record<string, LightPresetSpec & { look: keyof typeof presets }>>;

export type StyleId = keyof typeof presets;
export type PresetId = StyleId | keyof typeof LIGHT_PRESETS;

export const STYLE_SPECS: Readonly<Record<StyleId, Omit<PresetSpec, 'lightPreset'> & { lightPreset?: keyof typeof LIGHT_PRESETS }>> = presets;

export const MAP_STYLES: Readonly<Record<MapStyle, MapGroundSpec>> = {
  minimal: minimalGround,
  parchment: parchmentGround,
  atlas: atlasGround,
  watabou: watabouGround,
  engraving: engravingGround,
  cadastre: cadastreGround,
  blueprint: blueprintGround,
  illuminated: illuminatedGround,
  topographic: topographicGround,
  white: whiteGround,
  night: nightGround,
};

export const GROUND_STYLES: Readonly<Record<TerrainStyle, GroundSpec>> = {
  ...MAP_STYLES,
  render: renderGround,
  render3d: render3dGround,
  'render3d-brush': render3dBrushGround,
  'render-v2': renderV2Ground,
  'render-v2-substrate': renderV2SubstrateGround,
  'render-v2-moisture': renderV2MoistureGround,
  'render-v2-vegetation': renderV2VegetationGround,
  'render-v2-snow': renderV2SnowGround,
  'parchment-render': parchmentRenderGround,
  'painted-map': paintedMapGround,
  'fantasy-ink': fantasyInkGround,
  'fantasy-color': fantasyColorGround,
  copernicus: copernicusGround,
};

const DEFAULT_MAP_DRAWING: MapDrawingSpec = {};
export const mapDrawing = ({ name }: { name?: string }): MapDrawingSpec => (name && MAP_STYLES[name as MapStyle]?.mapDrawing) || DEFAULT_MAP_DRAWING;

export const lightPresetSpec = (id: string | undefined): Readonly<LightPresetSpec & { look: StyleId }> | undefined => (id && Object.hasOwn(LIGHT_PRESETS, id) ? LIGHT_PRESETS[id as keyof typeof LIGHT_PRESETS] : undefined);
export const basePresetSpec = (id: string | undefined) => (id && Object.hasOwn(STYLE_SPECS, id) ? STYLE_SPECS[id as StyleId] : undefined);
export const embedStyle = (id: string | null | undefined): EmbedStyleSpec | undefined => (id ? (lightPresetSpec(id) ?? basePresetSpec(id))?.embed : undefined);
