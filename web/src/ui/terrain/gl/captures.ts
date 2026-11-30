/** Whole-map background and regional patches of the WebGL2 ground, at the final map look. */
import { captureFrame } from '../redraw';
import { deleteTarget, GlViewTargets, rgbaTarget, type GlTarget } from './resources';
import type { GlRedraw } from './redraw';
import type { TerrainLook } from '../contract';

export class GlCaptures {
  private target?: GlTarget;
  private patchTargets?: GlViewTargets;
  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly canvas: HTMLCanvasElement,
    private readonly redraw: GlRedraw,
  ) {}
  region(look: TerrainLook, region: { x: number; y: number; width: number }, size: number, restore?: () => void): HTMLCanvasElement {
    const gl = this.gl;
    const output = document.createElement('canvas');
    output.width = output.height = size;
    const context = output.getContext('2d');
    if (!context) throw new Error('Impossible de préparer le style 3D.');
    try {
      const request = captureFrame(look, region, size);
      if (!restore) {
        this.target = rgbaTarget(gl, size, size, this.target);
        this.redraw.draw({ ...request, framebuffer: this.target.framebuffer, targets: (this.patchTargets ??= new GlViewTargets()) });
        const rgba = new Uint8Array(size * size * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.target.framebuffer);
        gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        const image = context.createImageData(size, size);
        for (let y = 0; y < size; y++) {
          for (let x = 0; x < size; x++) {
            const to = (y * size + x) * 4,
              from = ((size - 1 - y) * size + x) * 4;
            image.data[to] = rgba[from];
            image.data[to + 1] = rgba[from + 1];
            image.data[to + 2] = rgba[from + 2];
            image.data[to + 3] = 255;
          }
        }
        context.putImageData(image, 0, 0);
      } else {
        this.redraw.draw({ ...request, framebuffer: null, targets: this.redraw.liveTargets });
        context.drawImage(this.canvas, 0, 0);
      }
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      restore?.();
    }
    return output;
  }
  dispose(): void {
    deleteTarget(this.gl, this.target);
    this.patchTargets?.dispose(this.gl);
  }
}
