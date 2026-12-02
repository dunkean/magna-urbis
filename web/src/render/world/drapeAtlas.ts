import { createTexture } from '../gpu/targets';
import type { TilePyramid } from './tilePyramid';
import { checkWorldUpload, releaseWorldTexture, type WorldTexture } from './worldTexture';

interface DrapeStorage extends WorldTexture {
  layers: number;
}

/** One texture stays bound for the terrain draw. The smaller replacement holds the last presented tiles before
 * the larger texture can be released. */
export class DrapeAtlas {
  current?: DrapeStorage;
  submitted = false;
  private reserve?: DrapeStorage;
  private reader?: WebGLFramebuffer;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly pixels: number,
    private readonly coarseLayers: number,
  ) {}

  get bytes(): number {
    return (this.current?.allocation.bytes ?? 0) + (this.reserve?.allocation.bytes ?? 0);
  }

  resize(layers: number, target: WebGLFramebuffer, pyramid: TilePyramid): boolean {
    const gl = this.gl;
    const previous = this.current;
    const reserve = layers === this.coarseLayers ? this.reserve : undefined;
    let next = reserve;
    try {
      if (!next) {
        const priority = layers === this.coarseLayers || (previous && layers < previous.layers) ? 'required' : 'optional';
        const storage = createTexture(gl, { owner: 'drape:layers', priority, width: this.pixels, height: this.pixels, layers, format: 'RGBA8' });
        if (!storage.ok) {
          this.submitted ||= storage.reason === 'storage';
          return false;
        }
        this.submitted = true;
        next = { ...storage, layers };
        checkWorldUpload(gl, 'Map drape attachment', () => {
          gl.bindFramebuffer(gl.FRAMEBUFFER, target);
          gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, storage.handle, 0, layers - 1);
        });
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return false;
      }
      if (previous && !pyramid.resize(layers, slots => this.copy(previous, next!, slots))) return false;
      if (!previous) pyramid.reset(layers);
      if (reserve) this.reserve = undefined;
      else if (previous?.layers === this.coarseLayers) this.reserve = previous;
      else if (previous) releaseWorldTexture(gl, previous);
      this.current = next;
      return true;
    } catch {
      return false;
    } finally {
      if (next && next !== this.current && !reserve) releaseWorldTexture(gl, next);
      if (next && !gl.isContextLost()) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      }
    }
  }

  private copy(from: DrapeStorage, to: DrapeStorage, slots: readonly number[]): boolean {
    const gl = this.gl;
    if (!slots.some(slot => slot >= 0)) return true;
    this.reader ??= gl.createFramebuffer() ?? undefined;
    if (!this.reader) return false;
    this.submitted = true;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.reader);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, to.handle);
    try {
      checkWorldUpload(gl, 'Map drape tile copy', () => {
        for (let slot = 0; slot < slots.length; slot++) {
          if (slots[slot] < 0) continue;
          gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, from.handle, 0, slots[slot]);
          gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, slot, 0, 0, this.pixels, this.pixels);
        }
      });
      return true;
    } finally {
      gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0);
    }
  }

  release(lost: boolean): void {
    if (this.current) releaseWorldTexture(this.gl, this.current, lost);
    if (this.reserve) releaseWorldTexture(this.gl, this.reserve, lost);
    if (this.reader && !lost) this.gl.deleteFramebuffer(this.reader);
    this.current = this.reserve = this.reader = undefined;
  }
}
