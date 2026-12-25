import { describe, expect, it } from 'vitest';
import type { MapPin, V2Settings } from '../../src/v2/contracts';
import { defaultSettings } from '../../src/v2/settings';
import { cityDebugText, decodeCityCode, encodeCityCode } from '../../src/v2/cityCode';
import { hasPrivatePart, sharedSettings } from '../../src/v2/gameNotes';
import { parseProject, serializeProject } from '../../src/v2/project';
import { recipeExportRequest } from '../../src/v2/page/recipeSharing';
import { bookPage, findNotes, reordered } from '../../src/v2/beta/notes/book';

const pins: MapPin[] = [
  { x: 10, y: 20, text: 'Inn', note: 'Good ale', secret: 'Zarathule sleeps here' },
  { x: 30, y: 40, text: 'Mirkholm lair', note: 'Nobody goes', hidden: true },
  { x: 50, y: 60, text: 'Old well', secret: 'The rope is new', unsealed: true },
];
const settings = (): V2Settings => ({ ...defaultSettings(), pins: structuredClone(pins) });
const LEAKS = /Zarathule|Mirkholm|Nobody goes/;
const bookWords = { title: 'Map', heading: 'Book', secret: 'Secret', unnamed: 'Note', lang: 'en' };

describe('the private notes stay home', () => {
  it('leaves the shared settings without secrets and hidden notes', () => {
    const shared = sharedSettings(settings());
    expect(JSON.stringify(shared)).not.toMatch(LEAKS);
    expect(shared.pins?.map(pin => pin.text)).toEqual(['Inn', 'Old well']);
    expect(hasPrivatePart(shared)).toBe(false);
  });
  it('never puts them in the share code, the debug text or the recipe', () => {
    const code = encodeCityCode(settings()),
      open = { ...settings(), pins: sharedSettings(settings()).pins };
    expect(code).toBe(encodeCityCode(open));
    expect(JSON.stringify(decodeCityCode(code))).not.toMatch(LEAKS);
    expect(cityDebugText(settings(), 'build')).not.toMatch(LEAKS);
    expect(JSON.stringify(recipeExportRequest(settings(), []))).not.toMatch(LEAKS);
  });
  it('prints a book without the private notes, with the numbers of the map', () => {
    const page = bookPage(pins, 'shared', bookWords);
    expect(page).not.toMatch(LEAKS);
    expect(page).toContain('The rope is new');
    expect(page).toContain('<b>3</b>Old well');
    expect(bookPage(pins, 'all', bookWords)).toContain('Zarathule');
  });
  it('escapes what was typed', () => expect(bookPage([{ x: 0, y: 0, text: '<img src=x>' }], 'shared', bookWords)).not.toContain('<img'));
});

describe('the session book', () => {
  it('finds by title and text, whatever the accents, and by what may be shared', () => {
    expect(findNotes([{ x: 0, y: 0, text: 'Château' }], 'chateau')).toEqual([0]);
    expect(findNotes(pins, 'zarathule')).toEqual([0]);
    expect(findNotes(pins, '', 'secret')).toEqual([0, 1]);
    expect(findNotes(pins, '', 'shared')).toEqual([2]);
  });
  it('puts a note before the place it is dropped on', () => {
    expect(reordered(['a', 'b', 'c'], 0, 3)).toEqual(['b', 'c', 'a']);
    expect(reordered(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b']);
  });
});

describe('the project file', () => {
  it('keeps the private notes', () => expect(parseProject(serializeProject(settings())).settings.pins).toEqual(pins));
});
