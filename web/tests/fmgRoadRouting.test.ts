import { describe, expect, it, vi } from 'vitest';
import type { World } from '../src/gen/types';
import { routeFmgRoadGuides } from '../src/v2/externalCity/fmgRoadRouting';
import { decodeCityCode } from '../src/v2/cityCode';
import schotig from './fixtures/fmg-schotig.json';
import type { RoadClass } from '../../rust/bridge/settlements';

const world = { mapSize: 3500, terrain: { coastline: [], islands: [] } } as unknown as World;
const town = { key: 'main', center: { x: 2590.8248812291276, y: 829.5945527771437 }, culture: 'flemish-cloth-town', population: 3323, radius: 480 };

describe('terrain routing of FMG entry guides', () => {
  it('routes all three Schotig entries to the relocated coastal foundation, keeping road classes and border positions', async () => {
    const settings = decodeCityCode(JSON.stringify(schotig)).settings;
    const route = vi.fn(async (points: { x: number; y: number }[], _cls: RoadClass) => ({ path: [points[0], { x: 2400, y: 1100 }, points[1]] }));
    const source = settings.roadOverrides!;
    const original = JSON.stringify(source);
    const result = await routeFmgRoadGuides(world, town, settings.region!.fmgAnchor!, source, 256, route);
    const pieces = Object.values(result.edits!.routes!).flat();
    expect(result.routed).toBe(3);
    expect(result.warnings).toEqual([]);
    expect(pieces.every(p => p.path[0] === town.center && p.path[1].x === 2400 && p.sites?.[0] === 'main')).toBe(true);
    const entries = pieces.map(p => p.path.at(-1)!);
    expect(entries.filter(p => p.y === 0)).toHaveLength(2);
    expect(entries.filter(p => p.y === 3500)).toHaveLength(1);
    expect(pieces.map(p => p.cls).sort()).toEqual(['local', 'local', 'main']);
    expect(route.mock.calls.map(c => c[1]).sort()).toEqual(['local', 'local', 'main']);
    expect(JSON.stringify(source)).toBe(original);
  });
  it('omits an unreachable guide instead of painting a straight fallback, while propagating engine failures', async () => {
    const settings = decodeCityCode(JSON.stringify(schotig)).settings;
    const noRoute = async () => {
      throw new Error('No road route could be found between these points.');
    };
    const result = await routeFmgRoadGuides(world, town, settings.region!.fmgAnchor!, settings.roadOverrides, 256, noRoute);
    expect(Object.values(result.edits!.routes!).flat()).toEqual([]);
    expect(result.warnings).toHaveLength(3);
    await expect(
      routeFmgRoadGuides(world, town, settings.region!.fmgAnchor!, settings.roadOverrides, 256, async () => {
        throw new Error('WASM engine crashed');
      }),
    ).rejects.toThrow('WASM engine crashed');
  });
});
