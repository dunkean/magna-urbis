import { waterRamp } from '../../waterStyle';
import { DIAGNOSTIC_TRAITS, materialGround } from '../defaults';
import { palette } from './parchment';

export const elevationRamp = [
  [0, '#002060'],
  [0.2, '#00a046'],
  [0.4, '#ffe600'],
  [0.6, '#eb2314'],
  [0.8, '#808080'],
  [1, '#ffffff'],
] as const;

export const ground = { ...materialGround('copernicus', 'Altitude · DEM', palette, DIAGNOSTIC_TRAITS, waterRamp('#237daf', '#082860')), climateWaterTint: 0 };
