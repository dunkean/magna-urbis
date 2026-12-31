import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { PaintedTreePlacement } from '../src/render/world/paintedTrees3d';
import { TREES_BLOCK } from '../src/render/world/treesBlocks';
import { createWorldTreesLayer } from '../src/render/world/treesLayer';
import { TerrainHeights } from '../src/render/world/heights';
import { createFrameCamera, frameCamera } from '../src/render/world/camera';
import { PAINTED_ROCK_DRAW, paintedWoodsRooted } from '../src/render/ground/modules/painted/paintedPlacement';
import { TREE_STRIDE, type TreeInputs } from '../src/render/terrain3dTrees';
import { forestBeachAt } from '../src/render/vegetation/placement';
import type { LiveFrame } from '../src/render/live/contract';

function glMock(): WebGL2RenderingContext {
  return new Proxy({} as WebGL2RenderingContext, {
    get: (t, n) => {
      const target = t as unknown as Record<string | symbol, unknown>;
      return (target[n] ??= String(n).startsWith('get') ? vi.fn(() => true) : String(n).startsWith('create') ? vi.fn(() => ({})) : vi.fn());
    },
  });
}
function stand(): TreeInputs {
  const n = 128,
    rgba = new Uint8Array(n * n * 4);
  for (let i = 0; i < rgba.length; i += 4) rgba.set([235, 110, 80, 255], i);
  return { field: { x: 0, y: 0, width: 2400, n, rgba, key: 'landscape' }, seed: 5, climate: { temperature: 10, precipitation: 900 }, renderV2: 1, zone: 0, season: 0.5, water: () => 0, height: () => 20 };
}
/** The Painted map's woods of a few blocks (forest on, no towns), as tree-layer instances. */
function paintedWoods(inputs: TreeInputs): number {
  const placement = new PaintedTreePlacement({ spacing: 6, palette: {} as never, atlas: 'painted', seed: 5, climate: { temperature: 10, rainfall: 900 }, forest: true });
  let roots = 0;
  for (let b = 2; b <= 4; b++) {
    const work = placement.blockSteps(inputs, b * TREES_BLOCK, b * TREES_BLOCK, TREES_BLOCK);
    let step = work.next();
    while (!step.done) step = work.next();
    roots += step.value.length / TREE_STRIDE;
  }
  return roots;
}

