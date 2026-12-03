import { approachMask } from '../src/render/cartography/approachMask';
import { RecOnlyPath2D } from '../src/render/gpu/path';
import type { Layout } from '../../rust/bridge/urban';
import { riverBank } from '../../rust/bridge/hydrologyRender';
import { describe, expect, it } from 'vitest';
import type { PathGeometry } from '../src/render/gpu/contract';
import { DISC_STRIDE, JOIN_STRIDE, SEGMENT_STRIDE, STROKE_CLOSED, STROKE_DOT, STROKE_END, STROKE_START, EVENODD, NONZERO, fillFans, fillMesh, strokeSegments, type StrokeOptions } from '../src/render/gpu/tessellate';

function geometry(points: number[], starts: number[], closed: number[]): PathGeometry {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    x0 = Math.min(x0, points[i]);
    y0 = Math.min(y0, points[i + 1]);
    x1 = Math.max(x1, points[i]);
    y1 = Math.max(y1, points[i + 1]);
  }
  return { points: new Float32Array(points), starts: new Uint32Array(starts), closed: new Uint8Array(closed), bbox: [x0, y0, x1, y1] };
}
const options: StrokeOptions = { width: 2, cap: 'butt', join: 'round', miterLimit: 10 };
function signedArea(fans: Float32Array): number {
  let area = 0;
  for (let i = 0; i < fans.length; i += 6) area += ((fans[i + 2] - fans[i]) * (fans[i + 5] - fans[i + 1]) - (fans[i + 3] - fans[i + 1]) * (fans[i + 4] - fans[i])) / 2;
  return area;
}

describe('GPU stencil fans', () => {
  it('preserves signed winding of a square and its hole, even for open subpaths', () => {
    const g = geometry([0, 0, 10, 0, 10, 10, 0, 10, 3, 3, 3, 7, 7, 7, 7, 3], [0, 4, 8], [0, 1]);
    const fans = fillFans(g);
    expect(fans).toBeInstanceOf(Float32Array);
    expect(fans.length).toBe(4 * 6);
    expect(Array.from(fans.slice(0, 12))).toEqual([0, 0, 10, 0, 10, 10, 0, 0, 10, 10, 0, 10]);
    expect(signedArea(fans)).toBe(100 - 16);
    expect(signedArea(fans.slice(12))).toBe(-16);
  });
  it('ignores subpaths with fewer than three points', () => {
    expect(fillFans(geometry([1, 2, 3, 4, 5, 6], [0, 0, 1, 3], [0, 0, 0])).length).toBe(0);
    expect(fillFans(geometry([], [0], [])).length).toBe(0);
  });
});

/** Winding of the fans at (x, y), and how many solid triangles cover it. */
function winding(fans: Float32Array, x: number, y: number): number {
  let w = 0;
  for (let i = 0; i < fans.length; i += 6) {
    const s = Math.sign((fans[i + 2] - fans[i]) * (fans[i + 5] - fans[i + 1]) - (fans[i + 3] - fans[i + 1]) * (fans[i + 4] - fans[i]));
    let inside = true;
    for (let k = 0; k < 3; k++) {
      const ax = fans[i + k * 2],
        ay = fans[i + k * 2 + 1],
        bx = fans[i + ((k + 1) % 3) * 2],
        by = fans[i + ((k + 1) % 3) * 2 + 1];
      if (s * ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) <= 0) inside = false;
    }
    if (inside) w += s;
  }
  return w;
}
const square = (x: number, y: number, size: number, clockwise = false): number[] => (clockwise ? [x, y, x, y + size, x + size, y + size, x + size, y] : [x, y, x + size, y, x + size, y + size, x, y + size]);

