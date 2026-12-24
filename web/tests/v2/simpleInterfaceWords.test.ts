import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '../../src/v2/languages';
import words from '../../src/v2/simple/words.json';

describe('words of the simple interface', () => {
  it('speaks every language of the page', () => {
    const languages = LANGUAGES.map(language => language.code).filter(code => code !== 'en');
    const missing = Object.entries(words as Record<string, Partial<Record<string, string>>>).flatMap(([word, table]) => languages.filter(code => !table[code]).map(code => `${code}: ${word}`));
    expect(missing).toEqual([]);
  });
});
