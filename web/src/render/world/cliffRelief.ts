import marble from './cliffs/marble_cliff_03_nor_gl_1k.jpg?url';
import sediment from './cliffs/cliff_side_nor_gl_1k.jpg?url';
import { buildingDetailFor, type ResolvedDisplayQuality } from '../displayQuality';
import { fullMipLevels } from '../gpu/allocation';
import { createTexture } from '../gpu/targets';
import { checkWorldUpload, releaseWorldTexture, type WorldTexture } from './worldTexture';

// Spare unit between the road squeeze field (5) and the sun horizon (7).
const UNIT = 6;
const SIDE = 1024;

/** Optional detail. Decode outside the render loop, upload in a work slice and
 * never block the native ground if a file or the GPU budget is unavailable. */
export class CliffRelief {
  private maps?: HTMLImageElement[];
  private loaded = false;
  private texture?: WorldTexture;
  private attempted = false;

  // A draw can precede the next work slice. Retire a previous level's maps
  // at either entry point, including images still waiting for decode.
  private enabled(gl: WebGL2RenderingContext, quality: ResolvedDisplayQuality): boolean {
    if (buildingDetailFor(quality) !== 'minimal') return true;
    if (this.maps || this.attempted) this.reset(gl, false);
    return false;
  }

  prepare(gl: WebGL2RenderingContext, invalidate: () => void, quality: ResolvedDisplayQuality): void {
    if (!this.enabled(gl, quality)) return;
    if (this.attempted || typeof Image === 'undefined') return;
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
        () => {
          if (this.maps === maps) {
            this.attempted = true;
            this.maps = undefined;
          }
        },
      );
      return;
    }
    if (!this.loaded) return;
    this.attempted = true;
    const maps = this.maps;
    this.maps = undefined;
    if (maps.some(m => m.naturalWidth !== SIDE || m.naturalHeight !== SIDE)) return;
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
    } catch {
      releaseWorldTexture(gl, made);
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
    this.attempted = this.loaded = false;
  }
}
