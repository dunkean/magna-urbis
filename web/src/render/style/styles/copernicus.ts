import { waterRamp } from '../../waterStyle';
import { DIAGNOSTIC_TRAITS, materialGround } from '../defaults';
import { palette } from './parchment';

export const ground = { ...materialGround('copernicus', 'Altitude · DEM', palette, DIAGNOSTIC_TRAITS, waterRamp('#237daf', '#082860')), climateWaterTint: 0 };
