import { describe, expect, it } from 'vitest';
import { differences, familyOf, freshFor, isChanged, isWaiting, pendingChanges, resetSetting } from '../src/v2/beta/changes';
import { wantedInterface } from '../src/v2/beta/choice';
import { lightColour, lightDeclarations, lightSelector, readColour } from '../src/v2/beta/lightSheet';
import { presetComposition } from '../src/render/composition';
import { applySceneClock, DEFAULT_SCENE } from '../src/v2/sceneClock';
import { sameBody } from '../src/v2/edits';
import type { World } from '../src/gen/types';
import { townAnswers } from '../src/v2/beta/named';
import { defaultSettings } from '../src/v2/settings';

const lightness = (colour: string): number => Number(/(\d+)%( \/ [\d.]+)?\)$/.exec(colour)?.[1]);

describe('new interface: which one is shown', () => {
  const kept = (value: string | null) => ({ getItem: () => value });
  it('follows the address, then the remembered choice', () => {
    expect(wantedInterface('?ui=beta', kept('simple'))).toBe('beta');
    expect(wantedInterface('', kept('simple'))).toBe('beta');
    expect(wantedInterface('?ui=simple', kept('full'))).toBe('simple');
    expect(wantedInterface('', kept('beta'))).toBe('beta');
    expect(wantedInterface('?ui=other', kept('full'))).toBe('beta');
    expect(wantedInterface('', kept('full'))).toBe('full');
  });
  it('is the new one at a first visit, and the full one for the probes', () => {
    expect(wantedInterface('', kept(null))).toBe('beta');
    expect(wantedInterface('?test=1', kept(null))).toBe('full');
  });
});

it('lists towns largest first and lets an unbuilt site be chosen', () => {
  const site = { key: 'site', name: 'Brook', population: 120, culture: 'Fen' };
  const world = { urban: {}, settlements: [site, { key: 'main', main: true, name: 'Highgate', population: 980, culture: 'Hill' }, { key: 'port', name: 'Quay', population: 340, culture: 'Coast', urban: {} }] } as unknown as World;
  const chosen: string[] = [];
  const rows = townAnswers({ world, settings: defaultSettings() }, place => chosen.push(place.key));
  expect(rows.map(({ label, where }) => [label, where])).toEqual([
    ['Highgate', '980 · Hill'],
    ['Quay', '340 · Coast'],
    ['Brook', '120 · Fen · not built'],
  ]);
  rows[2].run();
  expect(chosen).toEqual(['site']);
  expect(world.settlements![0]).toBe(site);
});

describe('new interface: changed settings', () => {
  it('sees a town setting, a region setting and their return to automatic', () => {
    const base = defaultSettings(),
      now = defaultSettings();
    now.urban = { ...now.urban, local: { 'town/1': { network: { exits: 'legacy' } } } } as unknown as typeof now.urban;
    expect(isChanged('network.exits', now, base, ['town/1'])).toBe(true);
    expect(isChanged('network.exits', now, base)).toBe(false);
    resetSetting('network.exits', now, base, ['town/1']);
    expect(isChanged('network.exits', now, base, ['town/1'])).toBe(false);
    now.options.culture = 'other' as typeof now.options.culture;
    expect(isChanged('options.culture', now, base)).toBe(true);
    resetSetting('options.culture', now, base);
    expect(now.options.culture).toBe(base.options.culture);
  });
  it('takes the style in use as the start of the look', () => {
    const now = defaultSettings();
    now.appearance!.composition = presetComposition('minimal');
    applySceneClock(now, DEFAULT_SCENE);
    const base = freshFor(now, defaultSettings());
    expect(differences(now.appearance!.composition, base.appearance!.composition)).toEqual([]);
    now.appearance!.composition!.effects.season = 0.1;
    expect(isChanged('appearance.composition.effects.season', now, base)).toBe(true);
  });
  it('finds the body of a house again, not the first one of the same house', () => {
    const body = (x: number, id = 'house') => ({ id, poly: [0, 4, 4, 0].map((dx, i) => ({ x: x + dx, y: i < 2 ? 0 : 4 })) }) as never;
    const buildings = [body(0), body(20), body(20, 'other')] as { id: string }[];
    expect(sameBody(buildings as never[], body(21), b => (b as { id: string }).id === 'house')).toBe(1);
    expect(sameBody(buildings as never[], body(21), () => false)).toBe(-1);
  });
  it('gives each difference to the family that redraws it', () => {
    const drawn = defaultSettings(),
      now = defaultSettings();
    now.options.seed = 'abc234';
    now.region = { ...now.region, villages: 3 } as typeof now.region;
    const waiting = pendingChanges(now, drawn);
    expect(waiting.land).toEqual(['options.seed']);
    expect(waiting.places).toEqual(['region.villages']);
    expect(waiting.town).toEqual([]);
    expect(isWaiting('villages', waiting.places)).toBe(true);
    expect(isWaiting('hamlets', waiting.places)).toBe(false);
    expect(familyOf('appearance.textured')).toBeUndefined();
    expect(familyOf('urban.backend')).toBeUndefined();
    expect(differences({ a: {} }, {})).toEqual([]);
  });
});

describe('new interface: the page’s sheets on paper', () => {
  it('turns dark grounds to paper and light inks to dark ink, and leaves the rest', () => {
    expect(readColour('#000')!.l).toBe(0);
    expect(lightness(lightColour('#1f1f1c', 'ground')!)).toBeGreaterThan(85);
    expect(lightness(lightColour('#efe6d0', 'ink')!)).toBeLessThan(40);
    expect(lightColour('#2a2622', 'ink')).toBeUndefined();
    expect(lightColour('#3f7c97', 'ground')).toBeUndefined();
  });
  it('keeps the layout out of it, and writes light ink on the blue of the main buttons', () => {
    expect(lightDeclarations('padding: 4px; display: flex')).toBe('');
    expect(lightDeclarations('background: var(--gold); color: #1b1a16')).toBe('background:var(--bt-blue);color:var(--bt-onblue)');
    expect(lightDeclarations('background-image: url("data:image/png;base64,AA;BB")')).toBe('');
  });
  it('limits every rule to the light theme', () => {
    expect(lightSelector('.a, .b:is(.c, .d)')).toBe('body.beta-light .a,body.beta-light .b:is(.c, .d)');
    expect(lightSelector('body.simple-ui .a')).toBe('body.beta-light.simple-ui .a');
    expect(lightSelector(':root')).toBeUndefined();
    // What is drawn over the map keeps its colours.
    expect(lightSelector('.v2-shape-handles .handle')).toBeUndefined();
  });
});
