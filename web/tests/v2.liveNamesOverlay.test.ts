import { describe, expect, it, vi } from 'vitest';
import type { World } from '../src/gen/types';
import { tiltedNamesOpacity, TILTED_NAMES_FLOOR } from '../src/render/live/textLayer';
import { createNames } from '../src/render/cartography/names';
import type { CartographyContext } from '../src/render/cartography/context';
import { PALETTES } from '../src/render/styles';
import { screenProjection, type ScreenProjection } from '../src/render/world/camera';
import { onlyNamesChanged, sameMapGeometry, withNamesOf } from '../src/v2/namesOnlyWorld';
import { screenBoxDistance, screenLabelDistance, screenOf } from '../src/v2/labelPicking';
import { renameMap, retainUnchangedProducts } from '../src/v2/mapNaming';
import { defaultSettings } from '../src/v2/settings';
import { DEFAULTS } from '../src/gen/options';
import { generateNames, settlementNames } from '../src/gen/names';
import { Rng } from '../src/gen/core/rng';

type Entry = NonNullable<World['names']>['entries'][number];
const entry = (id: string, text: string, x: number, y: number, extra: Partial<Entry> = {}): Entry => ({ id, kind: 'town', text, anchor: { x, y }, forceVisible: true, ...extra }) as Entry;

function world(entries: Entry[], over: Partial<World> = {}): World {
  return {
    seed: 's',
    mapSize: 4000,
    terrain: {} as World['terrain'],
    roads: [],
    options: {} as World['options'],
    stats: {},
    settlements: [{ key: 'main', main: true, name: 'Alpha', center: { x: 1000, y: 1000 }, urban: {} } as never],
    names: { family: 'english', town: 'Alpha', entries },
    ...over,
  } as World;
}

/** The names of a cartography renderer over a fake context: placement only (no canvas drawing, no tiles). */
function namesOver(source: World) {
  const measure = { font: '', measureText: (t: string) => ({ width: t.length * 7 }) };
  const c = { deps: {}, makeCanvas: () => ({ getContext: () => measure }), overlays: { labels: true, legend: false, cartouche: false }, world: source, sourceWorld: source, pal: PALETTES.parchment, family: 'serif' } as unknown as CartographyContext;
  return { c, names: createNames(c) };
}

describe('names in the tilted view', () => {
  it('stay visible at full 3D tilt, full opacity from above', () => {
    expect(tiltedNamesOpacity(0)).toBe(1);
    expect(tiltedNamesOpacity(1)).toBeCloseTo(TILTED_NAMES_FLOOR);
    for (const rise of [0.3, 0.6, 0.9, 1]) expect(tiltedNamesOpacity(rise)).toBeGreaterThan(0.5);
  });
});

