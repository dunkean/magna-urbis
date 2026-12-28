// Load only the requested workspace after the language table, without starting a world in the building editor.
import { startInLanguage } from '../v2/startLanguage';

startInLanguage(() => (new URLSearchParams(location.search).has('atelier') ? import('../v2/atelier/start') : import('../v2/main')));
