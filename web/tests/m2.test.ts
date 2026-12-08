import { describe, it, expect } from 'vitest';
import { generate } from '../src/gen/pipeline';
import { renderSvg } from '../src/render/svg';
import { seaWithIslands } from '../src/render/util';
import { makeOptions, DEFAULT_ROADS, Options } from '../src/gen/options';
import { Rng } from '../src/gen/core/rng';
import { dist, distToPolyline, bbox, polygonContains, Vec2 } from '../src/gen/core/geom';
import type { World } from '../src/gen/types';
import { makeCtx } from '../src/gen/urban/context';
import { resolveMorph } from '../src/gen/urban/morphology';
import { waterContains } from '../src/gen/urban/waterland';
import { distToRing, distToSeg } from '../src/gen/geo/poly';
import type { KindedBridge } from '../src/gen/urban/streambridges';

const cases: Partial<Options>[] = [
  { seed: '1', size: 'village', relief: 'hills', coast: 'S', river: 'river' },
  { seed: '2', size: 'village', relief: 'valley', coast: 'none', river: 'major' },
  { seed: '5', size: 'village', relief: 'flat', coast: 'none', river: 'river' },
  { seed: '8', size: 'hamlet', relief: 'mountains', coast: 'none', river: 'stream' },
  { seed: '11', size: 'town', relief: 'hills', coast: 'W', river: 'none' },
];
const worlds: World[] = cases.map(c => generate(makeOptions(c)));
let chineseBridgeWorld: World | undefined;
const chineseCrossings = (): World => (chineseBridgeWorld ??= generate(makeOptions({ seed: 'p4uefz', size: 'city', culture: 'chinese', moat: 'no', settlements: 'none' })));

const waterAt = (w: World, p: Vec2): number => {
  const g = w.terrain.height;
  const x = Math.min(g.w - 1, Math.max(0, Math.floor(p.x / g.cell))),
    y = Math.min(g.h - 1, Math.max(0, Math.floor(p.y / g.cell)));
  return w.terrain.water[y * g.w + x];
};

function checkRegionalWater(w: World): void {
  for (const r of w.roads!) {
    for (let i = 1; i < r.path.length; i++) {
      const a = r.path[i - 1],
        b = r.path[i];
      const m = Math.max(1, Math.ceil(dist(a, b) / 3));
      for (let k = 0; k <= m; k++) {
        const p = { x: a.x + ((b.x - a.x) * k) / m, y: a.y + ((b.y - a.y) * k) / m };
        if (waterAt(w, p)) {
          const onBridge = w.bridges!.some(br => distToPolyline(p, [br.a, br.b]) < br.width + 2);
          // fords are allowed on brooks only (local width < 3.7 m)
          const ford = w.terrain.rivers.some(rv => {
            let best = Infinity,
              bw = 99;
            for (let q = 1; q < rv.path.length; q++) {
              const d = distToPolyline(p, [rv.path[q - 1], rv.path[q]]);
              if (d < best) {
                best = d;
                bw = Math.max(rv.width[q - 1], rv.width[q]);
              }
            }
            return best < bw / 2 + w.terrain.height.cell && bw < 3.7;
          });
          expect(onBridge || ford, `wet road sample (${p.x}, ${p.y}) must be bridged or fordable`).toBe(true);
        }
      }
    }
  }
}

function checkBridgeBanks(w: World): number {
  let urbanBanks = 0;
  for (const br of w.bridges! as KindedBridge[]) {
    if (!br.kind) {
      expect(waterAt(w, br.a)).toBe(0);
      expect(waterAt(w, br.b)).toBe(0);
      continue;
    }
    // Urban decks join exact vector banks. A 5 m raster cell can still mark
    // dry bank ground wet; extending the deck would detach its connecting streets.
    const water = makeCtx(w, resolveMorph(undefined), w.mapSize).water;
    const length = dist(br.a, br.b);
    expect(length).toBeGreaterThan(0);
    const dx = (br.b.x - br.a.x) / length,
      dy = (br.b.y - br.a.y) / length;
    const streets = w.urban!.streets;
    const own = streets.findIndex(s => s.path.length === 2 && dist(s.path[0], br.a) < 1e-6 && dist(s.path[1], br.b) < 1e-6);
    expect(own).toBeGreaterThanOrEqual(0);
    for (const [p, sign] of [
      [br.a, -1],
      [br.b, 1],
    ] as const) {
      urbanBanks++;
      if (waterContains(water, p)) expect(Math.min(...water.flatMap(ph => [ph.outer, ...ph.holes]).map(ring => distToRing(ring, p)))).toBeLessThan(1e-6);
      expect(waterContains(water, { x: p.x + sign * dx * 0.05, y: p.y + sign * dy * 0.05 })).toBe(false);
      expect(streets.some((s, i) => i !== own && s.path.some((q, j) => j > 0 && distToSeg(p, s.path[j - 1], q) < 0.05))).toBe(true);
    }
  }
  return urbanBanks;
}

