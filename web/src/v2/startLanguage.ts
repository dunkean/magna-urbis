import { loadLanguageTable } from './localeMessages';
import { preferredLanguage } from './languages';

/** Runs `start` once the texts of the page's language are there (in English without them). A page that cannot start says so as
 * an uncaught error does: the opening screen listens for it (v2.html). */
export function startInLanguage(start: () => Promise<unknown>): void {
  Promise.resolve(loadLanguageTable(preferredLanguage(location.search)))
    .catch(error => console.warn('Language unavailable', error))
    .then(start)
    .catch(reportError);
}
