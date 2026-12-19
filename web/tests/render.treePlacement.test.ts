import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { roadCorridor, regionalRoadCorridor } from '../src/render/forestRoom';
import { forestOccupation } from '../src/ui/forestOccupation';
import { PLACEMENT_FAMILIES, PLACEMENT_GLSL, WAY_CROWN_SLACK, familyGateExpression, familyGlsl, occupationAt, occupationGate, wayKeeps, type OccupationSample } from '../src/render/vegetation/placement';
import { PaintedTreePlacement } from '../src/render/world/paintedTrees3d';
import { TREE_STRIDE, buildNearTrees, type TreeInputs } from '../src/render/terrain3dTrees';
import type { ForestOccupation } from '../../rust/bridge/terrainForest';

const line = (y: number) => [
  { x: -400, y },
  { x: 400, y },
];
const occupationWith = (ways: ForestOccupation['ways']): ForestOccupation => ({ x: -400, y: -400, width: 800, n: 8, rgba: new Uint8Array(8 * 8 * 4).fill(255), key: 'ways', ways });
/** The nearest trunk distance from the way's centre line that a crown of this radius keeps. */
function nearestTrunk(way: ReturnType<typeof roadCorridor>, radius: number): number {
  const occupation = occupationWith([way]);
  let d = 0;
  while (!wayKeeps(occupation, 0, d, radius)) d += 0.05;
  return d;
}

