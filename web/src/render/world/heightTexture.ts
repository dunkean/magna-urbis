import { contextGeneration } from '../gpu/context';
import { GpuStageError } from '../gpu/submission';
import { checkedRun, createTexture } from '../gpu/targets';
import { heightPatch, type GridRect } from '../heightPatch';
import { releaseWorldTexture, type WorldTexture } from './worldTexture';

const UPLOAD_BYTES = 1_048_576;
export function createHeightTexture(gl: WebGL2RenderingContext, side = 1): WorldTexture {
  // Half floats would introduce terraces. Spline weights can be paired when the device filters float textures.
  const texture = createTexture(gl, { owner: 'world:fields', priority: 'required', format: 'R32F', width: side, height: side, filter: gl.getExtension('OES_texture_float_linear') ? 'linear' : 'nearest' });
  if (!texture.ok) throw new GpuStageError('allocate', 'world:fields', `Could not allocate the ${side}×${side} terrain height texture (${texture.reason}).`, contextGeneration(gl), undefined, texture.code);
  return texture;
}

interface HeightGrid {
  texture: WorldTexture;
  /** Its owner's grid now: a local edit moves the texture to the edited grid. */
  data: Float32Array;
  side: number;
  users: number;
  row: number;
}
const fields = new WeakMap<WebGL2RenderingContext, WeakMap<Float32Array, HeightGrid>>();

/** Borrow only for the current draw. The terrain owns the allocation and uploads. */
export function residentHeightTexture(gl: WebGL2RenderingContext, data: Float32Array): WebGLTexture | undefined {
  const field = fields.get(gl)?.get(data);
  return field && field.row === field.side && field.texture.allocation.generation === contextGeneration(gl) ? field.texture.handle : undefined;
}

/** The tilted terrain and contour overlay acquire the same in-flight or resident grid. Each keeps its last complete grid until the replacement finishes. */
export class HeightTextureSlot {
  current?: HeightGrid;
  private loading?: HeightGrid;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  prepare(data?: Float32Array, side = 0): boolean {
    const gl = this.gl;
    if (this.loading && this.loading.data !== data) {
      this.drop(this.loading);
      this.loading = undefined;
    }
    if (this.current?.data === data) return true;
    const edit = !this.loading && this.current ? heightPatch(this.current.data, data) : undefined;
    if (edit && data && !fields.get(gl)?.has(data)) {
      this.patch(this.current!, data, edit);
      return true;
    }
    if (data) {
      let grids = fields.get(gl);
      if (!grids) fields.set(gl, (grids = new WeakMap()));
      let field = this.loading;
      if (!field) {
        field = grids.get(data);
        if (!field || field.texture.allocation.generation !== contextGeneration(gl)) {
          field = { texture: createHeightTexture(gl, side), data, side, users: 0, row: 0 };
          grids.set(data, field);
        }
        field.users++;
        this.loading = field;
      }
      if (field.row < side) {
        const row = field.row,
          count = Math.min(side - row, Math.max(1, Math.floor(UPLOAD_BYTES / (side * data.BYTES_PER_ELEMENT))));
        try {
          const code = checkedRun(gl, () => {
            gl.bindTexture(gl.TEXTURE_2D, field.texture.handle);
            gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
            gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
            gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
            gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, side, count, gl.RED, gl.FLOAT, data, row * side);
          });
          if (code !== gl.NO_ERROR) throw new GpuStageError('upload', 'world:fields', 'Could not upload the terrain height grid.', contextGeneration(gl), undefined, code);
        } catch (error) {
          this.loading = undefined;
          this.drop(field);
          throw error;
        } finally {
          gl.bindTexture(gl.TEXTURE_2D, null);
        }
        field.row += count;
        if (field.row < side) return false;
      }
    }
    if (this.current) this.drop(this.current);
    this.current = this.loading;
    this.loading = undefined;
    return true;
  }

  /** Every slot that holds the grid follows it: they all draw the same map. */
  private patch(grid: HeightGrid, data: Float32Array, { x0, y0, x1, y1 }: GridRect): void {
    const gl = this.gl,
      grids = fields.get(gl);
    try {
      const code = checkedRun(gl, () => {
        gl.bindTexture(gl.TEXTURE_2D, grid.texture.handle);
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.pixelStorei(gl.UNPACK_ROW_LENGTH, grid.side);
        gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
        gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1, gl.RED, gl.FLOAT, data, y0 * grid.side + x0);
      });
      if (code !== gl.NO_ERROR) throw new GpuStageError('upload', 'world:fields', 'Could not update the terrain height grid.', contextGeneration(gl), undefined, code);
    } finally {
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    if (grids?.get(grid.data) === grid) grids.delete(grid.data);
    grid.data = data;
    grids?.set(data, grid);
  }

  private drop(grid: HeightGrid, lost = this.gl.isContextLost()): void {
    if (--grid.users > 0) return;
    const grids = fields.get(this.gl);
    if (grids?.get(grid.data) === grid) grids.delete(grid.data);
    releaseWorldTexture(this.gl, grid.texture, lost);
  }

  dispose(lost = this.gl.isContextLost()): void {
    if (this.loading) this.drop(this.loading, lost);
    if (this.current) this.drop(this.current, lost);
    this.current = this.loading = undefined;
  }
}
