import type { PresetId, StyleId } from '../composition';
import type { MapStyle } from '../styles';
import type { TerrainStyle } from '../terrainStyle';
import type { GroundSpec, LightPresetSpec, MapGroundSpec, PresetSpec } from './spec';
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
import { preset as illustrationPreset } from './styles/illustration';
import { preset as satelliteLightPreset } from './styles/satellite-light';
import { preset as parchmentLightPreset } from './styles/parchment-light';

// These orders are also used by the existing style selectors.
export const STYLE_SPECS: Readonly<Record<StyleId, PresetSpec>> = {
  minimal: minimalPreset,
  atlas: atlasPreset,
  cadastre: cadastrePreset,
  topographic: topographicPreset,
  white: whitePreset,
  satellite: satellitePreset,
  'satellite-2': satellite2Preset,
  parchment: parchmentPreset,
  illustration: illustrationPreset,
};

export const LIGHT_PRESETS: Readonly<Record<Exclude<PresetId, StyleId>, LightPresetSpec>> = { 'satellite-light': satelliteLightPreset, 'parchment-light': parchmentLightPreset };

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
  'fantasy-ink': fantasyInkGround,
  'fantasy-color': fantasyColorGround,
  copernicus: copernicusGround,
};
