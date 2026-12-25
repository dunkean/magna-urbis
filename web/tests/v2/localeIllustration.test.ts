import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LANGUAGES } from '../../src/v2/languages';
import styles from '../../../illustration/web/styles.json';
import words from '../../src/v2/localeIllustration.json';

const files = ['index', 'atlas', 'direct', 'openai', 'framing', 'text', 'codex'].map(name => ({ name, code: readFileSync(new URL(`../../../illustration/web/${name}.mjs`, import.meta.url), 'utf8') }));
/** The French sentences of the window: those passed to `t` and `msg`, and the texts of its HTML (bindTexts in text.mjs). */
function sources(): string[] {
  const found: string[] = Object.values(styles).flatMap(({ group, name }) => [group, name]);
  for (const { code } of files) {
    for (const [, sentence] of code.matchAll(/\b(?:t|msg)\('([^']+)'/g)) found.push(sentence.replaceAll('\\n', '\n'));
    for (const [, template] of code.matchAll(/\.innerHTML = `(<[^]*?>)`;/g)) {
      const html = template.replace(/\$\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '');
      for (const [, text] of html.matchAll(/>([^<>]+)</g)) found.push(text.trim());
      for (const [, text] of html.matchAll(/ (?:aria-label|title|placeholder|alt)="([^"]+)"/g)) found.push(text);
    }
  }
  const host = readFileSync(new URL('../../src/v2/illustration.ts', import.meta.url), 'utf8');
  for (const [, sentence] of host.matchAll(/\bwindowText\('([^']+)'/g)) found.push(sentence);
  return [...new Set(found)].filter(text => /\p{L}{3}|\d \p{L}{2}/u.test(text));
}
const placeholders = (text: string): string[] => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort();

describe('words of the illustration window', () => {
  const french = sources(),
    table = words as Record<string, Record<string, string>>;
  it('has every French sentence in the eleven other languages, with its placeholders', () => {
    expect(french.length).toBeGreaterThan(200);
    const faults = french.flatMap(source =>
      LANGUAGES.filter(({ code }) => code !== 'fr')
        .filter(({ code }) => !table[source]?.[code]?.trim() || placeholders(table[source][code]).join() !== placeholders(source).join())
        .map(({ code }) => `${code}: ${source}`),
    );
    expect(faults).toEqual([]);
  });
  it('holds no sentence the window no longer says', () => {
    expect(Object.keys(table).filter(source => !french.includes(source))).toEqual([]);
  });
  it('shows no sentence that escapes the translation', () => {
    const spoken = /(?:\bError\(|\b(?:onS|s)tatus\(|\.(?:textContent|title|alt) ?= ?)['`][^'`$\n][^\n]{0,60}/g;
    for (const { name, code } of files) expect([...code.matchAll(spoken)].map(match => `${name}: ${match[0]}`)).toEqual([]);
  });
});
