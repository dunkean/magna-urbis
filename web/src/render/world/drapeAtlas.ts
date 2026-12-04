import { createTexture } from '../gpu/targets';
import { gpuContext } from '../gpu/context';
import type { TilePyramid } from './tilePyramid';
import { checkWorldUpload, releaseWorldTexture, type WorldTexture } from './worldTexture';

interface DrapeStorage extends WorldTexture {
  layers: number;
}

/** Grow by adding a page. Charging a second complete atlas just to add one layer can strand an
 * otherwise affordable river or contour tile at the root. Only a shrink relocates live tiles. */
export class DrapeAtlas {
  private pages: DrapeStorage[] = [];
  private pageOf = new Uint16Array();
  private layerOf = new Uint16Array();
  private reader?: WebGLFramebuffer;
  submitted = false;
  layers = 0;
  bytes = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly pixels: number,
  ) {}

  get pageCount(): number {
    return this.pages.length;
  }
  page(index: number): WebGLTexture {
    return this.pages[index].handle;
  }
  location(slot: number, out: { page: number; layer: number }): boolean {
    out.page = this.pageOf[slot];
    out.layer = this.layerOf[slot];
    return true;
  }
  attach(target: WebGLFramebuffer, slot: number): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.pages[this.pageOf[slot]].handle, 0, this.layerOf[slot]);
  }
  /** `required`: the layers a tilted view needs for its own tiles (mapDrape.ts), charged even past the context's limit. */
  resize(layers: number, target: WebGLFramebuffer, pyramid: TilePyramid, required = false): boolean {
    const gl = this.gl,
      shrinking = layers < this.layers;
    if (layers === this.layers) return true;
    const next: DrapeStorage[] = [];
    const maxLayers = gpuContext(gl).limits().maxArrayLayers;
    if (maxLayers < 1 || gl.isContextLost()) return false;
    let installed = false;
    try {
      for (let remaining = shrinking ? layers : layers - this.layers; remaining > 0; remaining -= maxLayers) {
        const count = Math.min(maxLayers, remaining);
        const storage = createTexture(gl, { owner: 'drape:layers', priority: shrinking || required || !this.layers ? 'required' : 'optional', width: this.pixels, height: this.pixels, layers: count, format: 'RGBA8' });
        if (!storage.ok) {
          this.submitted ||= storage.reason === 'storage';
          return false;
        }
        next.push({ ...storage, layers: count });
        this.submitted = true;
        checkWorldUpload(gl, 'Map drape attachment', () => {
          gl.bindFramebuffer(gl.FRAMEBUFFER, target);
          gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, storage.handle, 0, count - 1);
        });
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return false;
      }
      if (!this.layers) pyramid.reset(layers);
      else if (!pyramid.resize(layers, slots => this.copy(next, slots))) return false;
      if (shrinking) this.release(false);
      const pageOf = new Uint16Array(layers),
        layerOf = new Uint16Array(layers);
      pageOf.set(this.pageOf);
      layerOf.set(this.layerOf);
      let offset = this.layers;
      for (const page of next) {
        pageOf.fill(this.pages.length, offset, offset + page.layers);
        for (let layer = 0; layer < page.layers; layer++) layerOf[offset + layer] = layer;
        offset += page.layers;
        this.pages.push(page);
        this.bytes += page.allocation.bytes;
      }
      this.pageOf = pageOf;
      this.layerOf = layerOf;
      this.layers = layers;
      installed = true;
      return true;
    } catch {
      return false;
    } finally {
      if (!installed) for (const page of next) releaseWorldTexture(gl, page);
      if (!gl.isContextLost()) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      }
    }
  }

  private copy(to: readonly DrapeStorage[], slots: readonly number[]): boolean {
    const gl = this.gl;
    this.reader ??= gl.createFramebuffer() ?? undefined;
    if (!this.reader) return false;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.reader);
    gl.activeTexture(gl.TEXTURE0);
    try {
      checkWorldUpload(gl, 'Map drape tile copy', () => {
        let slot = 0;
        for (const page of to) {
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, page.handle);
          for (let layer = 0; layer < page.layers && slot < slots.length; layer++, slot++) {
            const from = slots[slot];
            gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.pages[this.pageOf[from]].handle, 0, this.layerOf[from]);
            gl.copyTexSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, 0, 0, this.pixels, this.pixels);
          }
        }
      });
      return true;
    } finally {
      gl.framebufferTextureLayer(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, null, 0, 0);
    }
  }
  release(lost: boolean): void {
    for (const page of this.pages) releaseWorldTexture(this.gl, page, lost);
    if (this.reader && !lost) this.gl.deleteFramebuffer(this.reader);
    this.reader = undefined;
    this.pages.length = 0;
    this.pageOf = this.layerOf = new Uint16Array();
    this.layers = this.bytes = 0;
  }
}
