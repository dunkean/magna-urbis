import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getBuildingDetailPreference, setBuildingDetailPreference } from '../src/render/displayQuality';
import { CliffRelief } from '../src/render/world/cliffRelief';
import { createTexture } from '../src/render/gpu/targets';

vi.mock('../src/render/gpu/targets', () => ({
  createTexture: vi.fn(() => ({ ok: true, handle: {}, allocation: { release: vi.fn() } })),
  checkedRun: (_gl: unknown, upload: () => void) => {
    upload();
    return 0;
  },
}));

describe('cliff normal maps by effective scene detail', () => {
  const saved = getBuildingDetailPreference();
  const decode = vi.fn(async () => {});
  const gl = { NO_ERROR: 0, TEXTURE0: 100, isContextLost: () => false, uniform1i: vi.fn(), activeTexture: vi.fn(), bindTexture: vi.fn(), deleteTexture: vi.fn(), texParameteri: vi.fn(), texSubImage3D: vi.fn(), generateMipmap: vi.fn() } as unknown as WebGL2RenderingContext;

  beforeEach(() => {
    vi.stubGlobal(
      'Image',
      class {
        naturalWidth = 1024;
        naturalHeight = 1024;
        decode = decode;
      },
    );
  });
  afterEach(() => {
    setBuildingDetailPreference(saved);
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('skips both downloads and uploads in Low detail or Light quality', () => {
    const relief = new CliffRelief();
    setBuildingDetailPreference('minimal');
    relief.prepare(gl, vi.fn(), 'full');
    expect(relief.bind(gl, null, 'full')).toBe(false);
    setBuildingDetailPreference('crafted');
    relief.prepare(gl, vi.fn(), 'light');
    expect(relief.bind(gl, null, 'light')).toBe(false);
    expect(decode).not.toHaveBeenCalled();
    expect(createTexture).not.toHaveBeenCalled();
    expect(gl.activeTexture).not.toHaveBeenCalled();
    expect(gl.uniform1i).toHaveBeenLastCalledWith(null, 0);
  });

  it('asks again after a delay for a texture the memory had no room for', async () => {
    const clock = vi.spyOn(performance, 'now').mockReturnValue(1000);
    try {
      const relief = new CliffRelief();
      setBuildingDetailPreference('v2');
      await new Promise<void>(resolve => relief.prepare(gl, resolve, 'full'));
      vi.mocked(createTexture).mockReturnValueOnce({ ok: false, reason: 'over-budget' } as never);
      const slice = () => relief.prepare(gl, vi.fn(), 'full');
      slice();
      slice();
      expect(createTexture).toHaveBeenCalledOnce();
      expect(relief.bind(gl, null, 'full')).toBe(false);
      clock.mockReturnValue(4000);
      slice();
      expect(relief.bind(gl, null, 'full')).toBe(true);
      expect(decode).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
    }
  });

  it('ignores a pending decode when a work slice switches to Low, then reloads on High', async () => {
    const relief = new CliffRelief();
    const invalidate = vi.fn();
    setBuildingDetailPreference('v2');
    relief.prepare(gl, invalidate, 'full');
    setBuildingDetailPreference('minimal');
    relief.prepare(gl, invalidate, 'full');
    setBuildingDetailPreference('v2');
    await new Promise<void>(resolve => relief.prepare(gl, resolve, 'full'));
    expect(invalidate).not.toHaveBeenCalled();
    expect(decode).toHaveBeenCalledTimes(4);
    expect(createTexture).not.toHaveBeenCalled();
  });

  it.each(['flat', 'v2', 'crafted'] as const)('loads both maps in %s and drops them on a Low draw before another work slice', async detail => {
    const relief = new CliffRelief();
    setBuildingDetailPreference(detail);
    await new Promise<void>(resolve => relief.prepare(gl, resolve, 'full'));
    relief.prepare(gl, vi.fn(), 'full');
    expect(gl.texSubImage3D).toHaveBeenCalledTimes(2);
    expect(relief.bind(gl, null, 'full')).toBe(true);
    expect(gl.uniform1i).toHaveBeenLastCalledWith(null, 6);
    setBuildingDetailPreference('minimal');
    expect(relief.bind(gl, null, 'full')).toBe(false);
    expect(gl.uniform1i).toHaveBeenLastCalledWith(null, 0);
    expect(gl.deleteTexture).toHaveBeenCalledTimes(1);
    relief.prepare(gl, vi.fn(), 'full');
    expect(decode).toHaveBeenCalledTimes(2);
  });
});
