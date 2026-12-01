import { describe, expect, it, vi } from 'vitest';
import { createLiveGroundLayer } from '../src/render/live/groundLayer';
import { MATERIAL_LAYOUT_VERSION, MATERIAL_ROOT_PIXELS, MATERIAL_TILE_GUTTER, MATERIAL_TILE_PIXELS, type LiveFrame, type MaterialTilePlanes } from '../src/render/live/contract';
import { createFrameCamera } from '../src/render/world/camera';
import { DEFAULT_TERRAIN_LIGHTING } from '../src/render/terrainLighting';
import { roofPlaneLight, roofSceneSun } from '../src/render/roofPlaneLight';
import { roofSnowShare } from '../src/render/roofSnow';

const flatTile = (min: number): MaterialTilePlanes => ({
  header: {
    layoutVersion: MATERIAL_LAYOUT_VERSION,
    heightEncoding: { min, span: 300 },
    constantPlanes: [
      [100, 120, 140, 0],
      [128, 128, 0, 0],
      [0, 0, 0, 255],
    ],
  },
  bytes: new Uint8Array(),
});

function fixture(storedRefinements = false) {
  const calls = new Map<PropertyKey, ReturnType<typeof vi.fn>>();
  const get = (name: PropertyKey) => {
    let mock = calls.get(name);
    if (!mock) {
      mock = vi.fn(name === 'getUniformLocation' ? (_: unknown, uniform: string) => uniform : () => (name === 'isContextLost' || name === 'getExtension' ? false : {}));
      calls.set(name, mock);
    }
    return mock;
  };
  const gl = new Proxy({}, { get: (_, name) => get(name) }) as WebGL2RenderingContext;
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
  const jobs: { tier: number; x: number; y: number; pixels: number; signal?: AbortSignal; deliver(): void }[] = [];
  const light = () => ({ ...sun, night: false, exaggeration: 2, heightMin: revision * 5, heightSpan: 300, mode: 'unlit' as const });
  const producer = {
    contentRevision: () => revision,
    lighting: light,
    materialTile: (tier: number, x: number, y: number, pixels: number, _gutter: number, signal?: AbortSignal) =>
      new Promise<MaterialTilePlanes>(resolve => {
        const { heightMin } = light();
        jobs.push({
          tier,
          x,
          y,
          pixels,
          signal,
          deliver: () => {
            const tile = flatTile(heightMin);
            if (tier > 0 && storedRefinements) {
              const side = MATERIAL_TILE_PIXELS + 2 * MATERIAL_TILE_GUTTER;
              resolve({ header: { ...tile.header, constantPlanes: [null, null, null] }, bytes: new Uint8Array(side * side * 4 * 3) });
            } else resolve(tile);
          },
        });
      }),
  };
  const layer = createLiveGroundLayer(gl, { material: true, renderer: () => producer, mapSize: () => 1024, paper: () => '#fff', terrain: () => undefined, invalidate: () => {} });
  const work = (view = frame) => layer.work!(100, view);
  const deliver = async (index: number, view = frame) => {
    jobs[index].deliver();
    await Promise.resolve();
    work(view);
  };
  return { get, frame, layer, jobs, work, deliver, change: () => revision++ };
}

describe('live material ground', () => {
  it('uploads a compact root before centre-first refinement and rebuilds after context loss', async () => {
    const { get, frame, layer, work, jobs, deliver } = fixture();
    work();
    expect(jobs.map(j => [j.tier, j.pixels])).toEqual([[0, MATERIAL_ROOT_PIXELS]]);
    expect(layer.ready(frame)).toBe(false);
    await deliver(0);
    expect(layer.ready(frame)).toBe(true);
    expect(jobs[1]).toMatchObject({ tier: 1, x: 1, y: 1, pixels: 512 });
    const side = MATERIAL_ROOT_PIXELS + 2 * MATERIAL_TILE_GUTTER;
    expect(layer.stats!().bytes).toBe(side * side * 4 * 3);
    expect(get('texStorage3D').mock.calls[0].slice(3)).toEqual([side, side, 3]);
    expect(get('texSubImage3D').mock.calls.map(call => call.slice(5, 8))).toEqual([
      [1, 1, 1],
      [1, 1, 1],
      [1, 1, 1],
    ]);
    const programs = get('shaderSource').mock.calls.map(call => new TextEncoder().encode(call[1] as string).byteLength);
    expect(programs).toHaveLength(4);
    expect(programs[0] + programs[1]).toBeLessThanOrEqual(20_000);
    expect(programs[2] + programs[3]).toBeLessThanOrEqual(20_000);
    layer.draw(frame);
    expect(layer.stats!().presentedRevision).toBe(1);

    layer.contextLost!();
    expect(layer.ready(frame)).toBe(false);
    expect(jobs[1].signal?.aborted).toBe(true);
    work();
    expect(jobs.at(-1)).toMatchObject({ tier: 0, x: 0, y: 0 });
  });

  it('holds only the previous revision and its height encoding until the new root arrives', async () => {
    const { get, frame, layer, work, jobs, deliver, change } = fixture();
    work();
    await deliver(0);
    await deliver(1);
    layer.draw(frame);
    expect(layer.stats!().drawCalls).toBe(2);

    change();
    work();
    const replacement = jobs.length - 1;
    expect(jobs[replacement].tier).toBe(0);
    layer.draw(frame);
    expect(layer.stats!()).toMatchObject({ drawCalls: 2, presentedRevision: 1, materialPending: 1 });
    expect(
      get('uniform3f')
        .mock.calls.filter(call => call[0] === 'uMaterialRelief')
        .at(-1)
        ?.slice(1),
    ).toEqual([5, 300, 2]);
    await deliver(replacement);
    layer.draw(frame);
    expect(layer.stats!()).toMatchObject({ drawCalls: 1, presentedRevision: 2, materialPending: 0 });

    change();
    work();
    layer.draw(frame);
    expect(layer.stats!()).toMatchObject({ drawCalls: 1, presentedRevision: 2, materialPending: 1 });
    expect(
      get('uniform3f')
        .mock.calls.filter(call => call[0] === 'uMaterialRelief')
        .at(-1)
        ?.slice(1),
    ).toEqual([10, 300, 2]);
  });

  it('keeps the root during motion and budgets refinement across work slices of the same frame', async () => {
    const { get, frame, layer, work, deliver } = fixture(true);
    work();
    await deliver(0);
    const upload = get('texSubImage3D');
    expect(upload).toHaveBeenCalledTimes(3);

    const moving = { ...frame, moving: true, now: 10 };
    await deliver(1, moving);
    await deliver(2, moving);
    expect(layer.ready(moving)).toBe(true);
    expect(upload).toHaveBeenCalledTimes(3);

    const resting = { ...frame, now: 20 };
    work(resting);
    work(resting);
    expect(upload).toHaveBeenCalledTimes(6);
    work({ ...resting, now: 30 });
    expect(upload).toHaveBeenCalledTimes(9);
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
