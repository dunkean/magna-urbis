import type { GroundTextureData } from '../../module';
import { vegetationCrownTexture } from '../vegetationAtlas';

/** Levels from 4 to 64 px. R stores coverage-weighted shade, G ink coverage and A total coverage. */
export function loadPaintedAtlas(art: 'painted' | 'inked' = 'painted'): Promise<GroundTextureData> {
  return Promise.resolve().then(() => vegetationCrownTexture('uPaintedAtlas', art));
}
