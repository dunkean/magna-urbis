import { describe, expect, it } from 'vitest';
import type { World } from '../../src/gen/types';
import { urbanStreetEditTarget } from '../../src/v2/urbanRoadEditing';
import { roadAt } from '../../src/v2/networkEdits';

const p = (x: number, y: number) => ({ x, y });
const urban = (key: string, id: string, part: string) => ({ key, layout: key, id, part, original: null, role: 'street', rank: 2, access: false });
/** A town street the graph split at a crossing street: the crossing (0), then the street's west (1) and east (2) pieces. */
function splitStreetGraph(): { graph: World; street: { x: number; y: number }[] } {
  const street = [p(0, 50), p(50, 50), p(100, 50), p(150, 50), p(200, 50)];
  const graph = {
    mapSize: 300,
    roads: [
      { kind: 'minor', width: 4, path: [p(100, 0), p(100, 50), p(100, 100)], urban: urban('main', 'cross', '00000') },
      { kind: 'minor', width: 4, path: street.slice(0, 3), urban: urban('main', 'long', '00001:00000') },
      { kind: 'minor', width: 4, path: street.slice(2), urban: urban('main', 'long', '00001:00001') },
    ],
  } as unknown as World;
  return { graph, street };
}

describe('town street to editable road graph', () => {
  it('maps the clicked side of a split street to its own piece, never another town stroke', () => {
    const { graph, street } = splitStreetGraph();
    expect(urbanStreetEditTarget(graph, 'main', street, p(140, 52))).toEqual({ index: 2, point: p(140, 50) });
    expect(urbanStreetEditTarget(graph, 'main', street, p(30, 49))?.index).toBe(1);
    // Without its east piece, the town's west piece answers, not a neighbour town's stroke at the click.
    const roads = graph.roads!;
    const neighbour = { ...graph, roads: [roads[0], roads[1], { ...roads[2], urban: urban('other', 'twin', '00000') }] } as World;
    expect(urbanStreetEditTarget(neighbour, 'main', street, p(140, 52))?.index).toBe(1);
  });

  it('moves a click on the junction to a point of the chosen piece that the road tool picks alone', () => {
    const { graph, street } = splitStreetGraph();
    const target = urbanStreetEditTarget(graph, 'main', street, p(100, 50))!;
    expect(target).toEqual({ index: 1, point: p(75, 50) });
    expect(roadAt(graph, target.point, 3)?.index).toBe(1);
    // The crossing street is never selected through the long street's sheet.
    const east = urbanStreetEditTarget(graph, 'main', street, p(101, 50))!;
    expect(east.index).toBe(2);
    expect(roadAt(graph, east.point, 3)?.index).toBe(2);
  });

  it('falls back to the piece under the drawn street when the samples differ, and refuses an absent street', () => {
    const { graph } = splitStreetGraph();
    expect(urbanStreetEditTarget(graph, 'main', [p(0, 50.4), p(200, 50.4)], p(160, 51))?.index).toBe(2);
    expect(urbanStreetEditTarget(graph, 'main', [p(0, 52), p(200, 52)], p(160, 52))?.index).toBe(2);
    expect(urbanStreetEditTarget(graph, 'main', [p(0, 250), p(200, 250)], p(50, 250))).toBeUndefined();
    expect(urbanStreetEditTarget(graph, 'main', [p(0, 50)], p(0, 50))).toBeUndefined();
  });
});