function drawnWater(w: World): Vec2[][][] {
  const { coastline, islands, lakes, rivers, waterGeometry } = w.terrain;
  const sea = seaWithIslands(coastline, islands);
  const groups = [...(waterGeometry ?? sea.sea.map((outer, i) => [outer, ...sea.holes[i]])), lakes];
  // Land use cuts the tapered channel segments and their round inner joins.
  for (const { path, width } of rivers) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i];
      const length = dist(a, b);
      if (length < 1e-6) continue;
      const nx = (a.y - b.y) / length,
        ny = (b.x - a.x) / length;
      const ha = Math.max(1, width[i - 1]) / 2,
        hb = Math.max(1, width[i]) / 2;
      groups.push([
        [
          { x: a.x + nx * ha, y: a.y + ny * ha },
          { x: b.x + nx * hb, y: b.y + ny * hb },
          { x: b.x - nx * hb, y: b.y - ny * hb },
          { x: a.x - nx * ha, y: a.y - ny * ha },
        ],
      ]);
      if (i + 1 < path.length) {
        const radius = hb / Math.cos(Math.PI / 12);
        groups.push([
          Array.from({ length: 12 }, (_, j) => {
            const angle = (j * Math.PI) / 6;
            return { x: b.x + radius * Math.cos(angle), y: b.y + radius * Math.sin(angle) };
          }),
        ]);
      }
    }
  }
  return groups;
}

describe('M2 determinism', () => {
  it('site, roads and land use are reproducible', () => {
    const o = makeOptions(cases[0]);
    const a = generate(o),
      b = generate(o);
    expect(a.site!.center).toEqual(b.site!.center);
    expect(JSON.stringify(a.roads)).toBe(JSON.stringify(b.roads));
    expect(JSON.stringify(a.landuse!.areas.map(x => x.poly))).toBe(JSON.stringify(b.landuse!.areas.map(x => x.poly)));
    expect(renderSvg(a)).toBe(renderSvg(b));
  });
});

describe('site', () => {
  it('is on land, away from the border, with a finite cost field at the center', () => {
    for (const w of worlds) {
      const s = w.site!;
      expect(waterAt(w, s.center)).toBe(0);
      expect(s.center.x).toBeGreaterThan(0.2 * w.mapSize - 1);
      expect(s.center.x).toBeLessThan(0.8 * w.mapSize + 1);
      expect(s.center.y).toBeGreaterThan(0.2 * w.mapSize - 1);
      expect(s.center.y).toBeLessThan(0.8 * w.mapSize + 1);
      const g = s.cost;
      expect(g.data[Math.floor(s.center.y / g.cell) * g.w + Math.floor(s.center.x / g.cell)]).toBe(0);
      if (w.terrain.rivers.some(r => r.main)) expect(s.crossing).toBeDefined();
    }
  });
});

