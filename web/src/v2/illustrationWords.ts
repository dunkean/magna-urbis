/** The words of the Illustrate window: written in French, localeIllustration.json holds each sentence in the other languages.
 * What the engine answers comes in English, with its own catalogue. */
import { getLanguage } from './i18n';
import words from './localeIllustration.json';
import { translateRuntimeMessage } from './runtimeMessages';

export const windowText = (source: string): string => (words as Record<string, Partial<Record<string, string>>>)[source]?.[getLanguage()] ?? translateRuntimeMessage(source, getLanguage());
