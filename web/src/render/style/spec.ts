import type { BuildingLook, RoadLook, SemanticDepth, SemanticLook, VegetationLook } from '../composition';
import type { RenderColors } from '../customColors';
import type { ResolvedDisplayQuality } from '../displayQuality';
import type { MapStyle } from '../styles';
import type { TerrainStyle, TerrainStyleDefinition } from '../terrainStyle';
import type { TextGroup, TextSettings } from '../textLayer';

/** Defaults selected by a preset. The recipe can override these choices independently. */
export interface PresetSpec {
  label: readonly [en: string, fr: string];
  flatTown?: true;
  forestWashOnly?: true;
  hideInstallations?: true;
  fixedTownRaster?: true;
  volumesWithoutPlan?: true;
  farTownSilhouette?: true;
  machineFallback?: true;
  embed?: EmbedStyleSpec;
  variants: readonly [TerrainStyle, ...TerrainStyle[]];
  contours?: boolean;
  fixedContours?: boolean;
  sparseContourOpacity?: number;
  relief?: false;
  vegetation?: VegetationLook;
  rural?: SemanticLook;
  urban?: SemanticLook;
  depth?: SemanticDepth;
  fieldsOnly?: true;
  building?: BuildingLook;
  text?: Partial<TextSettings>;
  textGroups?: readonly TextGroup[];
  roads?: RoadLook;
  water?: 'natural';
  town?: 'physical' | 'roads-only';
  blocks?: boolean;
  parcels?: boolean;
  dayOnly?: true;
  hidden?: true;
  lightPreset?: string;
}

export interface LightPresetSpec {
  look: string;
  label: readonly [en: string, fr: string];
  quality: ResolvedDisplayQuality;
  embed?: EmbedStyleSpec;
}

/** Choices made by the concrete ground variant, independently of its recipe's base look. */
export interface GroundSpec {
  definition: TerrainStyleDefinition;
  variantLabel?: readonly [en: string, fr: string];
  climateWaterTint?: number;
  groundWoods?: true;
  paperCanopy?: true;
  surveyContours?: true;
  shadedLandBackdrop?: true;
  fieldStrips?: true;
  townMaterial?: TerrainStyle;
  paintedTownBackdrop?: true;
  thinnedRiverThreads?: true;
  naturalWaterDetail?: true;
  riverInk?: RiverInkSpec;
  mapDrawing?: MapDrawingSpec;
  buildings2d?: 'flat';
  buildings3d?: 'flat';
  buildingInk?: Pick<RenderColors, 'building' | 'buildingEdge'>;
  vegetation?: 'canopy';
  suppressPhysicalLanduse?: true;
  suppressTownFills?: true;
  suppressLotEnclosures?: true;
  town?: 'roads-only';
  exportFieldOutlines?: true;
  path?: 'minimal';
  /** V2's preset for an older project whose only setting is its map palette. */
  defaultPreset?: 'atlas';
  /** Selecting the night ground sets ambience on this base look. */
  selectAsNight?: 'atlas';
}

export interface MapGroundSpec extends GroundSpec {
  definition: TerrainStyleDefinition & { id: MapStyle };
}

export type GroundChoices = Omit<GroundSpec, 'definition'>;

export interface EmbedStyleSpec {
  button: 'plan' | 'detail' | 'painted';
  progress: string;
  studio?: true;
  sharedTown?: { preset?: 'satellite-2' };
  ground?: TerrainStyle;
  preferCanvas?: true;
}

export interface MapDrawingSpec {
  terrainTint?: 'fixed' | 'twilight';
  plantInk?: 'monochrome' | 'twilight';
  labelInk?: { color: string; halo: string; haloOpacity: number };
  engravedVegetation?: true;
  fixedOverlayRaster?: true;
  cavernRock?: { color: string; minerals: 'blue' | 'none' };
  singleInkFungi?: true;
}

export interface RiverInkSpec {
  intermittent?: string;
  dry: string;
  bed: string;
  bedClimate?: false;
  ice: string;
  iceLine: string;
}