describe('regional roads', () => {
  it('start on the border and end at the center or on another road', () => {
    for (const w of worlds) {
      const S = w.mapSize;
      const roads = w.roads!;
      expect(roads.length).toBeGreaterThanOrEqual(Math.min(2, DEFAULT_ROADS[w.options.size]));
      let toCenter = 0;
      roads.forEach((r, i) => {
        const a = r.path[0],
          b = r.path[r.path.length - 1];
        if (r.kind !== 'track') {
          expect(Math.min(a.x, a.y, S - a.x, S - a.y)).toBeLessThan(1);
          if (dist(b, w.site!.center) < 2) toCenter++;
          else {
            const other = roads.filter((_, j) => j !== i && roads[j].kind !== 'track');
            expect(Math.min(...other.map(o => distToPolyline(b, o.path)))).toBeLessThan(2);
          }
        } else {
          const others = roads.filter((_, j) => j !== i);
          expect(Math.min(...others.map(o => distToPolyline(a, o.path)))).toBeLessThan(2);
          expect(Math.min(...others.map(o => distToPolyline(b, o.path)))).toBeLessThan(2);
        }
      });
      expect(toCenter).toBeGreaterThanOrEqual(1);
    }
  });

  it('respects the roads option', () => {
    const w = generate(makeOptions({ ...cases[2], roads: 5 }));
    expect(w.roads!.filter(r => r.kind !== 'track').length).toBeGreaterThanOrEqual(3);
    expect(w.roads!.filter(r => r.kind !== 'track').length).toBeLessThanOrEqual(5);
  });

  it('never runs through water except on bridges', () => {
    for (const w of worlds) {
      checkRegionalWater(w);
      checkBridgeBanks(w);
      // a real main river (not a brook) is bridged only a few times, all near the crossing
      const mr = w.terrain.rivers.find(rv => rv.main);
      if (!mr || Math.max(...mr.width) < 9) continue;
      const mainBridges = w.bridges!.filter(br => w.terrain.rivers.some(rv => rv.main && distToPolyline({ x: (br.a.x + br.b.x) / 2, y: (br.a.y + br.b.y) / 2 }, rv.path) < 40));
      expect(mainBridges.length).toBeLessThanOrEqual(4);
    }
  });

  it('keeps the Chinese city approach dry outside bridges or fordable brooks', () => {
    // This shared positive urban-bridge fixture also exposes an unbridged
    // regional approach. Keep that independent safety requirement visible.
    checkRegionalWater(chineseCrossings());
  });
});

describe('urban bridge banks', () => {
  it('connects real city decks to dry vector banks and their approach streets', () => {
    // The five regional fixtures no longer contain urban decks. This city has
    // six; its regional-water regression above is checked independently.
    const urbanBanks = checkBridgeBanks(chineseCrossings());
    expect(urbanBanks).toBeGreaterThan(0);
  });
});

describe('rural land use', () => {
  it('has strips inside furlongs and never overlaps water or roads', () => {
    let strips = 0;
    for (const w of worlds) {
      const rng = new Rng('lu-test');
      const roads = w.roads!;
      const water = drawnWater(w).map(rings => ({ rings, bounds: bbox(rings.flat()) }));
      const checkClear = (p: Vec2) => {
        const wet = water.some(({ rings, bounds }) => {
          if (p.x < bounds.minX || p.x > bounds.maxX || p.y < bounds.minY || p.y > bounds.maxY) return false;
          const crossings = rings.reduce((count, ring) => count + Number(polygonContains(ring, p)), 0);
          // The native overlay rounds its water cuts to the millimetre.
          return crossings % 2 === 1 && rings.every(ring => distToRing(ring, p) > 0.001);
        });
        expect(wet, `seed ${w.seed}: water at (${p.x}, ${p.y})`).toBe(false);
        expect(
          roads.some(r => distToPolyline(p, r.path) < r.width / 2),
          `seed ${w.seed}: road at (${p.x}, ${p.y})`,
        ).toBe(false);
      };
      for (const a of w.landuse!.areas) {
        const bb = bbox(a.poly);
        const pts: Vec2[] = [];
        for (let t = 0; t < 40 && pts.length < 6; t++) {
          const p = { x: rng.range(bb.minX, bb.maxX), y: rng.range(bb.minY, bb.maxY) };
          if (polygonContains(a.poly, p) && !(a.holes ?? []).some(h => polygonContains(h, p))) pts.push(p);
        }
        for (const p of pts) checkClear(p);
        for (const s of a.strips ?? []) {
          strips++;
          const c = { x: s.reduce((q, v) => q + v.x, 0) / s.length, y: s.reduce((q, v) => q + v.y, 0) / s.length };
          if (polygonContains(s, c)) checkClear(c);
        }
        if (a.kind === 'field') expect(a.stripAngle).toBeDefined();
      }
      // urban reserve is free of rural land use
      const ctr = w.site!.center;
      for (const a of w.landuse!.areas) expect(polygonContains(a.poly, ctr)).toBe(false);
    }
    expect(strips).toBeGreaterThan(20);
  });
});