describe('GPU solid fills', () => {
  it('triangulates a lake with an island and a pond on the island, exactly as both fill rules', () => {
    const g = geometry([...square(0, 0, 100), ...square(20, 20, 60, true), ...square(40, 40, 20)], [0, 4, 8, 12], [1, 1, 1]);
    const mesh = fillMesh(g),
      fans = fillFans(g);
    expect(mesh.solid).toBe('both');
    for (let y = 0.5; y < 100; y += 3.7)
      for (let x = 0.5; x < 100; x += 3.3) {
        const n = Math.abs(winding(mesh.data, x, y));
        expect(n).toBeLessThanOrEqual(1);
        expect(n).toBe(winding(fans, x, y) !== 0 ? 1 : 0);
      }
    expect(Math.abs(signedArea(mesh.data))).toBeCloseTo(100 * 100 - 60 * 60 + 20 * 20, 6);
  });
  it('fills disjoint rings and multipolygons, and ignores degenerate subpaths', () => {
    const mesh = fillMesh(geometry([...square(0, 0, 10), ...square(20, 0, 10, true), 1, 1, 2, 2], [0, 4, 8, 10], [1, 1, 0]));
    expect(mesh.solid).toBe('both');
    expect(mesh.data.length).toBe(4 * 6);
  });
  it('fills rings that only share vertices: corner-to-corner siblings and an island touching its lake', () => {
    const corners = fillMesh(geometry([...square(0, 0, 10), ...square(10, 10, 10)], [0, 4, 8], [1, 1]));
    expect(corners.solid).toBe('both');
    expect(Math.abs(signedArea(corners.data))).toBeCloseTo(200, 6);
    const island = [10, 10, 7, 9, 5, 5, 9, 7];
    const g = geometry([...square(0, 0, 10), ...island], [0, 4, 8], [1, 1]),
      mesh = fillMesh(g, true, EVENODD),
      fans = fillFans(g);
    expect(mesh.solid).toBeDefined();
    for (let y = 0.0371; y < 10; y += 0.4113)
      for (let x = 0.0193; x < 10; x += 0.3917) {
        const n = Math.abs(winding(mesh.data, x, y));
        expect(n).toBeLessThanOrEqual(1);
        expect(n).toBe(winding(fans, x, y) & 1);
      }
  });
  it('keeps collinear ring vertices as triangle corners (no T-junctions against a neighbour)', () => {
    const ring = [0, 0, 2.5, 0, 5, 0, 7.5, 0, 10, 0, 10, 4, 10, 10, 6, 10, 0, 10, 0, 5];
    const mesh = fillMesh(geometry(ring, [0, 10], [1]));
    expect(mesh.solid).toBe('both');
    expect(Math.abs(signedArea(mesh.data))).toBeCloseTo(100, 6);
    const corners = new Set<string>();
    for (let i = 0; i < mesh.data.length; i += 2) corners.add(mesh.data[i] + ',' + mesh.data[i + 1]);
    for (let i = 0; i < ring.length; i += 2) expect(corners.has(ring[i] + ',' + ring[i + 1])).toBe(true);
    for (let y = 0.0371; y < 10; y += 0.4113) for (let x = 0.0193; x < 10; x += 0.3917) expect(Math.abs(winding(mesh.data, x, y))).toBe(1);
  });
  it('keeps the stencil fan for crossing, touching or same-orientation nested rings', () => {
    // Bow tie.
    expect(fillMesh(geometry([0, 0, 10, 10, 10, 0, 0, 10], [0, 4], [1])).solid).toBeUndefined();
    // Two squares sharing an edge.
    expect(fillMesh(geometry([...square(0, 0, 10), ...square(10, 0, 10)], [0, 4, 8], [1, 1])).solid).toBeUndefined();
    // Nested in the same orientation: nonzero fills the inner square, evenodd does not.
    expect(fillMesh(geometry([...square(0, 0, 10), ...square(2, 2, 4)], [0, 4, 8], [1, 1])).solid).toBeUndefined();
    // ...but a mesh for one rule serves that rule.
    const nested = geometry([...square(0, 0, 10), ...square(2, 2, 4)], [0, 4, 8], [1, 1]);
    expect(fillMesh(nested, true, EVENODD).solid).toBe('evenodd');
    expect(Math.abs(signedArea(fillMesh(nested, true, EVENODD).data))).toBeCloseTo(84, 6);
    expect(fillMesh(nested, true, NONZERO).solid).toBe('nonzero');
    expect(Math.abs(signedArea(fillMesh(nested, true, NONZERO).data))).toBeCloseTo(100, 6);
    // Overlapping rings.
    const crossing = geometry([...square(0, 0, 10), ...square(5, 5, 10)], [0, 4, 8], [1, 1]);
    const mesh = fillMesh(crossing);
    expect(mesh.solid).toBeUndefined();
    expect(mesh.compact).toBe(true);
    // Each ring then adds its own winding: the same winding as the fans at every point.
    const fans = fillFans(crossing);
    for (let y = -2.3; y < 17; y += 1.1) for (let x = -2.1; x < 17; x += 1.3) expect(winding(mesh.data, x, y)).toBe(winding(fans, x, y));
  });
  it('resolves a crossing bank and overlapping shores to one coverage per filled point', () => {
    const bank = geometry([0, 0, 10, 10, 10, 0, 0, 10], [0, 4], [1]);
    const shores = geometry([...square(0, 0, 10), ...square(5, 5, 10)], [0, 4, 8], [1, 1]);
    const opposed = geometry([...square(0, 0, 10), ...square(5, 5, 10, true)], [0, 4, 8], [1, 1]);
    const twice = geometry([...square(0, 0, 10), ...square(0, 0, 10)], [0, 8], [1]);
    for (const [g, rule, area] of [
      [bank, NONZERO, 50],
      [shores, NONZERO, 175],
      [shores, EVENODD, 150],
      [opposed, NONZERO, 150],
      [twice, EVENODD, 0],
      [twice, NONZERO, 100],
    ] as const) {
      const mesh = fillMesh(g, true, rule),
        reference = fillFans(g);
      expect(mesh.solid).toBe(rule === NONZERO ? 'nonzero' : 'evenodd');
      expect(Math.abs(signedArea(mesh.data))).toBeCloseTo(area);
      for (let x = 0.17; x < 15; x += 0.87)
        for (let y = 0.39; y < 15; y += 0.93) {
          const w = Math.abs(winding(reference, x, y));
          expect(Math.abs(winding(mesh.data, x, y))).toBe(rule === NONZERO ? Number(w > 0) : w % 2);
        }
    }
  });
  it('gives a concave ring crossing another the winding of the fans, touching only its inside', () => {
    // A C-shaped ring (clockwise) crossed by a square, and a bow tie that keeps its fan.
    const c = [0, 0, 0, 30, 30, 30, 30, 20, 10, 20, 10, 10, 30, 10, 30, 0];
    const g = geometry([...c, ...square(20, -5, 20), 50, 0, 60, 10, 60, 0, 50, 10], [0, 8, 12, 16], [1, 1, 1]);
    const mesh = fillMesh(g),
      fans = fillFans(g);
    expect(mesh.solid).toBeUndefined();
    expect(mesh.compact).toBe(false);
    for (let y = -6.2137; y < 32; y += 0.8731) for (let x = -1.0491; x < 62; x += 1.2917) expect(winding(mesh.data, x, y)).toBe(winding(fans, x, y));
    // The C ring's earcut triangles stay within its 700 square units, where its fan sweeps the hull and back.
    let ringArea = 0;
    for (let i = 0; i < 6 * 6; i += 6) ringArea += Math.abs(signedArea(mesh.data.slice(i, i + 6)));
    expect(ringArea).toBeCloseTo(700, 6);
  });
});

