import { describe, expect, it } from 'vitest';
import { createAllocationLedger, fullMipLevels, shapeBytes } from '../src/render/gpu/allocation';

const MIB = 1048576;
const mib = (bytes: number) => Math.round((bytes / MIB) * 100) / 100;

describe('GPU allocation sizes', () => {
  it('reproduces the audited storage of ground, bake, drape, town and compositor targets', () => {
    // One refinement page: 16 tiles x three RGBA8 planes at (512 + 24)^2.
    expect(mib(shapeBytes({ format: 'RGBA8', width: 536, height: 536, layers: 16 * 3 }))).toBe(52.61);
    // Plain Physical scratch: 32 RGBA32UI targets at 536^2.
    expect(mib(32 * shapeBytes({ format: 'RGBA32UI', width: 536, height: 536 }))).toBe(140.28);
    // Light drape: 144 layers of 512^2 RGBA8.
    expect(shapeBytes({ format: 'RGBA8', width: 512, height: 512, layers: 144 })).toBe(144 * MIB);
    // The largest far-town roof: 2048^2 RGBA8 with its full mip chain.
    expect(fullMipLevels(2048, 2048)).toBe(12);
    expect(mib(shapeBytes({ format: 'RGBA8', width: 2048, height: 2048, levels: 12 }))).toBe(21.33);
    // A 4x isolated group per device pixel: multisampled colour and depth/stencil, single-sample resolve.
    const pixel = shapeBytes({ format: 'RGBA8', width: 1, height: 1, samples: 4 }) + shapeBytes({ format: 'DEPTH24_STENCIL8', width: 1, height: 1, samples: 4 }) + shapeBytes({ format: 'RGBA8', width: 1, height: 1 });
    expect(pixel).toBe(36);
  });
});

describe('GPU allocation ledger', () => {
  it('returns each charge exactly once: disposal, cancellation, replacement and partial failure', () => {
    const ledger = createAllocationLedger(100 * MIB);
    const page = ledger.charge({ owner: 'ground:page', bytes: 10 * MIB })!;
    page.release();
    page.release();
    expect(ledger.used()).toBe(0);

    // Replacement: old and candidate are both charged until the old one is released.
    const old = ledger.charge({ owner: 'ground:root', bytes: 30 * MIB })!;
    const candidate = ledger.charge({ owner: 'ground:root', bytes: 30 * MIB })!;
    expect(ledger.stats().peak).toBe(60 * MIB);
    old.release();
    expect(ledger.used()).toBe(30 * MIB);
    expect(ledger.stats().owners['ground:root']).toEqual({ bytes: 30 * MIB, peak: 60 * MIB, count: 1 });

    // Partial failure: what was charged before the failing part is released once by the failing path and again by a
    // careless cleanup, without going negative.
    const color = ledger.charge({ owner: 'compositor:isolated', format: 'RGBA8', width: 1024, height: 1024, samples: 4 })!;
    color.release();
    color.release();
    candidate.release();
    expect(ledger.used()).toBe(0);
    expect(ledger.stats().owners['compositor:isolated'].bytes).toBe(0);
  });

  it('refuses optional work past the limit and always charges required work', () => {
    const ledger = createAllocationLedger(100);
    expect(ledger.charge({ owner: 'ground:root', priority: 'required', bytes: 80 })).toBeDefined();
    expect(ledger.fits(30)).toBe(false);
    expect(ledger.charge({ owner: 'ground:page', bytes: 30 })).toBeUndefined();
    expect(ledger.charge({ owner: 'compositor:scene', priority: 'required', bytes: 30 })).toBeDefined();
    expect(ledger.stats()).toMatchObject({ used: 110, over: 10, refused: 1 });
    expect(ledger.available()).toBe(0);
    ledger.limit = 200;
    expect(ledger.charge({ owner: 'ground:page', bytes: 30 })).toBeDefined();
  });

  it('forgets every charge on context loss; releases from the old generation change nothing', () => {
    const ledger = createAllocationLedger(100);
    const before = ledger.charge({ owner: 'drape:layers', bytes: 60 })!;
    ledger.clear();
    expect(ledger.used()).toBe(0);
    const after = ledger.charge({ owner: 'drape:layers', bytes: 20 })!;
    before.release();
    expect(ledger.used()).toBe(20);
    expect(before.generation).toBe(0);
    expect(after.generation).toBe(1);
  });
});
