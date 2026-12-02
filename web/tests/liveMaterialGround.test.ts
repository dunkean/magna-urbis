import { describe, expect, it, vi } from 'vitest';
import { createLiveGroundLayer } from '../src/render/live/groundLayer';
import { MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER, type LiveFrame, type MaterialGroundTiles } from '../src/render/live/contract';
import { FLAT_FAMILY } from '../src/render/ground/families/flat';
import type { AnyGroundBakeContext } from '../src/render/ground/module';
import type { MaterialRecipe } from '../src/render/style/spec';
import { createFrameCamera } from '../src/render/world/camera';
import { DEFAULT_TERRAIN_LIGHTING } from '../src/render/terrainLighting';
import { roofPlaneLight, roofSceneSun } from '../src/render/roofPlaneLight';
import { roofSnowShare } from '../src/render/roofSnow';

/** A WebGL2 mock that records calls; `linked` false makes every program after the layer's own fail to link. */
function fixture(linked = true) {
  let links = 0;
  const calls = new Map<PropertyKey, ReturnType<typeof vi.fn>>();
  const canvas = { addEventListener: vi.fn() };
  const get = (name: PropertyKey) => {
    let mock = calls.get(name);
    if (!mock) {
      mock = vi.fn(name === 'getUniformLocation' ? (_: unknown, uniform: string) => uniform : name === 'getProgramParameter' ? () => linked || links++ === 0 : () => (name === 'isContextLost' || name === 'getExtension' ? false : {}));
      calls.set(name, mock);
    }
    return mock;
  };
  const gl = new Proxy({}, { get: (_, name) => (name === 'canvas' ? canvas : get(name)) }) as WebGL2RenderingContext;
  const frame: LiveFrame = {
    gl,
    view: { cx: 768, cy: 768, scale: 0.6 },
    worldToClip: new Float32Array(9),
    worldToPixel: [0.6, 0.6, -161, -161],
    camera: createFrameCamera(),
    drape: undefined,
    target: null,
    now: 0,
    moving: false,
    quality: 'full',
    cssW: 600,
    cssH: 600,
    dpr: 1,
    width: 600,
    height: 600,
    rect: { minX: 268, minY: 268, maxX: 1268, maxY: 1268 },
  };
  let revision = 1;
  const sun = roofSceneSun(DEFAULT_TERRAIN_LIGHTING);
  const light = () => ({ ...sun, night: false, exaggeration: 2, heightMin: revision * 5, heightSpan: 300, mode: 'unlit' as const });
  const recipe: MaterialRecipe = { schemaVersion: 1, kind: 'flat', albedo: [0.4, 0.5, 0.6], height: 0 };
  const source = { height: { x: 0, y: 0, width: 1024, n: 4, data: new Float32Array(16) } };
  const contexts = new Map<number, AnyGroundBakeContext>();
  const context = () => contexts.get(revision) ?? contexts.set(revision, { recipe, source, configuration: { recipe, heightEncoding: { min: revision * 5, span: 300 }, waterGeometryKey: '', riverRegime: false }, heightEncoding: { min: revision * 5, span: 300 } }).get(revision)!;
  const rootBaked = vi.fn();
  const bakeFailed = vi.fn();
  const renderer: MaterialGroundTiles = { contentRevision: () => revision, lighting: light, groundBake: () => ({ context: context(), family: FLAT_FAMILY }), rootBaked, bakeFailed };
  const layer = createLiveGroundLayer(gl, { renderer: () => renderer, mapSize: () => 1024, paper: () => '#fff', terrain: () => undefined, invalidate: () => {} });
  // Without KHR_parallel_shader_compile (this mock) a family links one program per slice: two slices start and link the
  // Flat family's single pass.
  const work = (view = frame) => {
    layer.work!(100, view);
    return layer.work!(100, view);
  };
  return { get, frame, layer, work, rootBaked, bakeFailed, change: () => revision++ };
}

describe('live material ground', () => {
  it('bakes the root on the GPU, reads its albedo once for the miniature, and rebuilds after context loss', () => {
    const { get, frame, layer, work, rootBaked } = fixture();
    expect(layer.ready(frame)).toBe(false);
    work();
    expect(layer.ready(frame)).toBe(true);
    const side = MATERIAL_ROOT_PIXELS + 2 * MATERIAL_TILE_GUTTER;
    expect(get('texStorage3D').mock.calls[0].slice(3)).toEqual([side, side, 3]);
    expect(rootBaked).toHaveBeenCalledTimes(1);
    expect(rootBaked.mock.calls[0][0]).toBe(1);
    expect(rootBaked.mock.calls[0][2]).toBe(side);
    expect(get('readPixels')).toHaveBeenCalledTimes(1);
    expect(get('texSubImage3D')).not.toHaveBeenCalled();
    layer.draw(frame);
    expect(layer.stats!().presentedRevision).toBe(1);

    layer.contextLost!();
    expect(layer.ready(frame)).toBe(false);
    work();
    expect(layer.ready(frame)).toBe(true);
    expect(rootBaked).toHaveBeenCalledTimes(2);
  });

  it('replaces the root and its height encoding with the new revision', () => {
    const { get, frame, layer, work, change } = fixture();
    work();
    layer.draw(frame);
    expect(layer.stats!()).toMatchObject({ presentedRevision: 1, materialPending: 0 });
    change();
    work();
    layer.draw(frame);
    expect(layer.stats!()).toMatchObject({ presentedRevision: 2, materialPending: 0 });
    expect(
      get('uniform3f')
        .mock.calls.filter(call => call[0] === 'uMaterialRelief')
        .at(-1)
        ?.slice(1),
    ).toEqual([10, 300, 2]);
  });

  it('reports a family that cannot link instead of baking', () => {
    const { frame, layer, work, bakeFailed } = fixture(false);
    work();
    expect(bakeFailed).toHaveBeenCalledTimes(1);
    expect(layer.ready(frame)).toBe(false);
    expect(layer.stats!().materialFailed).toBe(1);
  });

  it('moves roof highlights and slope snow when the scene sun turns', () => {
    const west = roofSceneSun({ ...DEFAULT_TERRAIN_LIGHTING, azimuth: 270, elevation: 25 });
    const east = roofSceneSun({ ...DEFAULT_TERRAIN_LIGHTING, azimuth: 90, elevation: 25 });
    const pan = [-0.6, 0, 0.8];
    const lit = roofPlaneLight(pan, west) - 1,
      shade = roofPlaneLight(pan, east) - 1;
    expect(lit).toBeGreaterThan(0);
    expect(shade).toBeLessThan(0);
    expect(roofSnowShare(pan, lit, 0.65, 'slate')).toBeLessThan(roofSnowShare(pan, shade, 0.65, 'slate'));
    expect(roofPlaneLight([0, 0, 1], west)).toBe(1);
    expect(roofPlaneLight(pan, { ...west, strength: 0 })).toBe(1);
  });
});
