/** Whole-map background and regional patches of the WebGPU ground. Captures wait for the final pipeline. */
import { captureFrame } from '../redraw';
import type { GpuShared } from './device';
import type { GpuRedraw } from './redraw';
import { GpuViewTargets, type Surface } from './resources';
import type { TerrainLook } from '../contract';

export class GpuCaptures {
  private captureSurface?: Surface;
  private patchTargets?: GpuViewTargets;
  constructor(
    private readonly gpu: GpuShared,
    private readonly redraw: GpuRedraw,
  ) {}
  private surface(): Surface {
    if (!this.captureSurface) {
      const canvas = document.createElement('canvas'),
        context = canvas.getContext('webgpu');
      if (!context) throw new Error('Impossible de préparer la capture WebGPU.');
      context.configure({ device: this.gpu.device, format: this.gpu.canvasFormat, alphaMode: 'opaque' });
      this.captureSurface = { canvas, context, opaque: true };
    }
    return this.captureSurface;
  }
  region(look: TerrainLook, region: { x: number; y: number; width: number }, size: number, restore?: () => void): HTMLCanvasElement {
    const output = document.createElement('canvas');
    output.width = output.height = size;
    const context = output.getContext('2d');
    if (!context) throw new Error('Impossible de préparer le style 3D.');
    try {
      const surface = this.surface();
      this.redraw.draw({ ...captureFrame(look, region, size), surface, offscreen: true, targets: restore ? this.redraw.liveTargets : (this.patchTargets ??= new GpuViewTargets()), wait: true });
      context.drawImage(surface.canvas, 0, 0);
    } finally {
      restore?.();
    }
    return output;
  }
  dispose(): void {
    this.captureSurface?.context.unconfigure();
    this.patchTargets?.dispose();
  }
}
