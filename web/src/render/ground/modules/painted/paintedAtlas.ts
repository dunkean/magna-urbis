import crowns from '../../../assets/vegetation/painted-crowns.png?inline';
import type { GroundTextureData } from '../../module';
import { vegetationCrownTexture } from '../vegetationAtlas';

let atlas: Promise<GroundTextureData> | undefined;

/** Levels from 4 to 64 px. R stores coverage-weighted shade, G ink coverage and A total coverage. */
export function loadPaintedAtlas(): Promise<GroundTextureData> {
  return (atlas ??= Promise.resolve().then(() => vegetationCrownTexture('uPaintedAtlas', crowns, 4)));
}
