import type { StandaloneBuilding } from '../standaloneBuildings';
import type { InteriorCard, InteriorPlan } from './contract';
import { fileName, saveFile } from '../battlemap/dom';
import { translate } from '../i18n';
import { M } from './messages';

type WorkshopCopy = NonNullable<StandaloneBuilding['atelier']>;
type Prepared = ReturnType<typeof import('../atelier/placement').workshopInterior>;
const prepared = new WeakMap<WorkshopCopy, Prepared>();

export function workshopLevelName(floor: number): string {
  return floor === 0 ? 'Ground floor' : translate(floor < 0 ? M.basement : M.upperFloor) + ' ' + Math.abs(floor);
}

/** One document for the thumbnail, the sheet and the cutaway. */
export function workshopPlan(copy: WorkshopCopy): Prepared {
  const previous = prepared.get(copy);
  if (previous) return previous;
  const result = import('../atelier/placement').then(module => module.workshopInterior(copy.source));
  prepared.set(copy, result);
  result.catch(() => prepared.delete(copy));
  return result;
}

/** Start the isolated workshop tab while the user gesture is still active.
 * If tabs or storage are blocked, offer the exact same document as a file. */
export async function editWorkshopCopy(title: string, input: WorkshopCopy | { card: InteriorCard; plan: InteriorPlan }, tell: (message: string, error: boolean) => void): Promise<void> {
  const tab = window.open('about:blank', '_blank');
  try {
    const { fromPlan, readDesign, transferKey } = await import('../atelier/document');
    const source = 'source' in input ? input.source : JSON.stringify(fromPlan(input.card, input.plan, title));
    if ('source' in input) readDesign(source);
    if (tab && !tab.closed) {
      try {
        tab.sessionStorage.setItem(transferKey, source);
        tab.opener = null;
        const url = new URL(location.pathname, location.href);
        url.searchParams.set('atelier', '1');
        if (new URLSearchParams(location.search).get('test') === '1') url.searchParams.set('test', '1');
        url.searchParams.set('lang', document.documentElement.lang);
        tab.location.replace(url.href);
        return;
      } catch {
        tab.close();
      }
    }
    saveFile(new Blob([source], { type: 'application/json' }), fileName(title) + '.mub.json');
    tell(translate(M.popup), true);
  } catch (error) {
    tab?.close();
    tell(String(error), true);
  }
}
