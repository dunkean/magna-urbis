import { gpuContext } from '../gpu/context';
import crowns from './forest/crowns.webp?url';
import compact from './forest/crowns-compact.webp?url';
import { fullMipLevels, shapeBytes } from '../gpu/allocation';
import { createTexture } from '../gpu/targets';
import { checkWorldUpload, releaseWorldTexture, type WorldTexture } from './worldTexture';

const WIDTH = 13 * 256, HEIGHT = 6 * 256;
function storage(width: number, height: number) {
  return { format: 'RGBA8' as const, width, height, levels: fullMipLevels(width, height) };
}
const fullBytes = shapeBytes(storage(WIDTH, HEIGHT));
const UNIT = 1;

/** The crown sheet is optional. Only work slices start the decode and upload its result.
 * A failure leaves the existing tree shader in charge until the next reset. */
export class ForestAtlas {
  private request?: object;
  private decoded?: HTMLImageElement;
  private texture?: WorldTexture;

  prepare(gl: WebGL2RenderingContext, invalidate: () => void): void {
    if (!this.request) {
      if (typeof Image === 'undefined' || gl.isContextLost()) return;
      this.request = {};
      void this.decode(this.request, invalidate, gpuContext(gl).ledger.fits(fullBytes) ? 1 : 2);
      return;
    }
    if (!this.decoded || gl.isContextLost()) return;
    const image = this.decoded;
    this.decoded = undefined;
    // The ground can claim room while the full sheet is decoding. Fall
    // back once, keeping the previous renderer until the upload succeeds.
    if (image.naturalWidth === WIDTH && !gpuContext(gl).ledger.fits(fullBytes)) {
      void this.decode(this.request, invalidate, 2);
      return;
    }
    this.texture = upload(gl, image);
    if (this.texture) invalidate();
  }

  private async decode(request: object, invalidate: () => void, divisor: number): Promise<void> {
    try {
      const image = new Image();
      image.decoding = 'async';
      image.src = divisor === 1 ? crowns : compact;
      await image.decode();
      if (this.request !== request || image.naturalWidth !== WIDTH / divisor || image.naturalHeight !== HEIGHT / divisor) return;
      this.decoded = image;
    } catch {
      return;
    }
    invalidate();
  }

  bind(gl: WebGL2RenderingContext, location: WebGLUniformLocation | null): boolean {
    // Even the inactive branch must not inherit another pass's integer texture on unit zero.
    gl.uniform1i(location, UNIT);
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.texture?.handle ?? null);
    gl.activeTexture(gl.TEXTURE0);
    return !!this.texture;
  }

  reset(gl: WebGL2RenderingContext, lost: boolean): void {
    if (this.texture) releaseWorldTexture(gl, this.texture, lost);
    this.request = this.decoded = this.texture = undefined;
  }
}

function upload(gl: WebGL2RenderingContext, image: HTMLImageElement): WorldTexture | undefined {
  // createTexture uses unit zero. Save state only on this one upload, never per draw.
  const active = gl.getParameter(gl.ACTIVE_TEXTURE);
  gl.activeTexture(gl.TEXTURE0);
  const previous = gl.getParameter(gl.TEXTURE_BINDING_2D);
  const unpack = gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING);
  const names = [gl.UNPACK_FLIP_Y_WEBGL, gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, gl.UNPACK_COLORSPACE_CONVERSION_WEBGL,
    gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS];
  const saved = names.map(name => Number(gl.getParameter(name)));
  let texture: WorldTexture | undefined;
  try {
    const made = createTexture(gl, {
      owner: 'world:forest-atlas', priority: 'optional', ...storage(image.naturalWidth, image.naturalHeight), filter: 'mipmap',
    });
    if (!made.ok) return;
    texture = made;
    checkWorldUpload(gl, 'Forest crowns', () => {
      gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
      for (const name of names) gl.pixelStorei(name, name === gl.UNPACK_COLORSPACE_CONVERSION_WEBGL ? gl.NONE : 0);
      // Weight every mip by coverage. The fragment shader divides by the
      // filtered alpha so transparent texels cannot darken fine branches.
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
      gl.bindTexture(gl.TEXTURE_2D, made.handle);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
    });
    return made;
  } catch {
    if (texture) releaseWorldTexture(gl, texture);
    return;
  } finally {
    names.forEach((name, i) => gl.pixelStorei(name, saved[i]));
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, unpack);
    gl.bindTexture(gl.TEXTURE_2D, previous);
    gl.activeTexture(active);
  }
}
