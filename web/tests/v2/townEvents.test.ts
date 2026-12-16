import { defaultSettings } from '../../src/v2/settings';
import { continueBurg } from '../../src/v2/externalCity/fmgContinuation';
import { describe, expect, it } from 'vitest';
import type { Layout, Partition } from '../../../rust/bridge/urban';
import { defaultLayoutConfig, defaultParcelConfig, normalizeLayoutConfig } from '../../../rust/bridge/urbanConfig';
import { datedParcelUses, houseAnchor, planWithEvents } from '../../src/v2/townEvents';
import { appendLeg, drawnCircuitKey, historyAt, removeTownEvent, selectLeg, selectPopulation, withEvent } from '../../src/v2/townTimeline';
import { validTownGrowth, setTownGrowth } from '../../src/v2/townGrowth';
import type { TownGrowth, V2Settings } from '../../src/v2/contracts';
import { pointInRing } from '../../src/gen/geo/poly';

const village = { from: 200, target: 20000 };
const church = { leg: 0, population: 15000, kind: 'use', role: 'worship.parish', parcelId: 'old', x: 3, y: 2 } as const;
const built = withEvent(village, church);
const declined = appendLeg(built, 2000);
const aged = withEvent(declined, { leg: 1, population: 6000, kind: 'weather', exposure: 0.7 });
const recovered = appendLeg(aged, 14000);

