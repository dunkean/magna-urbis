/** Roof grain texture owned by buildingsLayer. Paints, then uploads one material family per work slice and releases its GPU resource. */
import { COVER_GRAINS, COVER_GRAIN_LEVELS, COVER_GRAIN_TILE, coverGrainTiles, type CoverGrain, type SnowCover } from '../buildingMaterials';

/** The top view's roof grain tiles as one texture (COVER_GRAIN_GLSL): a layer per family of COVER_GRAINS, their halved
 * copies as its mips, premultiplied. One family is painted in a work slice and sent in the next (a few milliseconds each); an unfilled layer is transparent, so a roof shows no marks until its family is there. */
export class CoverGrainTexture {
  texture?: WebGLTexture;
  private filled = 0;
  /** The tiles of the next family are painted. */
  private painted = false;
  private readonly families: readonly (CoverGrain | SnowCover)[];
  constructor(
    private readonly gl: WebGL2RenderingContext,
    snow = false,
  ) {
    this.families = snow ? [...COVER_GRAINS, 'snow', 'snowShade'] : COVER_GRAINS;
  }
  /** Fills the next family; true once every family is in. */
  step(noteSubmission?: () => void): boolean {
    const gl = this.gl;
    if (this.filled >= this.families.length) return true;
    const tiles = coverGrainTiles(this.families[this.filled]);
    if (!this.painted) {
      this.painted = true;
      return false;
    }
    this.painted = false;
    if (!this.texture) {
      this.texture = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture);
      noteSubmission?.();
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, COVER_GRAIN_LEVELS, gl.RGBA8, COVER_GRAIN_TILE, COVER_GRAIN_TILE, this.families.length);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.REPEAT);
    } else gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.texture);
    if (tiles?.length) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      noteSubmission?.();
      for (let level = 0; level < Math.min(tiles.length, COVER_GRAIN_LEVELS); level++) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, level, 0, 0, this.filled, tiles[level].width, tiles[level].height, 1, gl.RGBA, gl.UNSIGNED_BYTE, tiles[level]);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    this.filled++;
    return this.filled >= this.families.length;
  }
  /** The context was lost: the handle is dead. */
  lost(): void {
    this.texture = undefined;
    this.filled = 0;
    this.painted = false;
  }
  dispose(): void {
    if (this.texture) this.gl.deleteTexture(this.texture);
    this.lost();
  }
}
