/**
 * The texture pages the live ground bakes its tiles into (groundLayer.ts), charged to the context's ledger
 * (render/gpu/allocation.ts).
 *
 * Page 0 holds the root in two slots: the shown root and the candidate the next revision bakes into, so a replacement
 * never overwrites the picture on screen and a failed bake leaves it intact. Its three planes of slot s are layers s,
 * s + 2, s + 4 (stride ROOT_SLOTS). Pages 1.. hold LAYERS refinement tiles each (plane p of layer l at l + p * LAYERS);
 * slot n is layer n % LAYERS of page floor(n / LAYERS).
 *
 * Every page is created checked (render/gpu/targets.ts): the root page and the first refinement page are required
 * (the coarse cover of the map while panning and tilting), further pages optional, refused past the context limit. A
 * page is deleted only from the end, together with its free slots and its charge, so no slot ever points into a
 * missing page.
 */
import { shapeBytes, type Allocation } from '../gpu/allocation';
import { createTexture, type TargetFailure } from '../gpu/targets';
import { GROUND_PAGE_LAYERS as LAYERS } from '../world/contract';
import { MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER, MATERIAL_TILE_PIXELS } from './contract';

export const ROOT_SLOTS = 2;
export const ROOT_SIDE = MATERIAL_ROOT_PIXELS + 2 * MATERIAL_TILE_GUTTER;
export const TILE_SIDE = MATERIAL_TILE_PIXELS + 2 * MATERIAL_TILE_GUTTER;

export class GroundPages {
  /** Page 0 is the root page; refinement pages follow. */
  readonly textures: WebGLTexture[] = [];
  private readonly charges: Allocation[] = [];
  /** Free refinement slots (>= LAYERS). */
  readonly free: number[] = [];

  constructor(private readonly gl: WebGL2RenderingContext) {}

  /** Charged bytes of one refinement page. */
  readonly pageBytes = shapeBytes({ format: 'RGBA8', width: TILE_SIDE, height: TILE_SIDE, layers: 3 * LAYERS });

  get refinementPages(): number {
    return Math.max(0, this.textures.length - 1);
  }

  /** Charged bytes of every page. */
  bytes(): number {
    let bytes = 0;
    for (const charge of this.charges) bytes += charge.bytes;
    return bytes;
  }

  /** The root page, made once; the failure when it cannot be. */
  ensureRoot(): TargetFailure | undefined {
    if (this.textures.length) return undefined;
    return this.add({ owner: 'ground:root', priority: 'required', width: ROOT_SIDE, layers: 3 * ROOT_SLOTS });
  }

  /** One more refinement page with its free slots; the failure when it cannot be made ('budget' for an optional page
   * past the context limit). */
  addPage(): TargetFailure | undefined {
    const first = this.textures.length * LAYERS,
      refused = this.add({ owner: 'ground:page', priority: this.textures.length > 1 ? 'optional' : 'required', width: TILE_SIDE, layers: 3 * LAYERS });
    if (refused) return refused;
    for (let slot = first + LAYERS - 1; slot >= first; slot--) this.free.push(slot);
    return undefined;
  }

  /** Every refinement slot free again; pages stay allocated. */
  freeAll(): void {
    this.free.length = 0;
    for (let slot = this.textures.length * LAYERS - 1; slot >= LAYERS; slot--) this.free.push(slot);
  }

  /** Deletes the pages from `count` on (count >= 1 keeps the root page) and their free slots; the caller forgets the
   * tiles they held. */
  keep(count: number): void {
    const gl = this.gl;
    while (this.textures.length > Math.max(1, count)) {
      gl.deleteTexture(this.textures.pop()!);
      this.charges.pop()!.release();
    }
    const end = this.textures.length * LAYERS;
    for (let i = this.free.length - 1; i >= 0; i--) if (this.free[i] >= end) this.free.splice(i, 1);
  }

  /** Deletes every page and returns its charge. */
  release(): void {
    if (!this.gl.isContextLost()) for (const texture of this.textures) this.gl.deleteTexture(texture);
    for (const charge of this.charges) charge.release();
    this.forget();
  }

  /** The context was lost: the handles died, the ledger was cleared with them. */
  forget(): void {
    this.textures.length = this.charges.length = this.free.length = 0;
  }

  private add(page: { owner: string; priority: 'required' | 'optional'; width: number; layers: number }): TargetFailure | undefined {
    const made = createTexture(this.gl, { owner: page.owner, priority: page.priority, format: 'RGBA8', width: page.width, height: page.width, layers: page.layers, filter: 'linear' });
    if (!made.ok) return made.reason;
    this.textures.push(made.handle);
    this.charges.push(made.allocation);
    return undefined;
  }
}