describe('GPU stroke geometry', () => {
  it('records open endpoints, cumulative lengths and one round interior join', () => {
    const mesh = strokeSegments(geometry([0, 0, 3, 0, 3, 4], [0, 3], [0]), options);
    expect(mesh.segments.length).toBe(2 * SEGMENT_STRIDE);
    expect(Array.from(mesh.segments)).toEqual([0, 0, 3, 0, 0, STROKE_START, 3, 0, 3, 4, 3, STROKE_END]);
    expect(mesh.discs.length).toBe(DISC_STRIDE);
    expect(Array.from(mesh.discs)).toEqual([3, 0, 3, 0]);
    expect(mesh.triangles.length).toBe(0);
  });
  it('shares each contour extrusion across adjacent segments, including the closing edge', () => {
    const mesh = strokeSegments(geometry([0, 0, 6, 0, 4, 5], [0, 3], [1]), { ...options, contourLine: true });
    expect(mesh.discs.length + mesh.joins.length + mesh.triangles.length).toBe(0);
    expect(mesh.segments.length).toBe(24);
    for (let i = 0; i < 3; i++) {
      const a = i * 8,
        b = ((i + 1) % 3) * 8;
      expect(mesh.segments.slice(a + 6, a + 8)).toEqual(mesh.segments.slice(b + 4, b + 6));
    }
  });
  it('closes rings without endpoint caps and joins every vertex, including the seam', () => {
    const mesh = strokeSegments(geometry([0, 0, 3, 0, 3, 4, 0, 0], [0, 4], [1]), options);
    expect(mesh.segments.length).toBe(3 * SEGMENT_STRIDE);
    expect([mesh.segments[4], mesh.segments[10], mesh.segments[16]]).toEqual([0, 3, 7]);
    expect([mesh.segments[5], mesh.segments[11], mesh.segments[17]]).toEqual([STROKE_CLOSED, STROKE_CLOSED, STROKE_CLOSED]);
    expect(mesh.discs.length).toBe(3 * DISC_STRIDE);
    expect(Array.from(mesh.segments.slice(12, 16))).toEqual([3, 4, 0, 0]);
    expect(Array.from(mesh.discs.slice(0, 4))).toEqual([0, 0, 0, STROKE_CLOSED]);
  });
  it('starts dash distance at zero for each subpath and collapses duplicate points', () => {
    const mesh = strokeSegments(geometry([0, 0, 0, 0, 3, 0, 10, 10, 10, 14], [0, 3, 5], [0, 0]), options);
    expect(mesh.segments.length).toBe(2 * SEGMENT_STRIDE);
    expect([mesh.segments[4], mesh.segments[10]]).toEqual([0, 0]);
    expect([mesh.segments[5], mesh.segments[11]]).toEqual([STROKE_START | STROKE_END, STROKE_START | STROKE_END]);
    expect(mesh.discs.length).toBe(0);
  });
  it('builds a miter wedge and falls back to a bevel when the limit is exceeded', () => {
    const g = geometry([0, 0, 3, 0, 3, 4], [0, 3], [0]);
    const miter = strokeSegments(g, { ...options, join: 'miter', miterLimit: 2 });
    const fallback = strokeSegments(g, { ...options, join: 'miter', miterLimit: 1 });
    const bevel = strokeSegments(g, { ...options, join: 'bevel' });
    expect(miter.joins.length).toBe(JOIN_STRIDE);
    expect(miter.triangles.length).toBe(18); // two triangles, x,y,length
    expect(Array.from(miter.triangles.slice(6, 9))).toEqual([4, -1, 3]);
    expect(fallback.triangles.length).toBe(9);
    expect(Array.from(fallback.triangles)).toEqual(Array.from(bevel.triangles));
    expect(Array.from(fallback.triangles)).toEqual([3, 0, 3, 3, -1, 3, 4, 0, 3]);
  });
  it('chooses the exterior wedge for either turn direction', () => {
    const left = strokeSegments(geometry([0, 0, 3, 0, 3, -4], [0, 3], [0]), { ...options, join: 'miter' });
    expect(Array.from(left.triangles.slice(6, 9))).toEqual([4, 1, 3]);
    expect(Array.from(left.triangles).every(Number.isFinite)).toBe(true);
  });
  it('represents round and square zero-length cap dots and omits butt dots', () => {
    const g = geometry([5, 6, 5, 6], [0, 2], [0]);
    const round = strokeSegments(g, { ...options, cap: 'round' });
    const square = strokeSegments(g, { ...options, cap: 'square' });
    const butt = strokeSegments(g, options);
    expect(round.segments.length).toBe(0);
    expect(Array.from(round.discs)).toEqual([5, 6, 0, STROKE_DOT]);
    expect(Array.from(square.segments)).toEqual([5, 6, 5, 6, 0, STROKE_START | STROKE_END | STROKE_DOT]);
    expect(square.discs.length).toBe(0);
    expect(butt.segments.length + butt.discs.length + butt.triangles.length).toBe(0);
  });
  it('emits no geometry for empty paths or invalid widths', () => {
    const g = geometry([], [0], []);
    expect(strokeSegments(g, options).segments.length).toBe(0);
    expect(strokeSegments(geometry([0, 0, 1, 1], [0, 2], [0]), { ...options, width: 0 }).segments.length).toBe(0);
  });
});

