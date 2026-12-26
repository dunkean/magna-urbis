import { describe, expect, it } from 'vitest';
import { Rng } from '../src/gen/core/rng';
import { VOCAB } from '../src/gen/names/grammar';
import { plainReading, streetName, vocabularyForProfile } from '../src/gen/names/culturalVocabulary';
import { TOPONYM_PROFILES } from '../src/gen/names/profiles';
import { conceptText, nounText } from '../src/gen/names/meanings';
import { presentName } from '../src/gen/names/displayNames';
import { URBAN_WORDS } from '../src/gen/names/urbanWords';

const profiles = Object.values(TOPONYM_PROFILES);
const vocabulary = (id: string) => {
  const profile = profiles.find(p => p.id === id)!;
  return vocabularyForProfile(profile, VOCAB[profile.family], r => 'Avala' + r.fork('n').int(1, 500));
};
const draw = (make: (r: Rng) => string, n = 60) => Array.from({ length: n }, (_, i) => make(new Rng('words:' + i)));
const broken = /[{}]|undefined|NaN|\s\s|^\s|\s$/;

describe('town words', () => {
  it('every naming profile has its own town words', () => {
    expect(profiles.map(p => p.id).filter(id => !URBAN_WORDS[id])).toEqual([]);
  });

  it.each(Object.keys(URBAN_WORDS))('%s names streets, quarters, squares, gates and sanctuaries', id => {
    const V = vocabulary(id);
    const sets = {
      street: draw(r => streetName(V, r)),
      quarter: draw(r => V.ward(r, 'ring', V.saint(r), r.pick(V.dirs), V.crafts.smith)),
      square: draw(r => V.sq.plain(r, V.saint(r))),
      gate: draw(r => V.gate!(r)),
      church: draw(r => V.worship(V.saint(r), false, 'worship.temple')),
    };
    for (const [kind, names] of Object.entries(sets)) {
      expect(
        names.filter(name => !name || broken.test(name)),
        kind,
      ).toEqual([]);
      expect(new Set(names).size, kind).toBeGreaterThan(kind === 'church' ? 5 : 25);
    }
    // Same draw, same name; every label still reads in another language.
    expect(draw(r => streetName(V, r))).toEqual(sets.street);
    for (const cultural of sets.street) {
      const d = V.describeName!(cultural)!;
      expect(d, cultural).toBeDefined();
      expect(presentName({ kind: 'street', cultural, ...d }, { mode: 'localized', language: 'fr' })).not.toMatch(broken);
      expect(plainReading(V, 'street', cultural)).not.toMatch(broken);
    }
  });

  it('only uses trades, landmarks and generics that every language can show', () => {
    for (const [id, W] of Object.entries(URBAN_WORDS)) {
      for (const key of [...Object.keys(W.crafts), ...Object.keys(W.motifs)]) expect(conceptText(key, 'fr'), `${id} ${key}`).not.toBe(key);
      for (const pattern of [...W.street, ...W.ward, ...(W.craft ?? []), ...(W.dedicated ?? []), ...(W.suburb ?? []), ...(W.numbered?.street ?? []), ...(W.numbered?.ward ?? [])]) {
        const noun = /^([a-z]+):/.exec(pattern)?.[1];
        if (noun) expect(nounText(noun, 'fr'), `${id} ${pattern}`).toBeTruthy();
      }
    }
  });

  it('numbers the streets of modern grids and the sectors of futuristic towns', () => {
    const american = draw(r => streetName(vocabulary('american'), r), 200);
    expect(american.some(name => /^\d+(st|nd|rd|th) (Street|Avenue)$/.test(name))).toBe(true);
    const sectors = draw(r => vocabulary('futuristic').ward(r, 'ring', '', '', ''), 100);
    expect(sectors.some(name => /^(Sector|Module|Dome) ([A-E]-)?\d+$/.test(name))).toBe(true);
    const parts = { kind: 'street' as const, proper: '42', cultural: '42nd Street', opaque: false, meaning: { concept: 'number', qualifier: '42' } };
    expect(presentName(parts, { mode: 'localized', language: 'fr' })).toBe('42e Rue');
  });
});