describe('chronological milestones', () => {
  it('distinguishes browsing before a foundation from arriving at the same population after it', () => {
    expect(historyAt(selectLeg(recovered, 0, 14999)).uses).toEqual([]);
    expect(historyAt(selectLeg(recovered, 0, 15000)).uses).toEqual([church]);
    for (const leg of [0, 1, 2]) {
      const state = historyAt(selectLeg(recovered, leg, 6000));
      expect(state.peak).toBe(leg ? 20000 : 6000);
      expect(state.uses).toHaveLength(leg ? 1 : 0);
      expect(state.occupation.find(o => o.abandonment > 0)?.abandonment).toBe(leg ? 0.7 : undefined);
    }
    expect(historyAt(selectLeg(recovered, 1, 6001)).occupation.filter(o => o.abandonment > 0).length).toBe(0);
    expect(historyAt(recovered).reached).toEqual([200, 20000, 2000, 14000]);
    expect(historyAt(selectPopulation(recovered, 9000)).reached).toEqual([200, 20000, 2000, 9000]);
  });
  it('only weathers lots empty on the event date and preserves each dose', () => {
    const later = withEvent(aged, { leg: 1, population: 3000, kind: 'weather', exposure: 0.2 });
    expect(historyAt(later).occupation).toEqual([
      { population: 6000, abandonment: 0.7 },
      { population: 3000, abandonment: 0.2 },
      { population: 2000, abandonment: 0 },
    ]);
    expect(historyAt(selectLeg(later, 1, 4000)).occupation).toEqual([
      { population: 6000, abandonment: 0.7 },
      { population: 4000, abandonment: 0 },
    ]);
  });
  it('extends the old peak after recovery, with one plan per record high', () => {
    const high = appendLeg(recovered, 26000);
    expect(historyAt(high).milestones.map(m => m.peak)).toEqual([15000, 20000]);
    expect(historyAt(selectLeg(high, 3, 15500)).milestones.map(m => m.peak)).toEqual([15000]);
  });
  it('extends the open matching burg and never replaces earlier events', () => {
    const settings = defaultSettings();
    settings.options.seed = 'fmg-7';
    setTownGrowth(settings, 'main', built);
    const hints = { source: 'azgaar-burg', seed: 'fmg-7', population: 8000, culture: 'medina' } as const;
    const place = { population: 20000, culture: 'english' };
    const next = continueBurg(settings, place, hints);
    expect(next.leg).toBe(1);
    expect(historyAt(next).uses).toEqual([church]);
    expect(historyAt(next).culture).toBe('medina');
    expect(historyAt(selectLeg(next, 0)).culture).toBeUndefined();
    expect(() => continueBurg(settings, place, { ...hints, seed: 'other' })).toThrow(/same seed/);
    expect(settings.urban?.local?.main.growth).toBe(built);
  });
  it('supports direct decline and validates saved legs, events and active stage', () => {
    const settings = { local: {} } as V2Settings;
    setTownGrowth(settings, 'main', JSON.parse(JSON.stringify(recovered)));
    expect(settings.local.main.population).toBe(14000);
    expect(validTownGrowth({ from: 20000, target: 2000, at: 4000 })).toBe(true);
    for (const bad of [
      { leg: -1 },
      { leg: 3 },
      { leg: 1, at: 500 },
      { legs: [20000] },
      { events: [{ ...church, leg: 2, population: 15000 }] },
      { events: [{ ...church, role: '__proto__' }] },
      { events: [{ ...church, x: NaN }] },
      { events: [{ kind: 'weather', exposure: 4, leg: 1, population: 6000 }] },
    ])
      expect(validTownGrowth({ ...recovered, ...bad })).toBe(false);
  });
  it('applies culture and wall operations only at their boundaries in chronological order', async () => {
    const g: TownGrowth = { ...recovered, events: [{ leg: 1, population: 12000, kind: 'wall' }, church, { leg: 0, population: 8000, kind: 'culture', culture: 'medina' }] };
    const calls: unknown[] = [];
    const layout = { culture: 'founding' } as Layout;
    const plan = await planWithEvents(200, layout, 20000, { ...defaultLayoutConfig(), culture: 'founding', fortification: 'none' }, historyAt(g).milestones, async (n, config) => {
      const from = config.growthBase!.from;
      calls.push([from, n, config.culture, config.fortification]);
      return { structure: { growth: { from } }, culture: config.culture, enclosures: config.fortification === 'wall' ? [{}] : [] } as Layout;
    });
    expect(calls).toEqual([
      [200, 8000, 'founding', 'none'],
      [8000, 15000, 'medina', 'none'],
      [15000, 20000, 'medina', 'none'],
      [20000, 20000, 'medina', 'wall'],
    ]);
    expect(plan.culture).toBe('medina');
    expect(layout.culture).toBe('founding');
    expect(historyAt(selectLeg(g, 0, 7999)).milestones).toEqual([]);
    expect(historyAt(selectLeg(g, 0, 8000))).toMatchObject({ culture: 'medina', milestones: [] });
  });
  it('sends a drawn circuit only at its event, then carries the built enclosure into later stages', async () => {
    const path = [
      { x: 10, y: 10 },
      { x: 80, y: 10 },
      { x: 40, y: 90 },
    ];
    const event = { leg: 0, population: 1200, kind: 'wall', path } as const;
    const g = withEvent(village, event);
    expect(validTownGrowth(g)).toBe(true);
    expect(validTownGrowth(withEvent(g, { ...event, path: path.slice(1) }))).toBe(false);
    expect(validTownGrowth(withEvent(g, { ...event, remove: 'outer-0' }))).toBe(false);
    expect(validTownGrowth(withEvent(g, { ...event, path: [...path, { x: 0, y: Infinity }] }))).toBe(false);
    expect(historyAt(selectLeg(g, 0, 1199)).milestones).toEqual([]);
    const calls: unknown[] = [];
    const result = await planWithEvents(200, {} as Layout, 20000, defaultLayoutConfig(), historyAt(g).milestones, async (n, config) => {
      const { from, layout } = config.growthBase!;
      calls.push([from, n, normalizeLayoutConfig(config, true).growthCircuit]);
      return { structure: { growth: { from } }, enclosures: config.growthCircuit ? [{ path: [...path, path[0]] }] : layout.enclosures } as Layout;
    });
    expect(calls).toEqual([
      [200, 1200, undefined],
      [1200, 1200, path],
      [1200, 20000, undefined],
    ]);
    expect(result.enclosures?.[0].path).toEqual([...path, path[0]]);
    expect(result.enclosures?.[0].edit_key).toBe(drawnCircuitKey(event));
    const later = withEvent(g, { leg: 0, population: 5000, kind: 'wall', remove: drawnCircuitKey(event) });
    expect(removeTownEvent(later, event).events).toEqual([]);
    expect(withEvent(g, { ...event, path: path.slice().reverse() }).events).toHaveLength(1);
    expect(withEvent(g, { kind: 'wall', leg: 0, population: 1200 }).events).toHaveLength(2);
  });
  it('requires an interior match after subdivision, even when a native ID is reused', () => {
    const lot = (id: string, x: number) => ({
      id,
      shape: {
        outer: [
          { x, y: 0 },
          { x: x + 6, y: 0 },
          { x: x + 6, y: 6 },
          { x, y: 6 },
        ],
        holes: [],
      },
    });
    const partition: Partition = { key: 'main', warnings: [], parcels: [lot('old', 10), lot('child', 0)].map(p => ({ ...p, block: 0, rank: 0, front: null, axis: { x: 1, y: 0 }, use: 'plot' })) };
    const config = defaultParcelConfig();
    expect([...datedParcelUses([church], partition, config).roles]).toEqual([['child', 'worship.parish']]);
    expect(() => datedParcelUses([{ ...church, x: 55 }], partition, config)).toThrow(/surviving/);
    const poly = [
      [0, 0],
      [6, 0],
      [6, 6],
      [4, 6],
      [4, 1],
      [1, 1],
      [1, 6],
      [0, 6],
    ].map(([x, y]) => ({ x, y }));
    expect(pointInRing(poly, houseAnchor(poly))).toBe(true);
  });
});
