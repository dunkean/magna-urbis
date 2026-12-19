import { describe, expect, it } from 'vitest';
import type { NameEntry } from '../../src/gen/names/types';
import type { World } from '../../src/gen/types';
import { presentMapNames, refreshMapLabelPresentation, restoreMapNames } from '../../src/v2/mapNaming';
import { defaultSettings } from '../../src/v2/settings';

function editedNetwork() {
  const path = [
    { x: 780, y: 920 },
    { x: 2600, y: 2900 },
  ];
  const unnamed = [
    { x: 1640, y: 1510 },
    { x: 2300, y: 1750 },
  ];
  const road: NameEntry = { id: 'road:preserved', kind: 'road', text: 'Alder Road', rank: 0, anchor: path[0], path, parts: { kind: 'road', proper: 'Alder', cultural: 'Alder Road', opaque: false } };
  const settings = defaultSettings();
  const world = {
    options: settings.options,
    roads: [
      { path, kind: 'minor', width: 4 },
      { path: unnamed, kind: 'track', width: 3 },
    ],
    terrain: { rivers: [{ id: 1_000_000, path: unnamed, width: [4, 4] }] },
    names: { family: 'english', town: 'Saved Town', entries: [road] },
    stats: {},
  } as unknown as World;
  return { world, settings, road };
}

describe('saved names after direct network edits', () => {
  it('keeps the recorded set of names even when the map gained roads and rivers', () => {
    const { world, settings, road } = editedNetwork();
    const reopened = restoreMapNames(structuredClone(world), settings, 'en');
    expect(reopened.names).toEqual(world.names);
    expect(reopened.names?.entries.map(entry => entry.id)).toEqual([road.id]);
    expect(reopened.roads).toEqual(world.roads);
    expect(reopened.terrain.rivers).toEqual(world.terrain.rivers);
    const french = presentMapNames(reopened, 'fr');
    expect(french.names?.entries[0]).toMatchObject({ id: road.id, text: expect.stringContaining('Alder'), path: road.path });
    expect(french.names?.entries[0].text).toMatch(/^Route/);
    expect(reopened.names?.entries[0].text).toBe('Alder Road');
  });

  it('retains the saved name and geometry when moving, showing and resetting its label', () => {
    const { world, settings, road } = editedNetwork();
    const anchor = { x: 1234, y: 1456 };
    settings.naming = { labels: { [road.id]: { anchor, hidden: false } } };
    const shown = refreshMapLabelPresentation(world, settings);
    expect(shown.names?.entries).toEqual([expect.objectContaining({ id: road.id, text: road.text, path: road.path, labelAnchor: anchor, forceVisible: true })]);
    expect(shown.roads).toBe(world.roads);
    expect(shown.terrain).toBe(world.terrain);
    expect(restoreMapNames(shown, settings, 'en').names?.entries).toEqual(shown.names?.entries);

    delete settings.naming.labels![road.id];
    const reset = refreshMapLabelPresentation(shown, settings);
    expect(reset.names?.entries[0]).toMatchObject({ id: road.id, text: road.text, path: road.path, labelAnchor: undefined, forceVisible: undefined });
  });
});
