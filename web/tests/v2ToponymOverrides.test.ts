import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../src/v2/settings';
import { manualNames } from '../src/v2/toponymOverrides';
import { parseProject, serializeProject } from '../src/v2/project';
import { encodeCityCode, decodeCityCode } from '../src/v2/cityCode';
import { applyLabelEdits, labelCandidates } from '../src/v2/mapLabels';
import { hasToponymOverride, renameToponym, resetToponymAnchor, resetToponymName, setToponymHidden, setToponymVisibility, toponymHidden, toponymOverride } from '../src/v2/toponymOverrides';
import { renameMap } from '../src/v2/mapNaming';
import { DEFAULTS } from '../src/gen/options';
import type { World } from '../src/gen/types';

const base = () => {
  const s = defaultSettings();
  s.options.seed = 'f0rtyt';
  return s;
};
const town = { id: 'settlement:east', town: 'east' },
  river = { id: 'river:abc', kind: 'river' };

it('exports typed names without the other edits attached to labels', () => {
  const settings = base();
  settings.naming = { labels: { 'river:abc': { hidden: true }, 'building:1': { description: 'Castle' } } };
  renameToponym(settings, town, 'East');
  renameToponym(settings, river, 'Ouse');
  expect(manualNames(settings)).toEqual({ format: 'magna-urbis-v2-names', version: 1, places: { east: 'East' }, labels: { 'river:abc': { text: 'Ouse' } } });
  resetToponymName(settings, river);
  expect(manualNames(settings).labels).toEqual({});
  expect(settings.naming.labels?.['river:abc']?.hidden).toBe(true);
});