it('excludes the native ribbon once at a regional approach, including overlapping street pieces', () => {
  const layouts = [
    {
      streets: [
        {
          path: [
            { x: 50, y: 50 },
            { x: 70, y: 50 },
            { x: 100, y: 50 },
          ],
          widths: [10, 10, 10],
          rank: 0,
          role: 'regional',
        },
        {
          path: [
            { x: 70, y: 50 },
            { x: 70, y: 90 },
          ],
          widths: [8, 8],
          rank: 1,
          role: 'approach',
        },
      ],
    },
  ] as unknown as Layout[];
  const mask = approachMask(
    {
      mapSize: 200,
      roads: [
        {
          path: [
            { x: 5, y: 50 },
            { x: 52, y: 50 },
          ],
          width: 10,
        },
      ],
    } as Parameters<typeof approachMask>[0],
    layouts,
  );
  const path = mask(RecOnlyPath2D) as RecOnlyPath2D;
  expect(mask(RecOnlyPath2D)).toBe(path);
  const fans = fillFans(path.geometry(0.1));
  for (const [x, y, inside] of [
    [43.4, 50.2, 1],
    [52.3, 50.1, 0],
    [69.8, 51.3, 0],
    [68.9, 62.2, 0],
    [78.9, 65.6, 1],
  ])
    expect(Math.abs(winding(fans, x, y)) % 2).toBe(inside);
});

it('strokes interrupted riverbanks as open banks while keeping closed water polygons', () => {
  const channel = Float32Array.of(0, 0, 4, 0, 10, 0, 4, 0, 20, 0, 4, 0, 30, 0, 4, 0);
  for (const [a, b] of [
    [0, 3],
    [2, 4],
  ]) {
    const dry = riverBank(channel, a, b, true),
      wet = riverBank(channel, a, b);
    expect(dry.match(/M/g)).toHaveLength(2);
    expect(dry).not.toContain('Z');
    expect(wet.match(/M/g)).toHaveLength(1);
    expect(wet.endsWith('Z')).toBe(true);
  }
});
