/**
 * Byte accounting of one WebGL2 context: every texture, renderbuffer and buffer an owner keeps is charged here, so that
 * the context's owners (ground pages, bake scratch, world fields, drape, compositor targets, town rasters) share one
 * limit instead of each sizing itself against the whole device.
 *
 * Sizes are nominal storage (texels x bytes per texel x layers x samples, all mip levels): drivers pad and keep more,
 * so the limit is a planning cap with headroom, not the device's memory. A charge is returned exactly once: `release`
 * is idempotent and does nothing once the context was lost (`clear` dropped every charge of that generation).
 *
 * Priority: a `required` request (presentation targets, the ground root, coarse coverage) is always charged, even past
 * the limit, because without it there is no picture; the overdraft shows in `stats().over`. An `optional` request is
 * refused when it would cross the limit: its owner shrinks or evicts and tries again later. Required owners allocate
 * first, so optional work only fills what they leave.
 */

/** Sized internal formats, named as their WebGL2 constants (`gl[format]`). */
export type GpuFormat = 'R8' | 'RG8' | 'RGBA8' | 'SRGB8_ALPHA8' | 'R8UI' | 'RGBA8UI' | 'R16F' | 'RG16F' | 'RGBA16F' | 'R32F' | 'RG32F' | 'RGBA32F' | 'R32UI' | 'RG32UI' | 'RGBA32UI' | 'DEPTH_COMPONENT16' | 'DEPTH_COMPONENT24' | 'DEPTH24_STENCIL8' | 'DEPTH32F_STENCIL8';

export const FORMAT_BYTES: Readonly<Record<GpuFormat, number>> = {
  R8: 1,
  RG8: 2,
  RGBA8: 4,
  SRGB8_ALPHA8: 4,
  R8UI: 1,
  RGBA8UI: 4,
  R16F: 2,
  RG16F: 4,
  RGBA16F: 8,
  R32F: 4,
  RG32F: 8,
  RGBA32F: 16,
  R32UI: 4,
  RG32UI: 8,
  RGBA32UI: 16,
  DEPTH_COMPONENT16: 2,
  DEPTH_COMPONENT24: 4,
  DEPTH24_STENCIL8: 4,
  // 40 bits, stored as 64 by every driver we know.
  DEPTH32F_STENCIL8: 8,
};

/** A texture or renderbuffer: `layers` of a 2D array (1 for a 2D texture), `levels` mip levels, `samples` per pixel
 * (1 unless multisampled). */
export interface TextureShape {
  format: GpuFormat;
  width: number;
  height: number;
  layers?: number;
  levels?: number;
  samples?: number;
}

export type AllocationPriority = 'required' | 'optional';

/** `owner` names who holds the bytes, `area:part` (`ground:page`, `bake:scratch`, `compositor:isolated`...). A buffer
 * (vertex, pixel pack, staging) gives `bytes` instead of a shape. */
export type AllocationRequest = { owner: string; priority?: AllocationPriority } & (TextureShape | { bytes: number });

export interface Allocation {
  readonly owner: string;
  readonly bytes: number;
  /** Ledger generation it was charged in: a release from an older generation changes nothing. */
  readonly generation: number;
  readonly released: boolean;
  /** Returns the bytes to the ledger; any further call, or one after a context loss, does nothing. */
  release(): void;
}

export interface OwnerBytes {
  bytes: number;
  peak: number;
  count: number;
}

export interface LedgerStats {
  limit: number;
  used: number;
  /** Highest `used` since creation, the last loss or `resetPeak`: transient overlaps (old + candidate) included. */
  peak: number;
  /** Bytes charged past the limit by required requests (0 within it). */
  over: number;
  /** Optional requests refused since the last loss. */
  refused: number;
  generation: number;
  owners: Record<string, OwnerBytes>;
}

export interface AllocationLedger {
  /** Planning cap in bytes; may be changed at any time (quality switch). Lowering it refuses optional work, it never
   * takes back what is charged: owners above it evict on their next work. */
  limit: number;
  readonly generation: number;
  /** Charges the request, or returns undefined when it is optional and would cross the limit. */
  charge(request: AllocationRequest): Allocation | undefined;
  /** Whether an optional request of this many bytes would be admitted now. */
  fits(bytes: number): boolean;
  used(): number;
  /** `limit - used`, never negative. */
  available(): number;
  stats(): LedgerStats;
  resetPeak(): void;
  /** The context was lost: every charge is gone with its storage. Outstanding allocations release nothing. */
  clear(): void;
}

/** Mip levels of a full chain down to 1x1. */
export const fullMipLevels = (width: number, height: number): number => Math.floor(Math.log2(Math.max(1, width, height))) + 1;

/** Nominal bytes of a shape: every level of every layer and sample. */
export function shapeBytes(shape: TextureShape): number {
  const levels = shape.levels ?? 1,
    texel = FORMAT_BYTES[shape.format] * (shape.layers ?? 1) * (shape.samples ?? 1);
  let texels = 0;
  for (let level = 0; level < levels; level++) texels += Math.max(1, shape.width >> level) * Math.max(1, shape.height >> level);
  return texels * texel;
}

export const requestBytes = (request: AllocationRequest): number => ('bytes' in request ? request.bytes : shapeBytes(request));

export function createAllocationLedger(limit: number): AllocationLedger {
  let used = 0,
    peak = 0,
    refused = 0,
    generation = 0;
  let owners: Record<string, OwnerBytes> = {};
  const ledger: AllocationLedger = {
    limit,
    get generation() {
      return generation;
    },
    charge(request) {
      const bytes = requestBytes(request);
      if (request.priority !== 'required' && used + bytes > ledger.limit) {
        refused++;
        return undefined;
      }
      used += bytes;
      peak = Math.max(peak, used);
      const owner = (owners[request.owner] ??= { bytes: 0, peak: 0, count: 0 });
      owner.bytes += bytes;
      owner.peak = Math.max(owner.peak, owner.bytes);
      owner.count++;
      const charged = generation;
      let released = false;
      return {
        owner: request.owner,
        bytes,
        generation: charged,
        get released() {
          return released;
        },
        release() {
          if (released) return;
          released = true;
          if (charged !== generation) return;
          used -= bytes;
          owner.bytes -= bytes;
          owner.count--;
        },
      };
    },
    fits: bytes => used + bytes <= ledger.limit,
    used: () => used,
    available: () => Math.max(0, ledger.limit - used),
    stats: () => ({ limit: ledger.limit, used, peak, over: Math.max(0, used - ledger.limit), refused, generation, owners: Object.fromEntries(Object.entries(owners).map(([name, o]) => [name, { ...o }])) }),
    resetPeak() {
      peak = used;
      for (const owner of Object.values(owners)) owner.peak = owner.bytes;
    },
    clear() {
      generation++;
      used = peak = refused = 0;
      owners = {};
    },
  };
  return ledger;
}
