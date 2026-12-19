import { describe, expect, it, vi } from 'vitest';
import { PAGE_MIP_LEVELS, PageMips, pageMipSteps } from '../src/render/ground/pageMips';
import { ROOT_SIDE, TILE_SIDE } from '../src/render/live/groundPages';
import { MATERIAL_LIGHT_GLSL, MATERIAL_SHADOW_REACH } from '../src/render/live/materialLight';

function mockGl() {
  const constants = new Map<string, number>();
  const constant = (name: string): number => {
    if (!constants.has(name)) constants.set(name, 0x9000 + constants.size);
    return constants.get(name)!;
  };
  const calls: [string, ...unknown[]][] = [];
  const handle = () => ({});
  const mock: Record<string, unknown> = {
    canvas: new EventTarget(),
    isContextLost: () => false,
    createProgram: handle,
    createShader: handle,
    createFramebuffer: handle,
    getProgramParameter: () => true,
    getUniformLocation: (_program: object, name: string) => name,
    checkFramebufferStatus: () => constant('FRAMEBUFFER_COMPLETE'),
  };
  const gl = new Proxy(mock, {
    get(target, key) {
      if (key in target) return Reflect.get(target, key);
      if (typeof key !== 'string') return undefined;
      if (key === key.toUpperCase()) return constant(key);
      return (...args: unknown[]) => void calls.push([key, ...args]);
    },
  }) as unknown as WebGL2RenderingContext;
  return { gl, calls, constant };
}

describe('ground page mips', () => {
  it('caps shadow rays at one world reach, inside the gutter at the mip level they read', () => {
    expect(MATERIAL_LIGHT_GLSL).toContain(`float stepTexels = min(min(1.4 * sampled, shadowMargin / steps), ${MATERIAL_SHADOW_REACH}. * px * uvPerMetre / steps);`);
    // The relief's long shadows come from the world-space sun horizon, read by world position whatever the tier.
    expect(MATERIAL_LIGHT_GLSL).toContain('shadow = max(shadow, reliefShadow(world, sun));');
  });

  it('halves each tile down to a gutter that stays on whole texels', () => {
    expect(PAGE_MIP_LEVELS).toBe(3);
    expect(pageMipSteps(TILE_SIDE)).toEqual([
      { level: 1, side: 268, gutter: 6 },
      { level: 2, side: 134, gutter: 3 },
    ]);
    expect(pageMipSteps(ROOT_SIDE).map(step => step.side)).toEqual([76, 38]);
    // A fourth level would put the interior edge inside a texel (12 / 8).
    expect(() => pageMipSteps(TILE_SIDE, 4)).toThrow();
  });

  it('reads the level above and writes the next one in the tile’s own three layers only', () => {
    const { gl, calls, constant } = mockGl();
    const page = {} as WebGLTexture;
    new PageMips(gl).downsample(page, 5, 16, TILE_SIDE, PAGE_MIP_LEVELS);
    const levels = calls.filter(([name, , key]) => name === 'texParameteri' && (key === constant('TEXTURE_BASE_LEVEL') || key === constant('TEXTURE_MAX_LEVEL'))).map(call => call[3]);
    // Level 1 from level 0, level 2 from level 1, then the full range again.
    expect(levels).toEqual([0, 0, 1, 1, 0, 2]);
    const attached = calls.filter(([name, , , texture]) => name === 'framebufferTextureLayer' && texture === page).map(([, , attachment, , level, layer]) => [Number(attachment) - constant('COLOR_ATTACHMENT0'), level, layer]);
    expect(attached).toEqual([
      [0, 1, 5],
      [1, 1, 21],
      [2, 1, 37],
      [0, 2, 5],
      [1, 2, 21],
      [2, 2, 37],
    ]);
    expect(calls.filter(([name]) => name === 'viewport').map(call => call.slice(1))).toEqual([
      [0, 0, 268, 268],
      [0, 0, 134, 134],
    ]);
    expect(calls.filter(([name]) => name === 'drawArrays')).toHaveLength(2);
    // The page is released by the framebuffer and the sampler.
    expect(calls.filter(([name, , , texture]) => name === 'framebufferTextureLayer' && texture === null)).toHaveLength(3);
    expect(calls.filter(([name]) => name === 'bindTexture').at(-1)?.[2]).toBeNull();
  });
});
