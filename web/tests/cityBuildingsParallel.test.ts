import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { buildCityBuildings } from '../src/render/cityCanvas';
import { keepCityBuildings, reuseCityBuildings } from '../src/render/city/model/buildingsReuse';
import { buildCityScene } from '../src/render/city/model/scene';
import { buildCityBuildingsParallel, cityBuildingsChunk, cityBuildingsShare, mergeCityBuildingChunks, prewarmCityBuildingWorkers, releaseCityBuildingWorkers, type CityBuildingsTask } from '../src/render/cityBuildingsParallel';
import { decodeCitySiteVisuals } from '../src/render/cityDisplayBuffers';
import { siteVisualScene } from '../src/ui/urbanSilhouettes';
import type { UrbanSiteVisual } from '../src/ui/urbanSiteStore';
import type { PlacementBatch } from '../../rust/bridge/urbanArchitecture';

const box = (x: number, y: number, w: number, d: number) => ({
  outer: [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + d },
    { x, y: y + d },
  ],
  holes: [],
});
/** Gabled, hipped and flat lots, one without massing and one without footprint (skipped): every item kind of the build. */
function batch(): PlacementBatch {
  const roofs = ['gable', 'hip', 'flat', 'pyramid'] as const,
    buildings = [];
  for (let i = 0; i < 23; i++) {
    const shape = box((i % 6) * 20, Math.floor(i / 6) * 20, 12 + (i % 3), 9),
      roof = roofs[i % 4];
    buildings.push({
      id: `b${i}`,
      parcel_id: `p${i}`,
      function: i % 5 ? 'domestic' : 'collective',
      culture: { culture: i % 2 ? 'medina' : 'european-organic' },
      ground_z_m: i,
      footprint: i === 7 ? [] : [shape],
      roof_footprint: [],
      ...(i === 11
        ? {}
        : {
            programme: {
              role: i === 3 ? 'worship.parish' : undefined,
              massing: [
                {
                  floors: 1 + (i % 3),
                  eave_m: 3 + (i % 4),
                  rise_m: roof === 'flat' ? 0 : 3,
                  roof,
                  ridges: roof === 'gable' ? [[shape.outer[0].x, shape.outer[0].y + 4.5, shape.outer[1].x + (i % 3), shape.outer[0].y + 4.5]] : [],
                  wall: 'plaster',
                  cover: roof === 'flat' ? 'earth' : 'tile',
                  tone: (i % 7) / 7,
                },
              ],
            },
          }),
    });
  }
  return { buildings } as unknown as PlacementBatch;
}

describe('parallel city buildings', () => {
  it('reuses warm workers for a map of small towns and retains the edited-scene fallback', async () => {
    const bytes = readFileSync(new URL('./fixtures/site-visuals-v2.bin', import.meta.url));
    const sites = decodeCitySiteVisuals(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer) as unknown as UrbanSiteVisual[];
    const scene = siteVisualScene(sites);
    const workers: FakeWorker[] = [];
    class FakeWorker {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      onerror: unknown;
      terminated = false;
      constructor() {
        workers.push(this);
      }
      postMessage(task: CityBuildingsTask) {
        queueMicrotask(() => this.onmessage?.({ data: { chunk: structuredClone(cityBuildingsChunk(task)) } }));
      }
      terminate() {
        this.terminated = true;
      }
    }
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
    try {
      prewarmCityBuildingWorkers();
      expect(await buildCityBuildingsParallel(scene, undefined, sites)).toBeUndefined();
      for (let i = 0; i < 3; i++) {
        const result = await buildCityBuildingsParallel(scene, undefined, sites, { batchBuildings: 4000 });
        expect(result?.items).toEqual(buildCityBuildings(scene).items);
        expect(workers).toHaveLength(6);
        expect(workers.some(w => w.terminated)).toBe(false);
      }
      // An edited scene must never be reconstructed from its former site buffer.
      expect(await buildCityBuildingsParallel({ ...scene }, undefined, sites, { batchBuildings: 4000 })).toBeUndefined();
    } finally {
      releaseCityBuildingWorkers();
      vi.unstubAllGlobals();
    }
    expect(workers.every(w => w.terminated)).toBe(true);
  });

  it('keeps the drawing of the houses an edit gave back, and equals a whole build', () => {
    const scene = batch(),
      plan = buildCityScene([], []),
      options = { roofs: true, native: false },
      first = buildCityBuildings(scene, plan, options);
    expect(reuseCityBuildings(scene, plan, options)).toBeUndefined();
    keepCityBuildings(first, options);
    const changed = structuredClone(scene.buildings[4]);
    (changed as unknown as { programme: { massing: { roof: string }[] } }).programme.massing[0].roof = 'hip';
    const edited = { ...scene, buildings: [...scene.buildings.filter((_, i) => i !== 4), changed] },
      again = reuseCityBuildings(edited, plan, options)!,
      whole = buildCityBuildings(edited, plan, options);
    expect(again.items).toEqual(whole.items);
    expect(again.roofs).toEqual(whole.roofs);
    expect([...again.byId]).toEqual([...whole.byId]);
    expect(again.items.filter(item => first.items.includes(item))).toHaveLength(whole.items.length - 1);
    expect(reuseCityBuildings(edited, plan, { ...options, roofs: false })).toBeUndefined();
  });

  it('merges the worker shares into exactly the one-thread build', () => {
    const scene = batch(),
      one = buildCityBuildings(scene),
      workers = 3;
    const cultures = Array.from({ length: workers }, () => [] as string[]);
    scene.buildings.forEach((b, g) => cultures[g % workers].push(b.culture?.culture ?? ''));
    // Each share crosses a structured clone, as between a worker and the page.
    const chunks = cultures.map((list, worker) => structuredClone(cityBuildingsShare(structuredClone(scene.buildings), { worker, workers, cultures: list, roofs: true })));
    const merged = mergeCityBuildingChunks(scene, undefined, chunks);
    expect(one.roofs?.shapes.length).toBeGreaterThan(20);
    expect(merged.items.map(i => i.building)).toEqual(one.items.map(i => i.building));
    expect(merged.items.every((item, i) => item.building === one.items[i].building)).toBe(true);
    expect(merged.items).toEqual(one.items);
    expect(merged.roofs).toEqual(one.roofs);
    expect([...merged.byId]).toEqual([...one.byId]);
  });
});