describe('V2 toponym overrides', () => {
  it('renames, refuses empty text, resets to the generated name and toggles visibility', () => {
    const settings = base();
    expect(renameToponym(settings, town, '  Le   Gué ')).toBe(true);
    expect(settings.naming?.places).toEqual({ east: 'Le Gué' });
    expect(renameToponym(settings, river, 'Blackwater')).toBe(true);
    expect(toponymOverride(settings, river)).toBe('Blackwater');
    expect(renameToponym(settings, river, '   ')).toBe(false);
    expect(toponymOverride(settings, river)).toBe('Blackwater');
    setToponymHidden(settings, river, true);
    expect(toponymHidden(settings, river.id)).toBe(true);
    resetToponymName(settings, river);
    // Reset touches only the name: the eye keeps its state.
    expect(settings.naming?.labels?.[river.id]).toEqual({ hidden: true });
    expect(hasToponymOverride(settings, river)).toBe(false);
    setToponymHidden(settings, river, undefined);
    expect(settings.naming?.labels?.[river.id]).toBeUndefined();
    // Typing back the generated name clears the override instead of storing a copy.
    renameToponym(settings, town, 'Eastford', 'Eastford');
    expect(settings.naming?.places?.east).toBeUndefined();
  });

  it('keeps authored names in project files and share codes', () => {
    const settings = base();
    renameToponym(settings, town, 'Le Gué');
    renameToponym(settings, river, 'Blackwater');
    setToponymHidden(settings, { id: 'hill:x' }, true);
    settings.naming!.labels!['free:note'] = { kind: 'free', text: 'Camp', anchor: { x: 1, y: 2 } };
    const restored = parseProject(serializeProject(settings)).settings;
    expect(restored.naming?.places).toEqual({ east: 'Le Gué' });
    expect(restored.naming?.labels?.[river.id]).toMatchObject({ text: 'Blackwater' });
    expect(restored.naming?.labels?.['hill:x']).toEqual({ hidden: true });
    const code = encodeCityCode(settings),
      shared = decodeCityCode(code).settings;
    expect(shared.naming?.places).toEqual({ east: 'Le Gué' });
    expect(shared.naming?.labels).toEqual({ [river.id]: { text: 'Blackwater', mode: 'label' }, 'hill:x': { hidden: true }, 'free:note': { kind: 'free', text: 'Camp', anchor: { x: 1, y: 2 } } });
    expect(settings.naming?.places).toEqual({ east: 'Le Gué' });
  });

  it('resets the name, anchor and visibility independently after reopening', () => {
    const settings = base();
    renameToponym(settings, river, 'Blackwater');
    setToponymVisibility(settings, river, 'show');
    const anchor = { x: 150, y: 200 };
    const style = { italic: true };
    Object.assign(settings.naming!.labels![river.id], { anchor, style });
    const restored = parseProject(serializeProject(settings)).settings;
    resetToponymAnchor(restored, river.id);
    expect(restored.naming?.labels?.[river.id]).toEqual({ text: 'Blackwater', mode: 'label', hidden: false, style });
    resetToponymName(restored, river);
    expect(restored.naming?.labels?.[river.id]).toEqual({ hidden: false, style });
    setToponymVisibility(restored, river, 'auto');
    expect(restored.naming?.labels?.[river.id]).toEqual({ style });
  });

  it('survives a change of toponym culture; reset gives the name of the current culture', () => {
    const grid = { w: 24, h: 24, cell: 50, data: new Float32Array(576) };
    const source = {
      seed: 'overrides',
      mapSize: 1200,
      stats: {},
      options: { ...DEFAULTS, culture: 'bastide', language: 'auto' },
      terrain: {
        height: grid,
        slope: grid,
        water: new Uint8Array(576).fill(1),
        seaFraction: 0.5,
        lakes: [],
        rivers: [1, 2].map(id => ({
          id,
          main: id === 1,
          path: [
            { x: 0, y: id * 100 },
            { x: 1200, y: id * 100 },
          ],
          width: [8, 8],
        })),
      },
      site: { center: { x: 500, y: 500 }, reserveRadius: 100 },
      roads: [],
      settlements: [
        { key: 'main', main: true, population: 3000, culture: 'bastide', center: { x: 500, y: 500 }, detail: 'main' },
        { key: 'east', population: 500, culture: 'bastide', center: { x: 900, y: 500 } },
      ],
    } as unknown as World;
    const settings = base();
    settings.options.culture = 'bastide';
    const entry = (world: World, id: string) => world.names!.entries.find(e => e.id === id)!;
    renameToponym(settings, town, 'Le Gué');
    renameToponym(settings, { id: 'river:2', kind: 'river' }, 'My River');
    const original = renameMap(source, settings);
    settings.naming!.toponymCulture = 'japanese-jokamachi';
    const japanese = renameMap(original, settings);
    expect(japanese.settlements!.find(s => s.key === 'east')!.name).toBe('Le Gué');
    expect(entry(japanese, 'river:2').text).toBe('My River');
    expect(entry(japanese, 'river:1').parts?.profile).toBe('japanese');
    resetToponymName(settings, { id: 'river:2', kind: 'river' });
    const reset = renameMap(japanese, settings);
    expect(entry(reset, 'river:2').text).not.toBe('My River');
    expect(entry(reset, 'river:2').parts?.profile).toBe('japanese');
  });

  it('names prominent summits, offshore islands, coves and separate waters on a small map', () => {
    const w = 40,
      h = 32,
      cell = 40;
    const grid = { w, h, cell, data: new Float32Array(w * h).fill(20) };
    const water = new Uint8Array(w * h);
    const fill = (x0: number, x1: number, y0: number, y1: number, value: number) => {
      for (let y = y0; y < y1; y++) water.fill(value, y * w + x0, y * w + x1);
    };
    fill(24, w, 0, h, 1);
    fill(16, 24, 11, 15, 1);
    fill(30, 34, 10, 14, 0);
    fill(33, 36, 23, 26, 0);
    fill(36, 37, 4, 5, 0);
    fill(0, 1, 0, 1, 1);
    // Both patches qualify by area and join only at a diagonal.
    fill(6, 8, 2, 4, 1);
    fill(8, 10, 4, 6, 1);
    fill(1, 5, 5, 10, 2);
    fill(2, 4, 6, 8, 0);
    grid.data[20 * w + 9] = 100;
    grid.data[24 * w + 12] = 25;
    grid.data[20 * w + 7] = 120; // Inside the town reserve.
    const square = (x0: number, y0: number, x1: number, y1: number) => [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
    const source = {
      seed: 'name-coverage',
      mapSize: w * cell,
      stats: {},
      options: { ...DEFAULTS, culture: 'bastide', language: 'auto' },
      terrain: { height: grid, water, seaLevel: 0, lakes: [square(40, 200, 200, 400), square(80, 240, 160, 320), square(400, 480, 400.5, 480.5)], rivers: [] },
      site: { center: { x: 300, y: 820 }, reserveRadius: 40 },
      landuse: { areas: [{ kind: 'forest', poly: square(410, 410, 419, 419) }], farmsteads: [] },
      settlements: [
        { key: 'main', main: true, population: 3000, culture: 'bastide', center: { x: 300, y: 800 }, detail: 'main' },
        { key: 'east', population: 500, culture: 'japanese-jokamachi', center: { x: 800, y: 500 } },
      ],
    } as unknown as World;
    const settings = base();
    settings.options.culture = 'bastide';
    const named = renameMap(source, settings, 'fr');
    const entries = named.names!.entries;
    expect(entries.filter(entry => entry.kind === 'peak')).toMatchObject([{ anchor: { x: 380, y: 820 }, text: expect.stringMatching(/^Pic /), parts: { profile: 'french' } }]);
    const islands = entries.filter(entry => entry.kind === 'island');
    expect(islands).toHaveLength(2);
    expect(islands.every(entry => entry.parts?.profile === 'japanese' && entry.text.startsWith('Île '))).toBe(true);
    expect(entries.filter(entry => entry.kind === 'cove')).toMatchObject([{ text: expect.stringMatching(/^Anse /), parts: { profile: 'japanese' } }]);
    const seas = entries.filter(entry => entry.kind === 'sea');
    expect(seas).toHaveLength(2);
    expect(seas.some(entry => entry.anchor.x === 300 && entry.anchor.y === 140)).toBe(true);
    expect(seas.some(entry => entry.anchor.x === 20 && entry.anchor.y === 20)).toBe(false);
    expect(entries.filter(entry => entry.kind === 'lake')).toHaveLength(2);
    expect(entries.some(entry => entry.kind === 'forest')).toBe(false);
    expect(labelCandidates(named).find(candidate => candidate.kind === 'forest')).toMatchObject({ text: '', anchor: { x: 414.5, y: 414.5 } });
  });

  it('renames a generated label without pinning it', () => {
    const world = {
      names: {
        family: 'english',
        town: 'Town',
        entries: [
          {
            id: river.id,
            kind: 'river',
            text: 'Elm River',
            rank: 2,
            anchor: { x: 0, y: 0 },
            path: [
              { x: 0, y: 0 },
              { x: 5, y: 5 },
            ],
          },
        ],
      },
    } as unknown as World;
    applyLabelEdits(world, { [river.id]: { text: 'Blackwater', mode: 'label' } });
    expect(world.names!.entries[0]).toMatchObject({
      text: 'Blackwater',
      path: [
        { x: 0, y: 0 },
        { x: 5, y: 5 },
      ],
    });
    expect(world.names!.entries[0].forceVisible).toBeUndefined();
  });
});
