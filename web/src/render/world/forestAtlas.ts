import { gpuContext } from '../gpu/context';
import crowns from './forest/crowns.webp?url';
import ultra from './forest/crowns-ultra.webp?url';
import detail from './forest/crowns-detail.webp?url';
import compact from './forest/crowns-compact.webp?url';
import small from './forest/crowns-small.webp?url';
import { fullMipLevels, shapeBytes } from '../gpu/allocation';
import { createTexture } from '../gpu/targets';
import { checkWorldUpload, releaseWorldTexture, type WorldTexture } from './worldTexture';

function storage(width: number, height: number) {
  return { format: 'RGBA8' as const, width, height, levels: fullMipLevels(width, height) };
}
function sheet(url: string, side: 512 | 256 | 128 | 64) {
  const width = 14 * side, height = 9 * side;
  // Visible Extra trees retain the 2.625 MiB sheet even if ground pages fill the ledger.
  const priority: 'required' | 'optional' = side === 64 ? 'required' : 'optional';
  return { url, side, width, height, priority, bytes: shapeBytes(storage(width, height)) };
}
const sheets = [sheet(crowns, 256), sheet(compact, 128), sheet(small, 64)];
const large = sheet(ultra, 512), reduced = sheet(detail, 256);
const ultraSheets = [large, reduced, ...sheets];
type Sheet = (typeof sheets)[number];
interface Request {
  high: boolean;
  sheet: Sheet;
  image?: HTMLImageElement;
}
const fits = (sheet: Sheet, room: number): boolean => sheet.priority === 'required' || sheet.bytes <= room;
const UNIT = 1;

/** Keep the old shader until a complete sheet is resident. Only work slices start
 * decodes and uploads. No timer or invalidation loop while waiting for room. */
export class ForestAtlas {
  private request?: Request;
  private texture?: WorldTexture;
  private resident?: Sheet;
  private selectedUltra = false;
  // A refused upload waits for more headroom. Broken files wait for reset.
  private readonly refusedAt = new Map<Sheet, number>();

  get side(): 0 | Sheet['side'] {
    return this.resident?.side ?? 0;
  }

  get detailed(): boolean {
    return this.resident === large || this.resident === reduced;
  }

  prepare(gl: WebGL2RenderingContext, invalidate: () => void, high = false): void {
    if (typeof Image === 'undefined' || gl.isContextLost()) return;
    if (this.request && this.request.high !== high) this.request = undefined;
    if (this.texture && high === this.selectedUltra) return;
    const gpu = gpuContext(gl);
    const room = gpu.ledger.available();
    // With a full map cache both models can share the same 256-pixel
    // storage. Replace the pixels only once the other artwork is ready.
    const reuse = (s: Sheet) => s.side === this.side && s !== this.resident;
    if (this.request) {
      const { sheet, image } = this.request;
      if (!image) return;
      this.request = undefined;
      // Ground pages can take the room between decode and upload.
      if (fits(sheet, room) || reuse(sheet)) {
        const made = upload(gl, image, sheet, reuse(sheet) ? this.texture : undefined);
        if (made) {
          // A change of model must not flash the fallback meshes while decoding.
          if (this.texture && made !== this.texture) releaseWorldTexture(gl, this.texture, false);
          this.texture = made;
          this.resident = sheet;
          this.selectedUltra = high;
          invalidate();
          return;
        }
        if (gl.isContextLost()) return;
        // A failed required allocation below budget needs real room for the sheet
        // before retrying. Tiny releases by other layers must not restart decoding.
        this.refusedAt.set(sheet, Math.max(room, sheet.bytes - 1));
      }
    }
    const next = (high ? ultraSheets : sheets).find(s => (fits(s, room) || reuse(s)) && room > (this.refusedAt.get(s) ?? -1) && s.width <= gpu.limits().maxTextureSize);
    if (!next) return;
    if (high && this.texture && next !== large && next !== reduced) return;
    this.request = { sheet: next, high };
    void this.decode(this.request, invalidate);
  }

  private async decode(request: Request, invalidate: () => void): Promise<void> {
    const { sheet } = request;
    try {
      const image = new Image();
      image.decoding = 'async';
      image.src = sheet.url;
      await image.decode();
      if (this.request !== request) return;
      if (image.naturalWidth === sheet.width && image.naturalHeight === sheet.height) request.image = image;
    } catch {
      if (this.request !== request) return;
    }
    if (!request.image) {
      this.refusedAt.set(sheet, Infinity);
      this.request = undefined;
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
    this.request = this.texture = undefined;
    this.resident = undefined;
    this.selectedUltra = false;
    this.refusedAt.clear();
  }
}

function upload(gl: WebGL2RenderingContext, image: HTMLImageElement, sheet: Sheet, reuse?: WorldTexture): WorldTexture | undefined {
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
    const made = reuse ?? createTexture(gl, {
      owner: 'world:forest-atlas', priority: sheet.priority, ...storage(sheet.width, sheet.height), filter: 'mipmap',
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
    if (texture && texture !== reuse) releaseWorldTexture(gl, texture);
    return;
  } finally {
    names.forEach((name, i) => gl.pixelStorei(name, saved[i]));
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, unpack);
    gl.bindTexture(gl.TEXTURE_2D, previous);
    gl.activeTexture(active);
  }
}
