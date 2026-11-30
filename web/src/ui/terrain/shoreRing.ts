import { shoreRingFor, shoreRingPixels, type ShoreRingGrid, type ShoreRingPixels } from '../../../../rust/bridge/terrainForestBeach';
import type { HeightLayer } from './contract';

/** Keep the last uploaded horizon while a bake for a new light azimuth is pending. */
export class ShoreRing<Texture> {
  current?: { layer: HeightLayer; revision: number; texture: Texture; grid: ShoreRingGrid };

  constructor(
    private readonly upload: (pixels: ShoreRingPixels) => Texture,
    private readonly release: (texture: Texture) => void,
  ) {}

  update(layer: HeightLayer, azimuth: number, baked: () => void): void {
    const current = this.current;
    const grid = current?.layer === layer ? current.grid : shoreRingFor(layer);
    const pixels = shoreRingPixels(layer, grid, azimuth, baked);
    if (current?.layer === layer && current.revision === pixels.revision) return;
    this.dispose();
    this.current = { layer, revision: pixels.revision, texture: this.upload(pixels), grid };
  }

  dispose(): void {
    if (this.current) this.release(this.current.texture);
    this.current = undefined;
  }
}
