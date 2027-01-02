import { gpuContext } from '../gpu/context';
import { fullMipLevels, shapeBytes } from '../gpu/allocation';
import { createTexture } from '../gpu/targets';
import { CLIMATE_ZONES } from '../../../../rust/bridge/terrainClimate';
import { speciesRows, zoneSpecies } from '../vegetation/species';
import { checkWorldUpload, keepingUploadState, releaseWorldTexture, type WorldTexture } from './worldTexture';

function storage(width: number, height: number) {
  return { format: 'RGBA8' as const, width, height, levels: fullMipLevels(width, height) };
}
/** One strip of 14 pictures per species, at three sizes (scripts/bake_forest_species.mjs). */
const strips = import.meta.glob<string>('./forest/species/*.webp', { eager: true, query: '?url', import: 'default' });
const SUFFIX = { 256: '', 128: '-compact', 64: '-small' } as const;
/** The pictures of the trees of one climate zone, a row per species. */
function sheet(zone: number, side: 256 | 128 | 64) {
  const names = zoneSpecies(CLIMATE_ZONES[zone]),
    width = 14 * side,
    height = names.length * side;
  return { urls: names.map(name => strips[`./forest/species/${name}${SUFFIX[side]}.webp`]), side, width, height, bytes: shapeBytes(storage(width, height)) };
}
type Sheet = ReturnType<typeof sheet>;
interface Request {
  sheet: Sheet;
  images?: HTMLImageElement[];
}
/** Ground pages fill the ledger to its limit, then give pages back when something else needs them: the trees of a town found no room
 * and kept the smallest sheet. A sheet may always take this share of the whole (42 of 1536 MiB for the largest), and the smallest any. */
const SHARE = 1 / 32;
const owed = (sheet: Sheet, limit: number): boolean => sheet.side === 64 || sheet.bytes <= SHARE * limit;
const UNIT = 1;

/** Keep the old shader until a complete sheet is resident. Only work slices start
 * decodes and uploads. No timer or invalidation loop while waiting for room. */
export class ForestAtlas {
  private sheets: Sheet[] = [];
  private rows = new Float32Array(0);
  private zone = -1;
  private request?: Request;
  private texture?: WorldTexture;
  private resident: 0 | Sheet['side'] = 0;
  // A refused upload waits for more headroom. Broken files wait for reset.
  private readonly refusedAt = new Map<Sheet, number>();

  get side(): 0 | 64 | 128 | 256 {
    return this.resident;
  }

  /** `zone`: index of CLIMATE_ZONES. Another zone has other trees: the sheet of the last one is given back first. */
  prepare(gl: WebGL2RenderingContext, zone: number, invalidate: () => void): void {
    if (this.zone !== zone) {
      this.reset(gl, false);
      this.zone = zone;
      this.sheets = ([256, 128, 64] as const).map(side => sheet(zone, side));
      this.rows = Float32Array.from(speciesRows(CLIMATE_ZONES[zone]));
    }
    if (this.texture || typeof Image === 'undefined' || gl.isContextLost()) return;
    const gpu = gpuContext(gl);
    const room = gpu.ledger.available(),
      fits = (sheet: Sheet): boolean => owed(sheet, gpu.ledger.limit) || sheet.bytes <= room;
    if (this.request) {
      const { sheet, images } = this.request;
      if (!images) return;
      this.request = undefined;
      // Ground pages can take the room between decode and upload.
      if (fits(sheet)) {
        this.texture = upload(gl, images, sheet, owed(sheet, gpu.ledger.limit));
        if (this.texture) {
          this.resident = sheet.side;
          invalidate();
          return;
        }
        if (gl.isContextLost()) return;
        // A failed required allocation below budget needs real room for the sheet
        // before retrying. Tiny releases by other layers must not restart decoding.
        this.refusedAt.set(sheet, Math.max(room, sheet.bytes - 1));
      }
    }
    const next = this.sheets.find(s => fits(s) && room > (this.refusedAt.get(s) ?? -1) && s.width <= gpu.limits().maxTextureSize);
    if (!next) return;
    this.request = { sheet: next };
    void this.decode(this.request, invalidate);
  }

  private async decode(request: Request, invalidate: () => void): Promise<void> {
    const { sheet } = request;
    try {
      const images = await Promise.all(
        sheet.urls.map(async url => {
          const image = new Image();
          image.decoding = 'async';
          image.src = url;
          await image.decode();
          return image;
        }),
      );
      if (this.request !== request) return;
      if (images.every(image => image.naturalWidth === sheet.width && image.naturalHeight === sheet.side)) request.images = images;
    } catch {
      if (this.request !== request) return;
    }
    if (!request.images) {
      this.refusedAt.set(sheet, Infinity);
      this.request = undefined;
    }
    invalidate();
  }

  bind(gl: WebGL2RenderingContext, location: WebGLUniformLocation | null, rows: WebGLUniformLocation | null): boolean {
    if (this.rows.length) gl.uniform1fv(rows, this.rows);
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
    this.resident = 0;
    this.zone = -1;
    this.refusedAt.clear();
  }
}

/** Save state only on this one upload, never per draw. */
const upload = (gl: WebGL2RenderingContext, images: HTMLImageElement[], sheet: Sheet, required: boolean): WorldTexture | undefined =>
  keepingUploadState(gl, () => {
    const made = createTexture(gl, { owner: 'world:forest-atlas', priority: required ? 'required' : 'optional', ...storage(sheet.width, sheet.height), filter: 'mipmap' });
    if (!made.ok) return;
    try {
      checkWorldUpload(gl, 'Forest crowns', () => {
        // Weight every mip by coverage. The fragment shader divides by the
        // filtered alpha so transparent texels cannot darken fine branches.
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
        gl.bindTexture(gl.TEXTURE_2D, made.handle);
        images.forEach((image, row) => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row * sheet.side, gl.RGBA, gl.UNSIGNED_BYTE, image));
        gl.generateMipmap(gl.TEXTURE_2D);
      });
      return made;
    } catch {
      releaseWorldTexture(gl, made);
      return;
    }
  });
