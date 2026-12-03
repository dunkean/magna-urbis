import { describe, expect, it, vi } from 'vitest';
import { packRivers, riverRecords, RIVER_CANDIDATES, RIVER_FP0, type RiverPack } from '../src/render/ground/modules/rivers';
import RIVERS_GLSL from '../src/render/ground/modules/waterRivers.glsl?raw';
import { RIVER_INSTANCE_FLOATS } from '../src/ui/terrain/riverProfiles';

// Seeded LCG so the synthetic network is the same on every run.
function random(seed: number) {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/** Meandering channels sampled every `step` metres, one in five up to 180 m wide, plus estuary plumes; `delta` makes half of them converge on one mouth. */
function network(width: number, rivers: number, seed: number, delta = false, step = 4): { rivers: Float32Array; estuaries: Float32Array } {
  const next = random(seed);
  const out: number[] = [];
  for (let r = 0; r < rivers; r++) {
    // Each river meanders in its own band: rivers meet at confluences, they do not cross.
    const band = width / rivers,
      y0 = (r + 0.5) * band,
      amplitude = Math.min(20 + 300 * next(), 0.3 * band),
      wavelength = 150 + 900 * next(),
      phase = next() * 6.28;
    const w = 2 + (r % 5 === 0 ? Math.min(180, 0.3 * band) * next() : 20 * next());
    // Half the rivers end in a shared delta mouth, so many channels meet within a few hundred metres.
    const mouth = delta && r % 2 === 0 ? [width * 0.8, width * 0.5] : undefined;
    let px = 0,
      py = y0;
    for (let x = step; x <= width * 0.8; x += step) {
      const t = x / (width * 0.8);
      let y = y0 + amplitude * Math.sin(phase + (6.28 * x) / wavelength);
      if (mouth) y = y * (1 - t * t) + mouth[1] * t * t;
      out.push(px, py, x, y, w, w, 1, 0, 0.2);
      px = x;
      py = y;
    }
  }
  const estuaries: number[] = [];
  for (let i = 0; i < 12; i++) estuaries.push(width * 0.8, width * 0.5, width * 0.8 + 400, width * 0.5 + (i - 6) * 40, 60, 60, 1, 0.3, -0.5);
  return { rivers: new Float32Array(out), estuaries: new Float32Array(estuaries) };
}

// The shader's lookup (riverSpan), word for word.
function candidates(pack: RiverPack, x: number, y: number, fp: number): number[] {
  const k = Math.min(pack.levels - 1, Math.max(0, Math.ceil(Math.log2(fp / RIVER_FP0) - 1e-3)));
  const base = pack.index[3 * k],
    n = pack.index[3 * k + 1];
  const cell = new Float32Array(new Uint32Array([pack.index[3 * k + 2]]).buffer)[0];
  const cx = Math.floor((x - pack.origin[0]) / cell),
    cy = Math.floor((y - pack.origin[1]) / cell);
  if (cx < 0 || cy < 0 || cx >= n || cy >= n) return [];
  const at = base + cy * n + cx;
  return Array.from(pack.index.subarray(pack.index[at], pack.index[at + 1]));
}

describe('GPU river capsule packing', () => {
  it('shares its loop bound with the shader', () => {
    expect(RIVERS_GLSL).toContain(`const int RIVER_CANDIDATES = ${RIVER_CANDIDATES};`);
  });

  it('fills only cave channels and preserves the finished capsule profiles', () => {
    const rivers = new Float32Array([10, 10, 20, 10, 6, 6, 0, 0, 0.2, 20, 10, 30, 10, 6, 6, 0.7, 0, 0.2, 30, 10, 40, 18, 6, 6, 0.7, 0, 0.2]);
    const estuaries = new Float32Array([40, 18, 50, 20, 6, 6, 0.3, 0, -0.5, 50, 20, 60, 22, 6, 6, 0.4, 0, -2]);
    const input = { x: 100, y: 200, width: 128, rivers, estuaries, regime: true, visible: true };
    const ordinary = riverRecords(input);
    const expected = ordinary.slice();
    for (let channel = 0; channel < 3; channel++) expected[channel * RIVER_INSTANCE_FLOATS + 6] = 1;
    expect(riverRecords({ ...input, cave: true })).toEqual(expected);
    expect(riverRecords(input)).toEqual(ordinary);
  });

  for (const width of [6000, 40000]) {
    it(`keeps every cell of a dense ${width / 1000} km network within the loop bound`, () => {
      const { rivers, estuaries } = network(width, width > 10000 ? 120 : 40, width, false, width > 10000 ? 16 : 4);
      const pack = packRivers({ x: -width / 2, y: -width / 2, width, rivers, estuaries, regime: true, visible: true });
      // Up to 64 m per pixel no cell is truncated; map-overview levels may keep their nearest capsules only (reported, see C-report.md).
      expect(pack.stats.truncatedByLevel.slice(0, 8).every(n => n === 0)).toBe(true);
      console.info(`rivers ${width / 1000} km: ${JSON.stringify(pack.stats)}`);
      expect(pack.stats.maxCandidates).toBeLessThanOrEqual(RIVER_CANDIDATES);
      expect(pack.indexRows).toBeLessThanOrEqual(8192);
    });
  }

  it('bounds even a pathological delta where twenty channels meet at one point', () => {
    const { rivers, estuaries } = network(6000, 40, 11, true);
    const pack = packRivers({ x: 0, y: 0, width: 6000, rivers, estuaries, regime: true, visible: true });
    expect(pack.stats.maxCandidates).toBeLessThanOrEqual(RIVER_CANDIDATES);
  });

  it('retains the water under a bridge near the edge of a crowded overview cell', () => {
    const rivers = [140, 300, 160, 300, 15, 15, 1, 0, 0];
    for (let i = 0; i < 140; i++) {
      const x = 490 + (i % 14) * 2,
        y = 480 + Math.floor(i / 14) * 3;
      rivers.push(x, y, x + 1, y + 1, 2, 2, 1, 0, 0);
    }
    const pack = packRivers({ x: 0, y: 0, width: 6000, rivers: Float32Array.from(rivers), regime: true, visible: true });
    for (const fp of [64, 64.1, 128]) {
      expect(candidates(pack, 150, 300, fp).some(id => pack.capsules[12 * id] === 140)).toBe(true);
    }
  });

  it('gives a pixel every capsule of its level within reach', () => {
    const width = 6000;
    const { rivers, estuaries } = network(width, 20, 7);
    const pack = packRivers({ x: 0, y: 0, width, rivers, estuaries, regime: true, visible: true });
    const next = random(3);
    const c = pack.capsules;
    let checked = 0;
    for (let trial = 0; trial < 2000; trial++) {
      const fp = RIVER_FP0 * 2 ** (next() * 7);
      // Points near the network, where misses would show.
      const at0 = 12 * Math.floor(next() * pack.levelCapsules[0][1]);
      // Inside the map: pixels outside it are not water-shaded (LandSite.inside is false there).
      const x = Math.min(width - 1e-3, Math.max(0, c[at0] + (next() - 0.5) * 60 * Math.max(1, fp))),
        y = Math.min(width - 1e-3, Math.max(0, c[at0 + 1] + (next() - 0.5) * 60 * Math.max(1, fp)));
      const found = new Set(candidates(pack, x, y, fp));
      const k = Math.min(pack.levels - 1, Math.max(0, Math.ceil(Math.log2(fp / RIVER_FP0) - 1e-3)));
      const [first, end] = pack.levelCapsules[k];
      for (let i = first; i < end; i++) {
        const at = 12 * i;
        const marker = c[at + 8],
          radius = 0.5 * Math.max(c[at + 4], c[at + 5]);
        const reach = marker < -1.5 ? radius + fp : marker < 0 ? radius + fp : radius + 1.25 * Math.min(6 * fp, Math.max(1.5 * fp, 7)) + fp;
        const dx = c[at + 2] - c[at],
          dy = c[at + 3] - c[at + 1];
        const t = Math.min(1, Math.max(0, ((x - c[at]) * dx + (y - c[at + 1]) * dy) / Math.max(dx * dx + dy * dy, 1e-12)));
        if (Math.hypot(x - c[at] - dx * t, y - c[at + 1] - dy * t) < reach) {
          expect(found.has(i)).toBe(true);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('pads screen-width channels to their 3.2 px display width (RiverWidth cartographic / thinned)', () => {
    // Narrow channels (2 m) at map footprints: the display radius 1.6 fp exceeds the physical radius by far.
    const width = 6000;
    const { rivers, estuaries } = network(width, 20, 5, false, 8);
    for (let i = 0; i < rivers.length; i += 9) rivers[i + 4] = rivers[i + 5] = 2;
    const pack = packRivers({ x: 0, y: 0, width, rivers, estuaries, regime: true, visible: true, screenWidth: true });
    const next = random(9);
    const c = pack.capsules;
    let checked = 0;
    for (let trial = 0; trial < 2000; trial++) {
      const fp = RIVER_FP0 * 2 ** (2 + next() * 5);
      const at0 = 12 * Math.floor(next() * pack.levelCapsules[0][1]);
      const x = Math.min(width - 1e-3, Math.max(0, c[at0] + (next() - 0.5) * 30 * fp)),
        y = Math.min(width - 1e-3, Math.max(0, c[at0 + 1] + (next() - 0.5) * 30 * fp));
      const found = new Set(candidates(pack, x, y, fp));
      const k = Math.min(pack.levels - 1, Math.max(0, Math.ceil(Math.log2(fp / RIVER_FP0) - 1e-3)));
      const [first, end] = pack.levelCapsules[k];
      for (let i = first; i < end; i++) {
        const at = 12 * i;
        if (c[at + 8] < 0) continue;
        const display = Math.max(0.5 * Math.max(c[at + 4], c[at + 5]), 1.6 * fp);
        const reach = display + 1.25 * Math.min(6 * fp, Math.max(1.5 * fp, 7)) + fp;
        const dx = c[at + 2] - c[at],
          dy = c[at + 3] - c[at + 1];
        const t = Math.min(1, Math.max(0, ((x - c[at]) * dx + (y - c[at + 1]) * dy) / Math.max(dx * dx + dy * dy, 1e-12)));
        if (Math.hypot(x - c[at] - dx * t, y - c[at + 1] - dy * t) < reach) {
          expect(found.has(i)).toBe(true);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('packs nothing when water is hidden', () => {
    const { rivers } = network(6000, 2, 1);
    expect(packRivers({ x: 0, y: 0, width: 6000, rivers, regime: true, visible: false }).levels).toBe(0);
  });

  it('reports truncated cells of a dense map at root scale once per pack', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const marks = performance.getEntriesByName('ground-rivers:truncated').length;
    try {
      // 160 rivers in 40 km: the overview levels (256 m/px and coarser) see more capsules per cell than the loop bound.
      const { rivers, estuaries } = network(40000, 160, 9, false, 16);
      const pack = packRivers({ x: 0, y: 0, width: 40000, rivers, estuaries, regime: true, visible: true });
      expect(pack.stats.truncatedCells).toBeGreaterThan(0);
      expect(pack.stats.maxCandidates).toBeLessThanOrEqual(RIVER_CANDIDATES);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain(`exceed ${RIVER_CANDIDATES} capsules`);
      expect(performance.getEntriesByName('ground-rivers:truncated').length).toBe(marks + 1);
    } finally {
      warn.mockRestore();
    }
  });
});
