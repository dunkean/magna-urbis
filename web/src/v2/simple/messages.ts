/**
 * Words of the simple interface. They are kept out of the page's shared table: there the same short English words
 * ("Raise", "Place", "Light") already stand for something else.
 */
import { getLanguage, translate, type Language } from '../i18n';
import words from './words.json';

const table = new Map<string, Partial<Record<Language, string>>>(Object.entries(words));

/** `text` in the page's language: these words first, then the page's own table. */
export const say = (text: string): string => table.get(text)?.[getLanguage()] ?? (getLanguage() === 'en' && table.has(text) ? text : translate(text));
