import { ambienceLook } from './style/ambience';
import type { RenderColors } from './customColors';
import { houseMaterialColor, type HouseMaterialCatalogue } from '../../../rust/bridge/houseRender';
import type { MaterialSlots } from '../../../rust/bridge/housesContract';
import type { ArchitectureFunction } from '../../../rust/bridge/urbanArchitecture';
import { nightRoof } from './cityNight';
import type { GroundSnowSettings } from './seasonPalette';
import { craftedMode, type RoofMode } from './roofMode';
import type { CityPaletteLook } from './style/cityPalette';
import type { CityPalette } from './city/model/contract';
import type { HouseWearChoice } from './houseWear';

/** `silhouette`: flat occupied footprints with optional uniform ink; no relief or shadows. */
export type UrbanBuildingStyle = 'geometric' | 'cartographic' | 'silhouette';
export type UrbanBuildingDiagnostic = 'none' | 'uses' | 'height' | 'access';
export interface UrbanBuildingAppearance {
  /** Volume looks have continuous roof and wall paint without cartographic outlines. */
  smoothRoofs?: boolean;
  roof?: RoofMode;
  /** How worn the houses are (houseWear.ts); from their own lives without one. */
  wear?: HouseWearChoice;
  /** Ink along the roof edges and pans (the painted outline look), at any detail level. */
  edges?: boolean;
  ambience?: 'day' | 'night';
  /** Underdark: the culture colours under the cave light (caveRoof), no night ink. */ cave?: boolean;
  /** Lamp visibility is independent of the cave's permanent darkness. */ lightsOn?: boolean;
  nightInk?: boolean;
  colors?: RenderColors;
  stoneWall?: CityPaletteLook['stoneWall'];
  /** The style's cast house shadows by day (PresetSpec.houseShadows); the volumes fall back to the palette's. */
  houseShadows?: CityPaletteLook['houseShadows'];
  style: UrbanBuildingStyle;
  diagnostic: UrbanBuildingDiagnostic;
  /** The town palette: its roof snow grade (cityBuildingPalette.ts roofSnowGrade). */ palette?: CityPalette;
  /** Physical satellite ground driving roof snow, including season cache invalidation. */ roofSnow?: GroundSnowSettings;
  /** Textured materials (3D): PBR roofs and walls by cover / wall id. */ textured?: boolean;
}
/** Geometry, picking and the surface atlas use the same set of visible detailed houses. */
export const showsCraftedHouses = (appearance: UrbanBuildingAppearance | undefined): boolean => !!appearance && craftedMode(appearance.roof) && appearance.diagnostic === 'none' && appearance.style !== 'silhouette';
export const buildingColors = (colors: RenderColors | undefined, ambience?: 'day' | 'night'): RenderColors | undefined => {
  const ink = ambienceLook(ambience).buildingInk;
  return ink ? { ...ink, ...colors } : colors;
};
export interface BuildingPaint {
  wall: string;
  roof: string;
  edge: string;
  courtyard: string;
}
export const URBAN_FUNCTION_LABELS: Record<ArchitectureFunction, string> = { domestic: 'Habitat', mixed: 'Habitat et boutique', workshop: 'Atelier', warehouse: 'Entrepôt', collective: 'Établissement collectif', open_space: 'Espace ouvert' };
const useColors: Record<ArchitectureFunction, string> = { domestic: '#cbaa77', mixed: '#d5ad5d', workshop: '#bb8367', warehouse: '#9899a1', collective: '#a99abc', open_space: '#a3b77e' };
export function urbanFunctionColor(fn: string): string {
  if (fn === 'refusal') return '#bb4541';
  return useColors[fn as ArchitectureFunction] ?? (['market', 'common'].includes(fn) ? useColors.open_space : '#b8b8ac');
}

/** Appearance only. Native material references and physical heights stay in the scene. */
export function buildingPaint(materials: MaterialSlots | undefined, fn: ArchitectureFunction, height: number, appearance: UrbanBuildingAppearance, materialId?: string, catalogue: HouseMaterialCatalogue = { materials: [] }): BuildingPaint {
  let wall = houseMaterialColor(catalogue, materialId ?? (materials?.coating || materials?.infill || materials?.frame || ''));
  let roof = houseMaterialColor(catalogue, materialId ?? materials?.cladding ?? '');
  if (appearance.diagnostic === 'uses') wall = roof = useColors[fn];
  if (appearance.diagnostic === 'height') {
    const t = Math.max(0, Math.min(1, height / 24));
    wall = roof = `rgb(${Math.round(112 + 100 * t)},${Math.round(175 - 82 * t)},${Math.round(188 - 53 * t)})`;
  }
  if (appearance.diagnostic === 'none') {
    if (appearance.style === 'geometric') {
      wall = '#b2aa97';
      roof = '#847b69';
    }
    if (ambienceLook(appearance.ambience).moonlight) {
      wall = nightRoof(wall, appearance.nightInk);
      roof = nightRoof(roof, appearance.nightInk);
    }
    roof = appearance.colors?.building ?? roof;
  }
  return { wall, roof, edge: appearance.colors?.buildingEdge ?? '#393a31', courtyard: '#f4efdf' };
}
