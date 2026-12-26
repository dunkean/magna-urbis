// The texts of the page's language first: its modules translate as they load. Nothing waits at the top level: the page's
// own file may hold modules its other files import, and those would wait for it in turn.
import { startInLanguage } from '../v2/startLanguage';

startInLanguage(() => import('../v2/main'));
