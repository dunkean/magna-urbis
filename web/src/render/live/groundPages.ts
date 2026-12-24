/**
 * The texture pages the live ground bakes its tiles into (groundLayer.ts), charged to the context's ledger
 * (render/gpu/allocation.ts).
 *
 * Page 0 holds the root in two slots: the shown root and the candidate the next revision bakes into, so a replacement
 * never overwrites the picture on screen and a failed bake leaves it intact. Its three planes of slot s are layers s,
 * s + 2, s + 4 (stride ROOT_SLOTS). The next four indices are reserved for tiers 1 and 2, with a second pair for
 * the crown-free view. Tier 3 uses four pages on small maps in full quality. The tier-1 pages need only four layers
 * per plane. The remaining pages hold LAYERS tiles each.
 * A slot is still addressed by page and layer with a stride of LAYERS in the slot table.
 *
 * Every page holds PAGE_MIP_LEVELS levels, written per tile after its bake (ground/pageMips.ts), and filters them
 * trilinearly and anisotropically for the far ground of tilted views; the top view reads level 0.
 *
 * The primary tiers 0–2 are required, and the crown-free ones while the view shows them. The wider cover and the
 * crown-free cover made ahead need room in the ledger. Fine pages
 * are reclaimed from the end of the atlas, independently of coarse coverage.
 */
import { shapeBytes, type Allocation } from '../gpu/allocation';
import { createTexture, type TargetFailure } from '../gpu/targets';
import { PAGE_ANISOTROPY, PAGE_MIP_LEVELS } from '../ground/pageMips';
import { GROUND_PAGE_LAYERS as LAYERS } from '../world/contract';
import { MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER, MATERIAL_TILE_PIXELS } from './contract';

export const ROOT_SLOTS = 2;
export const ROOT_SIDE = MATERIAL_ROOT_PIXELS + 2 * MATERIAL_TILE_GUTTER;
export const TILE_SIDE = MATERIAL_TILE_PIXELS + 2 * MATERIAL_TILE_GUTTER;
export const PINNED_TIER = 2;
export const WIDE_TIER = 3;
const FIRST_WIDE_PAGE = 5;
export const FIRST_FINE_PAGE = FIRST_WIDE_PAGE + 4 ** WIDE_TIER / LAYERS;

export const pinnedSlot = (tier: number, x: number, y: number, crownFree: boolean): number => (tier === WIDE_TIER ? FIRST_WIDE_PAGE : tier + (crownFree ? PINNED_TIER : 0)) * LAYERS + (y << tier) + x;
export const isFineSlot = (slot: number): boolean => slot >= FIRST_FINE_PAGE * LAYERS;
export const isWideSlot = (slot: number): boolean => slot >= FIRST_WIDE_PAGE * LAYERS && !isFineSlot(slot);
export const pageStride = (page: number): number => (page === 0 ? ROOT_SLOTS : page === 1 || page === 3 ? 4 : LAYERS);

export class GroundPages {
  readonly textures: (WebGLTexture | undefined)[] = new Array(FIRST_FINE_PAGE);
  private readonly charges: (Allocation | undefined)[] = new Array(FIRST_FINE_PAGE);
  readonly lit: (WebGLTexture | undefined)[] = [];
  private readonly litCharges: (Allocation | undefined)[] = [];
  /** Free fine slots. Coarse tiles have a stable address. */
  readonly free: number[] = [];

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** Bytes of the base level of one refinement page: the view's page ceiling counts tiles, their mip levels come on top. */
  readonly baseBytes = shapeBytes({ format: 'RGBA8', width: TILE_SIDE, height: TILE_SIDE, layers: 3 * LAYERS });
  /** Charged bytes of one refinement page. */
  readonly pageBytes = shapeBytes({ format: 'RGBA8', width: TILE_SIDE, height: TILE_SIDE, layers: 3 * LAYERS, levels: PAGE_MIP_LEVELS });
  /** Charged bytes of the lit copy of one refinement page (`ensureLit`). */
  readonly litBytes = shapeBytes({ format: 'RGBA8', width: TILE_SIDE, height: TILE_SIDE, layers: LAYERS });

  get refinementPages(): number {
    return this.textures.length - FIRST_FINE_PAGE;
  }

  get widePages(): number {
    let count = 0;
    for (let page = FIRST_WIDE_PAGE; page < FIRST_FINE_PAGE; page++) if (this.textures[page]) count++;
    return count;
  }

  admits(slot: number, finePages: number): boolean {
    return slot < (FIRST_FINE_PAGE + finePages) * LAYERS;
  }

  /** Charged bytes of the root and the coarse covers, without their lit copies. */
  coarseBytes(): number {
    let bytes = 0;
    for (let page = 0; page < FIRST_FINE_PAGE; page++) bytes += this.charges[page]?.bytes ?? 0;
    return bytes;
  }

