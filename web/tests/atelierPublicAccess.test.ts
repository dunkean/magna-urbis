import { describe, expect, it } from 'vitest';
import { Rng } from '../src/gen/core/rng';
import { complexForm } from '../src/v2/atelier/complexForms';
import { polygonArea } from '../src/gen/core/geom';
import { propose } from '../src/v2/atelier/propose';
import { accessGraph, accessIssues } from '../src/v2/atelier/accessGraph';
import type { Design, PlanStorey } from '../src/v2/atelier/types';

// Outline only. Two courts, clipped towers, narrow bridges and tiny
// remnants left by successive Boolean operations in the editor.
const wings = [
  [
    [-22, 1],
    [-18, -3],
    [-18, -7],
    [-10, -7],
    [-10, -2],
    [-7, -2],
    [-7, 28.5],
    [-9.5, 28.5],
    [-11.5, 30.5],
    [-11.5, 33.5],
    [-11, 34],
    [-18, 34],
    [-17.5, 33.5],
    [-17.5, 30.5],
    [-19.5, 28.5],
    [-22, 28.5],
  ],
  [
    [-10, -12],
    [4, -12],
    [4, -10],
    [10, -10],
    [10, -12],
    [18, -12],
    [18, -8],
    [17, -8],
    [17, -6],
    [13, -6],
    [13, -2],
    [-10, -2],
  ],
  [
    [13, -6],
    [17, -6],
    [17, -3],
    [19, -3],
    [19, 17],
    [18, 16],
    [13, 17],
  ],
  [
    [-7, 17],
    [13, 17],
    [11, 19],
    [11, 23],
    [-7, 23],
  ],
  [
    [-35, -15],
    [-34, -15],
    [-35, -14],
  ],
  [
    [-38, -19.5],
    [-36.5, -18],
    [-32, -17],
    [-34, -15],
    [-38, -15],
  ],
  [
    [-32, -17],
    [-28, -21.5],
    [-28, -26.5],
    [-28.5, -27],
    [4, -27],
    [4, -15],
    [-22, -15],
    [-24, -17],
  ],
  [
    [-4, -31.5],
    [-3.5, -31],
    [3.5, -31],
    [6, -33.5],
    [6, -27],
    [-4, -27],
  ],
  [
    [7, -32],
    [26.5, -32],
    [26, -31.5],
    [26, -24.5],
    [27.5, -23],
    [10, -23],
    [10, -27],
    [7, -27],
  ],
  [
    [29, -21.5],
    [30.5, -20],
    [35, -20.6],
    [35, -17],
    [38, -17],
    [38, -8],
    [35, -12],
    [31, -12],
    [29, -8],
  ],
  [
    [4, -27],
    [10, -27],
    [10, -10],
    [4, -10],
  ],
  [
    [17, -8],
    [29, -8],
    [28, -5],
    [31, -3],
    [17, -3],
  ],
  [
    [35, -20.6],
    [38, -21],
    [51.5, -21],
    [51, -20.5],
    [51, -17.5],
    [51.5, -17],
    [35, -17],
  ],
  [
    [-38, -11],
    [-32, -17],
    [-24, -17],
    [-18, -11],
    [-18, -3],
    [-24, 3],
    [-32, 3],
    [-38, -3],
  ],
  [
    [-40, -26.5],
    [-36.5, -30],
    [-31.5, -30],
    [-28, -26.5],
    [-28, -21.5],
    [-32, -17],
    [-36.5, -18],
    [-40, -21.5],
  ],
  [
    [-8, -42.5],
    [-3.5, -47],
    [3.5, -47],
    [8, -42.5],
    [8, -35.5],
    [3.5, -31],
    [-3.5, -31],
    [-8, -35.5],
  ],
  [
    [26, -31.5],
    [30.5, -36],
    [37.5, -36],
    [42, -31.5],
    [42, -24.5],
    [38, -21],
    [30.5, -20],
    [26, -24.5],
  ],
  [
    [29, -8],
    [31, -12],
    [35, -12],
    [38, -8],
    [38, -5],
    [35, -2],
    [31, -3],
    [28, -5],
  ],
  [
    [11, 19],
    [13, 17],
    [18, 16],
    [21, 19],
    [21, 23],
    [18, 26],
    [14, 26],
    [11, 23],
  ],
  [
    [51, -20.5],
    [53.5, -23],
    [56.5, -23],
    [59, -20.5],
    [59, -17.5],
    [56.5, -15],
    [53.5, -15],
    [51, -17.5],
  ],
  [
    [-24.5, 30.5],
    [-22.5, 28.5],
    [-19.5, 28.5],
    [-17.5, 30.5],
    [-17.5, 33.5],
    [-19.5, 35.5],
    [-22, 34],
    [-24.5, 33.5],
  ],
  [
    [-11.5, 30.5],
    [-9.5, 28.5],
    [-6.5, 28.5],
    [-4.5, 30.5],
    [-4.5, 33.5],
    [-7, 34],
    [-9.5, 35.5],
    [-11.5, 33.5],
  ],
];