describe('tree handover between the flat ground and the standing trees', () => {
  it("holds the brushed woods to the Satellite crowns' beach and cliff draw", () => {
    const flat = paintedWoods({ ...stand(), slope: () => 0 }),
      steep = paintedWoods({ ...stand(), slope: () => 1.2 }),
      cliff = paintedWoods({ ...stand(), slope: () => 2 }),
      sand = paintedWoods({ ...stand(), slope: () => 0, field: { ...stand().field, beach: { x: 0, y: 0, width: 2400, n: 2, data: new Uint8Array(4).fill(255) } as never } });
    expect(flat).toBeGreaterThan(100);
    expect(steep).toBeGreaterThan(0);
    expect(steep).toBeLessThan(flat);
    expect(cliff).toBe(0);
    expect(sand).toBe(0);
    // The draw itself: forestCrown's smoothstep of the slope from 0.9 to 1.5 m/m, and the beach share.
    expect(paintedWoodsRooted(3, 4, 5, 0, 0)).toBe(true);
    expect(paintedWoodsRooted(3, 4, 5, 0, 1.5)).toBe(false);
    expect(paintedWoodsRooted(3, 4, 5, 1, 0)).toBe(false);
    expect(forestBeachAt(undefined, 10, 10)).toBe(0);
  });

  it('pins the painted ground to the same rule (paintedTrees.glsl paintWoodsRooted)', () => {
    const glsl = readFileSync(new URL('../src/render/ground/modules/painted/paintedTrees.glsl', import.meta.url), 'utf8');
    expect(glsl).toContain(`const int PAINT_ROCK_DRAW = ${PAINTED_ROCK_DRAW};`);
    expect(glsl).toMatch(/fhash\(ivec3\(cell, PAINT_ROCK_DRAW\), paintSeed\(\) \+ uPaintedStamps_woodsSalt\)/);
    expect(glsl).toContain('max(beachAt(root), sm(0.9, 1.5, length(mHeightSurface(root, 0).yz)))');
    expect(glsl).toContain('(hedge || paintWoodsRooted(cell, q))');
    expect(glsl).toContain('standAt0(root).height <= 0.0');
    expect(glsl).not.toContain('uPaintMix.y');
  });

  it('keeps Parchment marks off cliff faces in both overhead drawings and in 3D', () => {
    const read = (file: string) => readFileSync(new URL(`../src/render/ground/modules/paper/${file}`, import.meta.url), 'utf8');
    expect(read('paperWoods.glsl')).toContain('const uint PAPER_ROCK_DRAW = 1237u;');
    expect(read('paperMarks.glsl')).toContain('paperMarkRooted(paperByte(fhash(ivec3(cell, int(PAPER_ROCK_DRAW)), salt), 0u), centre)');
    expect(read('paperScallops.glsl')).toContain('paperMarkRooted(paperUnitHash(paperFieldHash(c, salt + PAPER_ROCK_DRAW)), point)');
    const source = readFileSync(new URL('../src/render/world/paintedTreePlacement.ts', import.meta.url), 'utf8');
    expect(source).toContain('const PAPER_ROCK_DRAW = 1237;');
    expect(source).toContain('gate(inputs, PAPER, x, y, radius, byte(forestHash(cx, cy, PAPER_ROCK_DRAW, salt), 0), o)');
  });

  it('keeps the local forest floor, its snow and its finish under both crown representations', () => {
    const glsl = readFileSync(new URL('../src/render/ground/modules/landCover.glsl', import.meta.url), 'utf8');
    const graph = readFileSync(new URL('../src/render/ground/families/physical.ts', import.meta.url), 'utf8');
    expect(glsl).toContain('bool modelled = fp < uModelledTreeFootprint;');
    expect(glsl).toContain('float reveal = max(tileReveal, snowyMosaic)');
    expect(glsl).toContain('if (crownVis > 0.0) {');
    expect(glsl).toContain('float shown = modelled ? 0.0 : cs.shown;');
    expect(glsl).toContain('cs.nearFade * leaf');
    const coarseFloor = glsl.slice(glsl.indexOf('if (modelled) {'), glsl.indexOf('if (crownVis > 0.0)'));
    expect(coarseFloor).toContain('lfloor(mix(occupiedOpen, litter');
    expect(coarseFloor).toContain('canopy = 0.0;');
    expect(coarseFloor).toContain('crownHeight = 0.0;');
    expect(coarseFloor).toContain('reveal = 1.0;');
    expect(glsl).toContain('float snowMean = modelled ? 0.0 : s.snowMean;');
    expect(graph).not.toContain('context.modelledTrees === true || metres >= CROWN_FOOTPRINT_LIMIT');
    expect(glsl).not.toMatch(/if \(fp < uModelledTreeFootprint\) \{/);
  });

  it('drops the stale stands of a new biome at once instead of drawing them until each block is rebuilt', () => {
    let inputs = stand();
    const heights = new TerrainHeights(new Float32Array(64 * 64).fill(20), 64, 2400, 0, 1),
      gl = glMock(),
      layer = createWorldTreesLayer(gl, { inputs: () => inputs, terrain: () => heights, distance: () => 600, shown: () => true, invalidate: () => {} });
    const view = { cx: 1200, cy: 1200, scale: 4, pitch: 0.3, yaw: 0 },
      camera = createFrameCamera(),
      frame = { gl, view, cssW: 1600, cssH: 900, dpr: 1, width: 1600, height: 900, camera, moving: false } as unknown as LiveFrame;
    const settle = () => {
      frameCamera(camera, view, 1600, 900, 1600, 900, 1, heights);
      for (let i = 0; i < 4; i++) {
        layer.draw(frame);
        while (layer.work!(8, frame));
      }
      layer.draw(frame);
    };
    settle();
    expect(layer.stats!().drawCalls).toBeGreaterThan(0);
    // Another biome: the next frame shows the ground's flat crowns, not the old species, before any block is rebuilt.
    inputs = { ...inputs, climate: { temperature: 24, precipitation: 300 }, field: { ...inputs.field, key: 'savanna' } };
    layer.draw(frame);
    expect(layer.stats!().drawCalls).toBe(0);
    expect(layer.coverage.covers(1104, 1104, 1296, 1296)).toBe(false);
    // Rebuilt, the new stands draw again.
    settle();
    expect(layer.stats!().drawCalls).toBeGreaterThan(0);
    layer.dispose!();
  });
});