  /** Charged bytes of every page. */
  bytes(): number {
    let bytes = 0;
    for (const charge of this.charges) bytes += charge?.bytes ?? 0;
    for (const charge of this.litCharges) bytes += charge?.bytes ?? 0;
    return bytes;
  }

  /** The root page, made once; the failure when it cannot be. */
  ensureRoot(): TargetFailure | undefined {
    if (this.textures[0]) return undefined;
    return this.add(0, { owner: 'ground:root', priority: 'required', width: ROOT_SIDE, layers: 3 * ROOT_SLOTS });
  }

  /** `shown`: the frame on screen asks for it. Its crown-free cover is then required like the primary one, and the fine
   * pages past the limit go (groundLayer.ts shedPages): refused for want of room, the painted crowns stayed under the
   * standing trees of a wide view for as long as the fine pages of the last one held the memory. */
  ensureCover(slot: number, shown = false): TargetFailure | undefined {
    const page = Math.floor(slot / LAYERS);
    if (this.textures[page]) return undefined;
    const wide = isWideSlot(slot);
    return this.add(page, { owner: wide ? 'ground:wide-cover' : 'ground:cover', priority: page <= PINNED_TIER || (shown && !wide) ? 'required' : 'optional', width: TILE_SIDE, layers: 3 * pageStride(page) });
  }

  dropWideCover(): void {
    for (let page = FIRST_WIDE_PAGE; page < FIRST_FINE_PAGE; page++) {
      const texture = this.textures[page];
      if (!texture) continue;
      this.dropLit(page);
      this.gl.deleteTexture(texture);
      this.charges[page]!.release();
      this.textures[page] = this.charges[page] = undefined;
    }
  }

  /** The source page remains available for tilt, canopy and a later light change. */
  ensureLit(page: number): WebGLTexture | undefined {
    if (this.lit[page]) return this.lit[page];
    const side = page === 0 ? ROOT_SIDE : TILE_SIDE;
    const target = createTexture(this.gl, { owner: 'ground:lit', priority: 'optional', format: 'RGBA8', width: side, height: side, layers: pageStride(page), filter: 'linear' });
    if (!target.ok) return undefined;
    this.litCharges[page] = target.allocation;
    return (this.lit[page] = target.handle);
  }

  /** One more fine page and its free slots: if the ledger has room, or past its limit when `required`. */
  addPage(priority: 'required' | 'optional' = 'optional'): TargetFailure | undefined {
    const page = this.textures.length,
      first = page * LAYERS,
      refused = this.add(page, { owner: 'ground:page', priority, width: TILE_SIDE, layers: 3 * LAYERS });
    if (refused) return refused;
    for (let slot = first + LAYERS - 1; slot >= first; slot--) this.free.push(slot);
    return undefined;
  }

  /** Every refinement slot free again; pages stay allocated. */
  freeAll(): void {
    this.free.length = 0;
    for (let slot = this.textures.length * LAYERS - 1; slot >= FIRST_FINE_PAGE * LAYERS; slot--) this.free.push(slot);
  }

  /** Deletes trailing fine pages. The caller forgets the tiles they held. */
  keepFine(count: number): void {
    const gl = this.gl;
    while (this.refinementPages > count) {
      this.dropLit(this.textures.length - 1);
      gl.deleteTexture(this.textures.pop()!);
      this.charges.pop()!.release();
    }
    const end = this.textures.length * LAYERS;
    for (let i = this.free.length - 1; i >= 0; i--) if (this.free[i] >= end) this.free.splice(i, 1);
  }

  /** Deletes every page and returns its charge. */
  release(): void {
    for (let page = 0; page < this.lit.length; page++) this.dropLit(page);
    if (!this.gl.isContextLost()) for (const texture of this.textures) if (texture) this.gl.deleteTexture(texture);
    for (const charge of this.charges) charge?.release();
    this.forget();
  }

  /** The context was lost: the handles died, the ledger was cleared with them. */
  forget(): void {
    this.textures.length = this.charges.length = this.free.length = 0;
    this.textures.length = this.charges.length = FIRST_FINE_PAGE;
    this.lit.length = this.litCharges.length = 0;
  }

  dropLit(page: number): void {
    const texture = this.lit[page];
    if (!texture) return;
    if (!this.gl.isContextLost()) this.gl.deleteTexture(texture);
    this.litCharges[page]!.release();
    this.lit[page] = this.litCharges[page] = undefined;
  }

  private add(index: number, page: { owner: string; priority: 'required' | 'optional'; width: number; layers: number }): TargetFailure | undefined {
    const made = createTexture(this.gl, { owner: page.owner, priority: page.priority, format: 'RGBA8', width: page.width, height: page.width, layers: page.layers, levels: PAGE_MIP_LEVELS, filter: 'mipmap', anisotropy: PAGE_ANISOTROPY });
    if (!made.ok) return made.reason;
    this.textures[index] = made.handle;
    this.charges[index] = made.allocation;
    return undefined;
  }
}
