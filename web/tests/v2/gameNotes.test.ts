import { describe, expect, it } from 'vitest';
import type { MapPin, V2Settings } from '../../src/v2/contracts';
import { defaultSettings } from '../../src/v2/settings';
import { cityDebugText, decodeCityCode, encodeCityCode } from '../../src/v2/cityCode';
import { hasMastersPart, sharedSettings, validPlayersMap } from '../../src/v2/gameNotes';
import { parseProject, serializeProject } from '../../src/v2/project';
import { recipeExportRequest } from '../../src/v2/page/recipeSharing';
import { bookPage, findNotes, reordered } from '../../src/v2/beta/notes/book';
import { isRevealed, lastSession, partyAt, revealsUpTo, thinPath, wayAlong } from '../../src/v2/beta/notes/reveal';

const pins: MapPin[] = [
  { x: 10, y: 20, text: 'Inn', note: 'Good ale', secret: 'Zarathule sleeps here' },
  { x: 30, y: 40, text: 'Mirkholm lair', note: 'Nobody goes', hidden: true },
  { x: 50, y: 60, text: 'Old well', secret: 'The rope is new', unsealed: true },
];
const players = { fog: true, session: 2, reveals: [{ path: [{ x: 0, y: 0 }], radius: 100, session: 1, party: true }] };
const settings = (): V2Settings => ({ ...defaultSettings(), pins: structuredClone(pins), players: structuredClone(players) });
const LEAKS = /Zarathule|Mirkholm|Nobody goes|"players"|"reveals"/;
const bookWords = { title: 'Map', heading: 'Book', secret: 'Secret', unnamed: 'Note', lang: 'en' };

describe('the game master’s part stays home', () => {
  it('leaves the shared settings without secrets, hidden notes and fog', () => {
    const shared = sharedSettings(settings());
    expect(JSON.stringify(shared)).not.toMatch(LEAKS);
    expect(shared.pins?.map(pin => pin.text)).toEqual(['Inn', 'Old well']);
    expect(hasMastersPart(shared)).toBe(false);
  });
  it('never puts them in the share code, the debug text or the recipe', () => {
    const code = encodeCityCode(settings()),
      open = { ...settings(), pins: sharedSettings(settings()).pins, players: undefined };
    expect(code).toBe(encodeCityCode(open));
    expect(JSON.stringify(decodeCityCode(code))).not.toMatch(LEAKS);
    expect(cityDebugText(settings(), 'build')).not.toMatch(LEAKS);
    expect(JSON.stringify(recipeExportRequest(settings(), []))).not.toMatch(LEAKS);
  });
  it('prints a players’ book of what they know, with the numbers of the map', () => {
    const page = bookPage(pins, 'players', bookWords);
    expect(page).not.toMatch(LEAKS);
    expect(page).toContain('The rope is new');
    expect(page).toContain('<b>3</b>Old well');
    expect(bookPage(pins, 'master', bookWords)).toContain('Zarathule');
  });
  it('escapes what was typed', () => expect(bookPage([{ x: 0, y: 0, text: '<img src=x>' }], 'players', bookWords)).not.toContain('<img'));
});

describe('the session book', () => {
  it('finds by title and text, whatever the accents, and by what the players know', () => {
    expect(findNotes([{ x: 0, y: 0, text: 'Château' }], 'chateau')).toEqual([0]);
    expect(findNotes(pins, 'zarathule')).toEqual([0]);
    expect(findNotes(pins, '', 'secret')).toEqual([0, 1]);
    expect(findNotes(pins, '', 'known')).toEqual([2]);
  });
  it('puts a note before the place it is dropped on', () => {
    expect(reordered(['a', 'b', 'c'], 0, 3)).toEqual(['b', 'c', 'a']);
    expect(reordered(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });
});

describe('the explored country', () => {
  it('replays the sessions', () => {
    const map = { ...players, reveals: [...players.reveals, { path: [{ x: 500, y: 0 }], radius: 50, session: 2, party: true }] };
    expect(lastSession(map)).toBe(2);
    expect(revealsUpTo(map, 1)).toHaveLength(1);
    expect(partyAt(map, 1)).toEqual({ x: 0, y: 0 });
    expect(partyAt(map)).toEqual({ x: 500, y: 0 });
  });
  it('knows what is under the fog', () => {
    const along = [
      {
        path: [
          { x: 0, y: 0 },
          { x: 1000, y: 0 },
        ],
        radius: 100,
        session: 1,
      },
    ];
    expect(isRevealed(along, { x: 500, y: 90 })).toBe(true);
    expect(isRevealed(along, { x: 500, y: 110 })).toBe(false);
  });
  it('follows the bends of a road between two places', () => {
    const roads = [
        {
          path: [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 10 },
            { x: 20, y: 10 },
          ],
        },
      ],
      a = { road: 0, segment: 1, point: { x: 5, y: 0 } },
      b = { road: 0, segment: 3, point: { x: 15, y: 10 } };
    expect(wayAlong(roads, a, b)).toEqual([{ x: 10, y: 0 }, { x: 10, y: 10 }, b.point]);
    expect(wayAlong(roads, b, a)).toEqual([{ x: 10, y: 10 }, { x: 10, y: 0 }, a.point]);
  });
  it('thins a stroke but keeps its ends', () =>
    expect(
      thinPath(
        [
          { x: 0, y: 0 },
          { x: 1, y: 0 },
          { x: 2, y: 0 },
        ],
        100,
      ),
    ).toEqual([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
    ]));
  it('comes back whole from the project file', () => {
    const back = parseProject(serializeProject(settings())).settings;
    expect(back.pins).toEqual(pins);
    expect(back.players).toEqual(players);
  });
  it('refuses a broken file', () => {
    expect(validPlayersMap(players)).toBe(true);
    expect(validPlayersMap({ reveals: [{ path: [], radius: 1, session: 1 }] })).toBe(false);
    expect(validPlayersMap({ reveals: [{ path: [{ x: 0, y: null }], radius: 1, session: 1 }] })).toBe(false);
  });
});
