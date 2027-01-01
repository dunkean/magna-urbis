import marble from './cliffs/marble_cliff_03_nor_gl_1k.jpg?url';
import sediment from './cliffs/cliff_side_nor_gl_1k.jpg?url';
import { buildingDetailFor, type ResolvedDisplayQuality } from '../displayQuality';
import { fullMipLevels } from '../gpu/allocation';
import { createTexture } from '../gpu/targets';
import { checkWorldUpload, releaseWorldTexture, type WorldTexture } from './worldTexture';

// Spare unit between the road squeeze field (5) and the sun horizon (7).
const UNIT = 6;
const SIDE = 1024;
/** A refused texture is asked again after this delay: other layers may have left their memory since. */
const RETRY_MS = 2000;

/** Optional detail. Decode outside the render loop, upload in a work slice and
 * never block the native ground if a file or the GPU budget is unavailable. */
export class CliffRelief {
  private maps?: HTMLImageElement[];
  private loaded = false;
  private texture?: WorldTexture;
  /** Loaded into the texture, or unusable: nothing is left to prepare. */
  private settled = false;
  private retryAt = 0;

  // A draw can precede the next work slice. Retire a previous level's maps
  // at either entry point, including images still waiting for decode.
  private enabled(gl: WebGL2RenderingContext, quality: ResolvedDisplayQuality): boolean {
    if (buildingDetailFor(quality) !== 'minimal') return true;
    if (this.maps || this.settled) this.reset(gl, false);
    return false;
  }

  prepare(gl: WebGL2RenderingContext, invalidate: () => void, quality: ResolvedDisplayQuality): void {
    if (!this.enabled(gl, quality)) return;
    if (this.settled || typeof Image === 'undefined') return;
    if (!this.maps) {
      const maps = (this.maps = [marble, sediment].map(url => {
        const image = new Image();
        image.src = url;
        return image;
      }));
      void Promise.all(maps.map(m => m.decode())).then(
        () => {
          if (this.maps !== maps) return;
          this.loaded = true;
          invalidate();
        },
        error => {
          if (this.maps !== maps) return;
          this.settled = true;
          this.maps = undefined;
          console.warn('Cliff relief unavailable', error);
        },
      );
      return;
    }
    if (!this.loaded || performance.now() < this.retryAt) return;
    this.retryAt = performance.now() + RETRY_MS;
    const maps = this.maps;
    if (maps.some(m => m.naturalWidth !== SIDE || m.naturalHeight !== SIDE)) {
      this.settled = true;
      this.maps = undefined;
      console.warn('Cliff relief unavailable: unexpected map size');
      return;
    }
    const made = createTexture(gl, { owner: 'world:cliffs', priority: 'optional', format: 'RGBA8', width: SIDE, height: SIDE, layers: maps.length, levels: fullMipLevels(SIDE, SIDE), filter: 'mipmap' });
    if (!made.ok) return;
    const target = gl.TEXTURE_2D_ARRAY;
    try {
      checkWorldUpload(gl, 'Cliff normals', () => {
        gl.bindTexture(target, made.handle);
        gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.REPEAT);
        maps.forEach((map, i) => gl.texSubImage3D(target, 0, 0, 0, i, SIDE, SIDE, 1, gl.RGBA, gl.UNSIGNED_BYTE, map));
        gl.generateMipmap(target);
      });
      this.texture = made;
      this.settled = true;
      this.maps = undefined;
    } catch (error) {
      releaseWorldTexture(gl, made);
      console.warn('Cliff relief upload refused', error);
    } finally {
      gl.bindTexture(target, null);
    }
    if (this.texture) invalidate();
  }

  bind(gl: WebGL2RenderingContext, location: WebGLUniformLocation | null, quality: ResolvedDisplayQuality): boolean {
    const texture = this.enabled(gl, quality) && this.texture;
    // The ground page is already a complete array on unit 0. Keep it as
    // the inactive sampler until the optional detail texture is available.
    gl.uniform1i(location, texture ? UNIT : 0);
    if (!texture) return false;
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture.handle);
    gl.activeTexture(gl.TEXTURE0);
    return true;
  }

  reset(gl: WebGL2RenderingContext, lost: boolean): void {
    if (this.texture) releaseWorldTexture(gl, this.texture, lost);
    this.texture = this.maps = undefined;
    this.settled = this.loaded = false;
    this.retryAt = 0;
  }
}