function academy(outlines: number[][][]): Design {
  const parts = outlines.map((points, i) => ({ id: String(i), outer: points.map(([x, y]) => ({ x, y })), holes: [], roof: 'auto' as const, turn: 0, pitch: 30 }));
  return { version: 1, name: 'Collège', role: 'civic.academy', seed: 104, culture: 'european-organic', levels: [0, 1].map(i => ({ id: String(i), parts: structuredClone(parts), windows: 'auto', seed: 0, height: 4 })) };
}

describe('Public routes in the workshop', () => {
  it('does not count a supply closet, a classroom or a service exit as a connection', () => {
    const s: PlanStorey = { stairs: [], hearths: [], windows: [], doors: [], rooms: [] };
    for (let i = 0; i < 3; i++) {
      const x = i * 4;
      const outline = [
        { x, y: 0 },
        { x: x + 4, y: 0 },
        { x: x + 4, y: 4 },
        { x, y: 4 },
      ];
      s.rooms.push({ outline, kind: i === 1 ? 'store' : 'passage', body: 0, area: Math.abs(polygonArea(outline)) });
      s.doors.push({ rooms: [i, i ? i - 1 : null], at: { x, y: 2 }, front: !i, width: 1, along: { x: 0, y: 1 } });
    }
    s.doors.push({ ...s.doors[0], at: { x: 12, y: 2 }, rooms: [2, null], front: false });
    expect(accessIssues(accessGraph([s])[0]).disconnected.map(n => n.index)).toEqual([2]);
    s.rooms[1].kind = 'parlour';
    s.rooms[1].purpose = 'classroom';
    expect(accessGraph([s])[0][2].depth).toBe(Infinity);
    s.rooms[1].kind = 'passage';
    delete s.rooms[1].purpose;
    expect(accessGraph([s])[0][2].depth).toBe(2);
  });
  it('keeps the public landing over the same gallery where the side wing rises alone', async () => {
    for (const seed of [20, 35]) {
      const d = { ...academy([]), seed, ...complexForm('campus.dormitories', 46, 54, new Rng(seed), 0.6) };
      const { plan } = await propose(d);
      expect(plan.storeys).toHaveLength(3);
      for (const nodes of accessGraph(plan.storeys)) {
        const issues = accessIssues(nodes);
        expect(issues.disconnected.map(n => n.index)).toEqual([]);
        expect(issues.privateStairs.map(n => n.index)).toEqual([]);
        expect(issues.indirect.map(n => n.index)).toEqual([]);
      }
    }
  });
  it('serves both floors of the irregular academy when all teaching and sleeping rooms are closed', async () => {
    const { plan, warnings } = await propose(academy(wings));
    const [ground, upper] = plan.storeys;
    expect(
      ground.doors.filter(d => d.rooms[1] === null),
      warnings.join(' '),
    ).toHaveLength(1);
    expect(upper.stairs.length).toBeGreaterThan(0);
    for (const nodes of accessGraph(plan.storeys)) {
      const issues = accessIssues(nodes);
      const passages = nodes.filter(n => n.room.kind === 'passage');
      expect(passages.length).toBeGreaterThan(2);
      const area = nodes.reduce((sum, n) => sum + n.room.area, 0);
      expect(passages.reduce((sum, n) => sum + n.room.area, 0) / area).toBeLessThan(0.43);
      expect(
        issues.disconnected.map(n => n.index),
        warnings.join(' '),
      ).toEqual([]);
      expect(issues.privateStairs.map(n => n.index)).toEqual([]);
      expect(issues.indirect.map(n => n.index)).toEqual([]);
    }
    const uses = ground.rooms.map(r => r.purpose ?? r.kind);
    expect(uses).toEqual(expect.arrayContaining(['refectory', 'library', 'classroom', 'kitchen']));
    expect(uses).not.toContain('dormitory');
    expect(upper.rooms.some(r => r.kind === 'dormitory')).toBe(true);
  });
});
