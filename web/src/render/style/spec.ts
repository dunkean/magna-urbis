import type { BuildingLook, RoadLook, SemanticDepth, SemanticLook, VegetationLook } from '../composition';
import type { RenderColors } from '../customColors';
import type { ResolvedDisplayQuality } from '../displayQuality';
import type { MapStyle } from '../styles';
import type { TerrainStyle, TerrainStyleDefinition } from '../terrainStyle';
import type { TextGroup, TextSettings } from '../textLayer';

/** Defaults selected by a preset. The recipe can override these choices independently. */
export interface PresetSpec {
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
  lightPreset?: 'parchment-light' | 'satellite-light';
  /** The authored stack uses a dedicated presenter. Ordinary styles use the compositor. */
  stack?: 'minimal' | 'illustration';
}

export interface LightPresetSpec {
  look: 'parchment' | 'satellite';
  quality: ResolvedDisplayQuality;
}

/** Choices made by the concrete ground variant, independently of its recipe's base look. */
export interface GroundSpec {
  definition: TerrainStyleDefinition;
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