describe('names-only overlay update', () => {
  it('places the edited names anew without touching anything else, and keeps an unchanged placement', () => {
    const before = world([entry('settlement:main', 'Alpha', 2000, 2000)]);
    const { c, names } = namesOver(before);
    const view = { cx: 2000, cy: 2000, scale: 0.5 };
    names.placeText(view, 800, 600);
    const first = names.liveText();
    expect(first?.placed.map(p => p.label.text)).toEqual(['Alpha']);
    // Same names, same view: the live text keeps its revision (no glyph upload).
    names.placeText(view, 800, 600);
    expect(names.liveText()?.revision).toBe(first!.revision);

    // Rename, move the label anchor: only the labels change.
    const after = { ...before, names: { ...before.names!, entries: [entry('settlement:main', 'Beta', 2000, 2000, { labelAnchor: { x: 2100, y: 2050 } })] } };
    c.world = after;
    names.setNames(names.namesOf(after));
    names.placeText(view, 800, 600);
    const second = names.liveText()!;
    expect(second.revision).toBeGreaterThan(first!.revision);
    expect(second.placed.map(p => p.label.text)).toEqual(['Beta']);
    expect(second.placed[0].label.x).toBe(2100);
    expect(second.placed[0].label.y).toBe(2050);
    // The NameEntry id is kept through the edit (picking, drawn-label reporting).
    expect(second.placed[0].label.id).toBe('settlement:main');

    // Hidden: the label leaves the placement (an empty list is a valid placement, not a stale one).
    const hidden = { ...after, names: { ...after.names!, entries: [entry('settlement:main', 'Beta', 2000, 2000, { hidden: true, forceVisible: false })] } };
    c.world = hidden;
    names.setNames(names.namesOf(hidden));
    names.placeText(view, 800, 600);
    expect(names.lastPlaced()).toEqual([]);
  });

  it('keeps the geometry of the snapshot on screen for a rename (no background rerender)', () => {
    const previous = world([entry('settlement:main', 'Alpha', 2000, 2000)]);
    const shown = { ...previous, stats: { ...previous.stats, edited: 1 } };
    const renamed = { ...previous, settlements: previous.settlements!.map(p => ({ ...p, name: 'Beta' })), names: { ...previous.names!, entries: [entry('settlement:main', 'Beta', 2000, 2000)] } };
    expect(onlyNamesChanged(previous, renamed)).toBe(true);
    const next = withNamesOf(shown, previous, renamed)!;
    expect(next).toBeDefined();
    expect(next.terrain).toBe(shown.terrain);
    expect(next.roads).toBe(shown.roads);
    expect(next.settlements![0].urban).toBe(shown.settlements![0].urban);
    expect(next.settlements![0].name).toBe('Beta');
    expect(next.names!.entries[0].text).toBe('Beta');
    expect(next.stats.edited).toBe(1);
    expect(sameMapGeometry(shown, next)).toBe(true);
  });

  it('falls back to a whole update when the rename changed more than names', () => {
    const previous = world([entry('settlement:main', 'Alpha', 2000, 2000)]);
    const changed = { ...previous, terrain: {} as World['terrain'], names: { ...previous.names!, entries: [] } };
    expect(withNamesOf(previous, previous, changed)).toBeUndefined();
    expect(sameMapGeometry(previous, changed)).toBe(false);
  });
});

const square = (x: number, y: number) => [
  { x, y },
  { x: x + 100, y },
  { x: x + 100, y: y + 100 },
  { x, y: y + 100 },
];
function namedFixture(): World {
  const grid = { w: 8, h: 8, cell: 125, data: new Float32Array(64) };
  const source = {
    seed: 'live-names',
    mapSize: 1000,
    stats: {},
    options: { ...DEFAULTS, culture: 'bastide', language: 'auto' },
    terrain: {
      height: grid,
      slope: grid,
      water: new Uint8Array(64),
      rivers: [
        {
          id: 1,
          main: true,
          path: [
            { x: 0, y: 100 },
            { x: 1000, y: 100 },
          ],
          width: [8, 8],
        },
      ],
      lakes: [],
      seaFraction: 0,
    },
    site: { center: { x: 500, y: 500 }, reserveRadius: 100 },
    roads: [],
    settlements: [{ key: 'main', main: true, population: 3000, culture: 'bastide', center: { x: 500, y: 500 }, detail: 'main' }],
    urban: {
      population: 3000,
      footprint: [],
      quarters: [{ zone: 'core', phase: 0, poly: { outer: square(300, 300), holes: [] }, streetSpace: [] }],
      streets: [
        {
          path: [
            { x: 400, y: 500 },
            { x: 600, y: 500 },
          ],
          rank: 0,
          role: 'street',
          width: 8,
          phase: 0,
        },
      ],
      squares: [square(600, 600)],
      landmarks: [],
      sites: [{ id: 'keep', kind: 'castle', anchor: { x: 500, y: 500 }, lot: [] }],
      walls: [],
    },
  } as unknown as World;
  const root = new Rng('magna-urbis:' + source.seed);
  source.names = generateNames(source, root);
  settlementNames(source, root);
  return source;
}

