import { plotKey, reserveEditor, targetKey, transferKey } from '../atelier/editorTab';
import type { Point, Shape } from '../atelier/types';
import type { StandaloneBuilding } from '../standaloneBuildings';
import type { InteriorCard, InteriorPlan } from './contract';
import { fileName, saveFile } from '../battlemap/dom';
import { translate } from '../i18n';
import { M } from './messages';

type WorkshopCopy = NonNullable<StandaloneBuilding['atelier']> & { plot?: Shape };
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
export async function editWorkshopCopy(title: string, input: WorkshopCopy | { card: InteriorCard; plan: InteriorPlan } | Promise<WorkshopCopy>, tell: (message: string, error: boolean) => void, apply?: (source: string, shift?: Point) => Promise<void>): Promise<void> {
  const editor = reserveEditor();
  try {
    input = await input;
    const { fromPlan, readDesign } = await import('../atelier/document');
    const source = 'source' in input ? input.source : JSON.stringify(fromPlan(input.card, input.plan, title));
    if ('source' in input) readDesign(source);
    if (editor) {
      if (!editor.current()) return;
      const { tab } = editor;
      let dispose: (() => void) | undefined;
      try {
        const values: Record<string, string> = { [transferKey]: source };
        if ('plot' in input && input.plot) values[plotKey] = JSON.stringify(input.plot);
        if (apply && typeof BroadcastChannel !== 'undefined') {
          const key = 'mu-workshop-' + crypto.randomUUID();
          values[targetKey] = key;
          const channel = new BroadcastChannel(key);
          let closed = false;
          const timer = window.setInterval(() => {
            if (tab.closed) dispose?.();
          }, 3000);
          dispose = () => {
            closed = true;
            channel.close();
            window.clearInterval(timer);
          };
          let busy = false;
          channel.onmessage = async ({ data }) => {
            const text = typeof data === 'string' ? data : data?.source;
            if (closed || busy || typeof text !== 'string') return;
            busy = true;
            try {
              await apply(text, data?.shift);
              if (!closed) channel.postMessage({ ok: true });
            } catch (e) {
              if (!closed) channel.postMessage({ error: e instanceof Error ? e.message : String(e) });
            } finally {
              busy = false;
            }
          };
        }
        const url = new URL(location.pathname, location.href);
        url.searchParams.set('atelier', '1');
        if (import.meta.env.VITE_ATELIER_PILOT === '1') url.searchParams.set('plans', '1');
        if (new URLSearchParams(location.search).get('test') === '1') url.searchParams.set('test', '1');
        url.searchParams.set('lang', document.documentElement.lang);
        if (!editor.load(url, values, dispose)) dispose?.();
        return;
      } catch {
        dispose?.();
        editor.fail();
      }
    }
    saveFile(new Blob([source], { type: 'application/json' }), fileName(title) + '.mub.json');
    tell(translate(M.popup), true);
  } catch (error) {
    editor?.fail();
    tell(String(error), true);
  }
}
