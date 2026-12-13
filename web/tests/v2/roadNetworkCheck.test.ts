import { describe, it, expect } from 'vitest';
import type { World } from '../../src/gen/types';
import { checkRoadEndpoint, newRoadIssues, roadClassWidthReason, roadEndAnchors, roadJunctions, roadNetworkReport, roadRebuildPlan } from '../../src/v2/roadNetworkCheck';
import { bendRoadSpan } from '../../src/v2/roadEditing';
import { roadGeometry } from '../../src/v2/roadControlModel';
import { urbanStreetRoleRank } from '../../src/v2/urbanRoadEditing';
import { roadEditorMessages } from '../../src/v2/roadEditorMessages';

const p = (x: number, y: number) => ({ x, y });
type Road = NonNullable<World['roads']>[number];
const road = (path: { x: number; y: number }[], width = 4): Road => ({ kind: 'minor', width, path });
function world(roads: Road[], settlements: { key: string; center: { x: number; y: number }; radius?: number }[] = []): World {
  return { seed: 'check', mapSize: 1000, options: {}, stats: {}, debug: {}, settlements: settlements.map(s => ({ radius: 50, ...s })), roads } as unknown as World;
}

describe('road network checks', () => {
  it('finds junctions, dead ends, missed connections and detached pieces', () => {
    const w = world([road([p(100, 200), p(400, 200)]), road([p(400, 200), p(600, 400)]), road([p(300, 300), p(300, 205)])]);
    const junction = roadJunctions(w).find(j => j.degree === 2)!;
    expect(junction.point).toEqual(p(400, 200));
    const report = roadNetworkReport(w);
    const gap = report.issues.find(i => i.kind === 'gap')!;
    expect(gap.road).toBe(2);
    expect(gap.peer).toBe(0);
    expect(gap.distance).toBeCloseTo(5);
    expect(report.issues.filter(i => i.kind === 'dead-end').map(i => i.point)).toEqual(expect.arrayContaining([p(100, 200), p(600, 400), p(300, 300)]));
    // Nothing reaches a place, an entry or the border.
    expect(report.issues.some(i => i.kind === 'detached')).toBe(true);
  });

  it('accepts places, the map border and T junctions as connections', () => {
    const w = world([road([p(100, 200), p(400, 200)]), road([p(400, 200), p(1000, 200)]), road([p(250, 300), p(250, 200)])], [{ key: 'town', center: p(100, 200) }]);
    const anchors = roadEndAnchors(w);
    expect(anchors[0][0].anchor).toBe('place');
    expect(anchors[1][1].anchor).toBe('border');
    expect(anchors[2][1]).toEqual({ anchor: 'on-road', on: 0 });
    const issues = roadNetworkReport(w).issues;
    expect(issues.filter(i => i.kind !== 'dead-end')).toEqual([]);
    expect(issues.map(i => i.point)).toEqual([p(250, 300)]);
  });

  it('reports only the issues an edit introduced', () => {
    const before = world([road([p(0, 200), p(400, 200)]), road([p(400, 200), p(1000, 200)])]),
      after = world([before.roads![0]]);
    expect(roadNetworkReport(before).issues).toEqual([]);
    const added = newRoadIssues(before, after);
    expect(added).toHaveLength(1);
    expect(added[0]).toMatchObject({ kind: 'dead-end', road: 0, end: 1, point: p(400, 200) });
  });

  it('checks a dragged road end: fixed places, map bounds, snapping', () => {
    const w = world([road([p(100, 200), p(400, 200)]), road([p(400, 200), p(600, 400)]), road([p(300, 500), p(300, 300)])], [{ key: 'town', center: p(100, 200) }]);
    expect(checkRoadEndpoint(w, 0, 0, p(120, 220))).toEqual({ ok: false, reason: 'Road connections to places stay fixed.' });
    expect(checkRoadEndpoint(w, 2, 1, p(300, -10))).toMatchObject({ ok: false, reason: 'A road end must stay inside the map, unless it becomes a regional entry.' });
    expect(checkRoadEndpoint(w, 2, 1, p(403, 204))).toEqual({ ok: true, point: p(400, 200), joined: 'junction' });
    expect(checkRoadEndpoint(w, 2, 1, p(300, 203))).toEqual({ ok: true, point: p(300, 200), joined: 'road' });
    expect(checkRoadEndpoint(w, 2, 1, p(300, 499.5))).toMatchObject({ ok: false, reason: 'Both ends of a road cannot be at the same place.' });
    expect(checkRoadEndpoint(w, 9, 1, p(0, 0))).toMatchObject({ ok: false });
  });

  it('validates class and width edits', () => {
    expect(roadClassWidthReason('main', 6)).toBeUndefined();
    expect(roadClassWidthReason('main', 0.2)).toBe('Width must be between 0.5 and 60 m.');
    expect(roadClassWidthReason('boulevard' as never)).toBe('Unknown road class.');
  });

  it('bends a span through a sideways waypoint without moving its ends', () => {
    const g = roadGeometry([p(0, 0), p(100, 0)], [p(0, 0), p(100, 0)]);
    const bent = bendRoadSpan(g, 0, 10, 1000);
    expect(bent.index).toBe(1);
    expect(bent.controls[0]).toEqual(p(0, 0));
    expect(bent.controls[2]).toEqual(p(100, 0));
    expect(bent.controls[1].x).toBeCloseTo(50);
    expect(Math.abs(bent.controls[1].y)).toBeCloseTo(10);
    expect(() => bendRoadSpan(g, 1, 10, 1000)).toThrow('Choose a segment of the selected road.');
  });

  it('keeps an urban street class edit in its persisted role and rank', () => {
    const urban = { role: 'street', rank: 2 };
    expect(urbanStreetRoleRank({ kind: 'minor', width: 4, urban })).toEqual(urban);
    expect(urbanStreetRoleRank({ kind: 'major', width: 4, urban })).toEqual({ role: 'street', rank: 1 });
    expect(urbanStreetRoleRank({ kind: 'track', width: 2, urban })).toEqual(urban);
    expect(urbanStreetRoleRank({ kind: 'track', width: 4, urban })).toEqual({ role: 'lane', rank: 3 });
    expect(urbanStreetRoleRank({ kind: 'minor', width: 4, urban: { role: 'lane', rank: 3 } })).toEqual({ role: 'street', rank: 3 });
  });

  it('offers to keep buildings when only accesses near a town change', () => {
    const before = world([road([p(0, 200), p(400, 200)])], [{ key: 'town', center: p(420, 200) }]),
      after = world([road([p(0, 200), p(200, 260), p(400, 200)])], [{ key: 'town', center: p(420, 200) }]);
    expect(roadRebuildPlan(before, before)).toEqual([]);
    expect(roadRebuildPlan(before, after)).toEqual([{ key: 'town', blocks: 0, internal: false, keepBuildings: true }]);
  });

  it('translates every new reason into French', () => {
    const fr = new Map(roadEditorMessages.map(m => [m[0], m[1]]));
    for (const key of ['Dead end: this road stops without reaching a place, a junction or the map edge.', 'Keep buildings and adapt accesses', 'Width must be between 0.5 and 60 m.']) expect(fr.get(key)).toBeTruthy();
  });
});