describe('shared tree placement (render/vegetation/placement.ts)', () => {
  it('lets crowns overhang a way the more the narrower it is, and keeps a regional road open with a margin', () => {
    const radius = 4;
    // Share of the way's half width a crown of each side may cover: footpath, track, lane, then cleared roads.
    const covered = (width: number, way = roadCorridor(line(0), width)) => (width / 2 - (nearestTrunk(way, radius) - radius)) / (width / 2);
    const footpath = covered(1.5),
      track = covered(3),
      lane = covered(5),
      regional = covered(8, regionalRoadCorridor(line(0), 8, 'minor'));
    expect(footpath).toBeGreaterThan(0.9);
    expect(track).toBeGreaterThan(0.5);
    expect(lane).toBeLessThan(track);
    expect(lane).toBeGreaterThan(0.2);
    expect(regional).toBeLessThan(0);
    // A regional road: bed clear plus a margin of 2.5 - slack metres, whatever the crown size.
    for (const r of [2, 4, 7]) expect(Math.abs(nearestTrunk(regionalRoadCorridor(line(0), 8, 'minor'), r) - r - (4 + 2.5 - WAY_CROWN_SLACK))).toBeLessThan(0.06);
    // A trunk never stands on any way.
    expect(nearestTrunk(roadCorridor(line(0), 1.5), 0)).toBeGreaterThanOrEqual(1);
  });

  it('generates each family GPU gate from the same description the CPU gate evaluates', () => {
    const landUse = readFileSync(new URL('../src/render/ground/modules/landUse.glsl', import.meta.url), 'utf8');
    expect(landUse).toContain('float room = (l.w * 255.0 - 128.0) * cell / 16.0;');
    const read = (file: string) => readFileSync(new URL(`../src/render/ground/modules/${file}`, import.meta.url), 'utf8');
    expect(read('crowns.glsl')).toContain('placementPhysicalGate(occ, radius)');
    expect(read('painted/paintedTrees.glsl')).toContain('placementPaintedGate(place, uPaintShape.w * 0.6 * rmix(0.34, 0.84, float((h >> 16) & 255u) / 255.0))');
    expect(read('paper/paperMarks.glsl')).toContain('placementPaperGate(o, crownRadius)');
    for (const f of Object.values(PLACEMENT_FAMILIES)) expect(PLACEMENT_GLSL).toContain(familyGlsl(f));

    // Evaluate the generated expression (valid GLSL and JS) on the samples of a real occupation raster with a cleared road, a
    // covered track and a defensive clearing, at negative coordinates, and compare with the CPU gate.
    const ways = [regionalRoadCorridor(line(-40), 8, 'minor'), roadCorridor(line(37), 3)];
    const ditch = {
      outer: [
        { x: -120, y: -150 },
        { x: -60, y: -150 },
        { x: -60, y: -90 },
        { x: -120, y: -90 },
      ],
    };
    const forest = {
      kind: 'forest' as const,
      poly: [
        { x: -300, y: -300 },
        { x: 300, y: -300 },
        { x: 300, y: 300 },
        { x: -300, y: 300 },
      ],
    };
    const occupation = forestOccupation({ areas: [forest], reserve: [], farmsteads: [] }, 192, 2, ways, [ditch])!;
    const placementRoomKeeps = (o: OccupationSample, radius: number) => o.room > 0 && o.room >= Math.min(radius - WAY_CROWN_SLACK, 7.5 * o.cell);
    let kept = 0,
      cut = 0;
    for (const f of Object.values(PLACEMENT_FAMILIES)) {
      const gpu = new Function('o', 'radius', 'placementRoomKeeps', `return ${familyGateExpression(f)};`) as (o: OccupationSample, radius: number, keeps: typeof placementRoomKeeps) => boolean;
      for (let y = -200; y < 120; y += 1.37)
        for (let x = -150; x < -40; x += 3.1) {
          const o = occupationAt(occupation, x, y),
            radius = 1 + ((((x * 7.3 + y * 3.1) % 6) + 6) % 6);
          const cpu = occupationGate(f, o, radius);
          expect(gpu(o, radius, placementRoomKeeps)).toBe(cpu);
          if (cpu) kept++;
          else cut++;
        }
    }
    expect(kept).toBeGreaterThan(100);
    expect(cut).toBeGreaterThan(100);
  });

  it('roots the Painted map, Parchment and Satellite trees by the raster width rule of the ground crowns', () => {
    const n = 128,
      rgba = new Uint8Array(n * n * 4);
    for (let i = 0; i < rgba.length; i += 4) rgba.set([235, 110, 80, 255], i);
    // All woods with one 3 m track at y = 300 in the occupation raster (2 m texels). The roots follow the raster's rule, the
    // one the ground's crowns follow (crowns.glsl placementPhysicalGate): an exact-way test kept roots off tracks the
    // ground crowned, and the tilted view showed those crowns flat on the track with no tree over them.
    const forest = {
      kind: 'forest' as const,
      poly: [
        { x: 0, y: 0 },
        { x: 2400, y: 0 },
        { x: 2400, y: 2400 },
        { x: 0, y: 2400 },
      ],
    };
    const occupation = forestOccupation(
      { areas: [forest], reserve: [], farmsteads: [] },
      1200,
      2,
      [
        roadCorridor(
          [
            { x: 0, y: 300 },
            { x: 2400, y: 300 },
          ],
          3,
        ),
      ],
      [],
    )!;
    const inputs: TreeInputs = { field: { x: 0, y: 0, width: 2400, n, rgba, key: 'landscape' }, occupation, seed: 5, climate: { temperature: 10, precipitation: 900 }, renderV2: 1, zone: 0, season: 0.5, water: () => 0, height: () => 20 };
    const check = (trees: Float32Array): number => {
      let near = 0;
      for (let i = 0; i < trees.length; i += TREE_STRIDE) {
        if (Math.abs(trees[i + 1] - 300) < 12) near++;
        // No trunk inside a way the raster holds.
        expect(occupationAt(occupation, trees[i], trees[i + 1]).room).toBeGreaterThan(0);
      }
      return near;
    };
    const run = (placement: PaintedTreePlacement) => {
      const work = placement.blockSteps(inputs, 192, 288, 96);
      let step = work.next();
      while (!step.done) step = work.next();
      return step.value;
    };
    const painted = new PaintedTreePlacement({ spacing: 6, palette: {} as never, atlas: 'painted', seed: 5, climate: { temperature: 10, rainfall: 900 }, forest: true });
    const paper = new PaintedTreePlacement({ spacing: 6, palette: {} as never, atlas: 'paper', seed: 5, climate: { temperature: 10, rainfall: 900 }, forest: true, paper: { density: 0.9, conifer: 0.2, palm: 0, larch: 0, zone: 'temperate' } });
    expect(check(run(painted))).toBeGreaterThan(0);
    expect(check(run(paper))).toBeGreaterThan(0);
    expect(check(buildNearTrees(inputs, { x: 240, y: 336, forwardX: 0, forwardY: 1, area: { minX: 192, minY: 288, maxX: 288, maxY: 384 } }))).toBeGreaterThan(0);
  });
});
