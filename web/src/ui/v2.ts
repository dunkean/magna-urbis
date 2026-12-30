// Load only the requested workspace after the language table, without starting a world in the building editor.
import { startInLanguage } from '../v2/startLanguage';

startInLanguage(() => {
  const query = new URLSearchParams(location.search);
  if (!query.has('atelier')) return import('../v2/main');
  if (import.meta.env.VITE_ATELIER_PILOT === '1' && query.get('plans') === '1' && query.get('planches') === '1') return import('../v2/atelier/sheets');
  return import('../v2/atelier/start');
});
