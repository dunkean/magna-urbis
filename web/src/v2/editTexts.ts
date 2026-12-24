/** English texts of the editing tools; their French stands in editTextsFr.json, the other languages in the shared tables. */
import { registerMessages, translate } from './i18n';
import french from './editTextsFr.json';

const table = new Map<string, string>(Object.entries(french));

/** Registers `texts`; one that another module already translates keeps its translation. */
export const registerTexts = (texts: readonly string[]): void => registerMessages(Object.fromEntries([...new Set(texts)].filter(text => translate(text, 'fr') === text).map(text => [text, { en: text, fr: table.get(text) ?? text }])));

// Every text of the table speaks French, whether its module registers it or not.
registerTexts([...table.keys()]);