describe('names-only rename through renameMap (the page path)', () => {
  it('keeps every geometry product of the pristine snapshot, so the overlay path runs on each rename', () => {
    const settings = defaultSettings();
    settings.options.culture = 'bastide';
    const previous = renameMap(namedFixture(), settings);
    const target = previous.names!.entries.find(e => e.kind === 'town' || e.kind === 'village' || e.kind === 'river')!;
    expect(target).toBeDefined();
    const before = target.text;
    const naming = (settings.naming ??= {} as never) as { labels?: Record<string, { text?: string; anchor?: { x: number; y: number } }> };
    naming.labels = { [target.id]: { text: 'Beta', anchor: { x: target.anchor.x + 20, y: target.anchor.y } } };
    const renamed = renameMap(previous, settings);
    expect(renamed.names!.entries.find(e => e.id === target.id)!.text).toBe('Beta');
    for (const key of ['terrain', 'roads', 'landuse', 'urban', 'options'] as const) expect(renamed[key]).toBe(previous[key]);
    renamed.settlements!.forEach((place, i) => expect(place.urban).toBe(previous.settlements![i].urban));
    expect(onlyNamesChanged(previous, renamed)).toBe(true);
    // The pristine snapshot itself is not written by the rename.
    expect(previous.names!.entries.find(e => e.id === target.id)!.text).toBe(before);
    const shown = { ...previous, stats: { ...previous.stats, edited: 1 } };
    const next = withNamesOf(shown, previous, renamed)!;
    expect(next).toBeDefined();
    expect(sameMapGeometry(shown, next)).toBe(true);

    // A further rename of the renamed snapshot keeps the same identity again.
    naming.labels = { [target.id]: { text: 'Gamma' } };
    const again = renameMap(renamed, settings);
    expect(again.names!.entries.find(e => e.id === target.id)!.text).toBe('Gamma');
    expect(onlyNamesChanged(renamed, again)).toBe(true);
    expect(withNamesOf(next, renamed, again)).toBeDefined();
  });

  it('keeps a real change of a copied product as a new object', () => {
    const source = namedFixture();
    const copy = { ...source, terrain: { ...source.terrain, rivers: source.terrain.rivers.map(r => ({ ...r, name: 'Other' })) }, urban: { ...source.urban!, streets: source.urban!.streets.map(s => ({ ...s })) } } as World;
    retainUnchangedProducts(copy, source);
    expect(copy.terrain).not.toBe(source.terrain);
    expect(copy.terrain.rivers[0].name).toBe('Other');
    expect(copy.urban).toBe(source.urban);
    expect(onlyNamesChanged(source, copy)).toBe(false);
  });
});

describe('label picking in screen space', () => {
  it('measures the top view in CSS pixels of the projected anchor', () => {
    const projection = screenProjection({ cx: 1000, cy: 1000, scale: 0.5 }, 800, 600);
    const click = screenOf(projection, { x: 1020, y: 1000 })!;
    expect(click[0]).toBeCloseTo(410);
    expect(screenLabelDistance(projection, click, { x: 1000, y: 1000 })).toBeCloseTo(10);
    // The letters stand beside the anchor: a click on them is on the name.
    expect(screenBoxDistance(projection, [470, 304], { x: 1000, y: 1000 }, { x0: 8, y0: -7, x1: 90, y1: 7 })).toBe(0);
    expect(screenBoxDistance(projection, [510, 300], { x: 1000, y: 1000 }, { x0: 8, y0: -7, x1: 90, y1: 7 })).toBeCloseTo(20);
    // Along a path: the distance to the projected segment.
    expect(
      screenLabelDistance(projection, click, { x: 0, y: 0 }, [
        { x: 1020, y: 900 },
        { x: 1020, y: 1100 },
      ]),
    ).toBeCloseTo(0);
  });

  it('uses the perspective projection of a tilted view and ignores points behind the eye', () => {
    // A perspective stand-in: the far half of the ground is squeezed, points beyond y = 2000 are behind the eye.
    const project = vi.fn((x: number, y: number, out: [number, number]) => {
      if (y > 2000) return false;
      const k = 1 / (1 + y / 1000);
      out[0] = 400 + (x - 1000) * k;
      out[1] = 600 - y * 0.2;
      return true;
    });
    const tilted: ScreenProjection = { tilted: true, project };
    const click = screenOf(tilted, { x: 1500, y: 1000 })!;
    expect(screenLabelDistance(tilted, click, { x: 1500, y: 1000 })).toBeCloseTo(0);
    // 500 m away on the ground, far fewer pixels at this depth than in the top view: perspective measured, not metres.
    expect(screenLabelDistance(tilted, click, { x: 1000, y: 1000 })).toBeCloseTo(250);
    expect(screenLabelDistance(tilted, click, { x: 1500, y: 2500 })).toBe(Infinity);
  });
});
