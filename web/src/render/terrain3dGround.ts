import type { ClimateZone } from '../../../rust/bridge/terrainClimate';
import type { SeasonCalendar } from '../../../rust/bridge/terrainRenderV2Zones';
import type { TerrainLighting } from './terrainLighting';
import type { UnderdarkCavern3d } from './underdarkCavern';

export interface Terrain3dLookSettings {
  paperMap?: boolean;
  ambience?: 'day' | 'night';
  waterLook?: 'ink' | 'natural';
  waterVisible?: boolean;
  groundCover?: boolean;
  /** Underdark world: the material ground draws the cave floor, rock masses (the layer's cave mask) and cave water, no trees. */
  underdark?: boolean;
  /** Underdark: lantern glow around towns on the cave floor, x, y, radius (m) per town, up to 16. */
  townGlow?: Float32Array;
  /** Physical town clearances for mushroom placement; retained when lamps are off. */
  townSites?: Float32Array;
  /** Underdark: fungal farm lots (underdarkFarmBeds), up to 32. */
  farmBeds?: Float32Array;
  /** Cultivated mushroom clusters in the detailed building appearance. */
  craftedBeds?: boolean;
  /** Underdark 3D display: roof of the section cut, darkness, mushrooms (render/underdarkCavern.ts); defaults when absent. */
  cavern?: UnderdarkCavern3d;
}

export interface Terrain3dGroundSettings extends Terrain3dLookSettings {
  seed: number;
  climate: { temperature: number; precipitation: number };
  sourceCell: number;
  /** V2 climate zone (Render v2 styles); absent keeps the climate-only look. */
  climateZone?: ClimateZone;
  lighting: TerrainLighting;
  displacement: boolean;
  forestBrushes?: boolean;
  renderV2?: number;
  paperMap?: boolean;
  v2Season?: number;
  v2Calendar?: SeasonCalendar;
  waterVisible?: boolean;
  contours?: { step: number; color: string; opacity: number; flat: boolean };
}
