/** Visible feedback follows the viewport's ability to present the camera. */
import { insertHTML, registerMessages, setText } from './i18n';
import { ViewLoadingTracker, type ViewJob } from './viewLoading';

const VIEW = 'Loading textures and view…';
const TOWN = 'Drawing buildings in view…';
const DRAWING = 'Drawing the map…';
registerMessages({ [VIEW]: { en: VIEW, fr: 'Chargement des textures et de la vue…' }, [TOWN]: { en: TOWN, fr: 'Dessin des bâtiments visibles…' }, [DRAWING]: { en: DRAWING, fr: 'Dessin de la carte…' } });
const SHOW_DELAY_MS = 150;

export function mountViewLoadingIndicator(canvas: HTMLElement): ViewLoadingTracker {
  const parent = canvas.closest('.map-area')!;
  const tools = parent.querySelector('.map-tools')!;
  insertHTML(tools, 'beforeend', '<span id="view-loading" class="view-loading" role="status" aria-live="polite" aria-busy="false" hidden></span>');
  insertHTML(
    parent,
    'beforeend',
    '<div id="drawing-progress" class="glass progress-card" role="status" aria-live="polite" hidden><div class="row"><i class="spinner" aria-hidden="true"></i><strong class="grow small" id="drawing-progress-label"></strong></div><progress aria-labelledby="drawing-progress-label"></progress></div>',
  );
  const spinner = tools.querySelector<HTMLElement>('#view-loading')!;
  const card = parent.querySelector<HTMLElement>('#drawing-progress')!;
  const label = card.querySelector('strong')!;
  setText(label, DRAWING);

  let showTimer: ReturnType<typeof setTimeout> | undefined;
  let job: ViewJob | undefined;
  const tracker = new ViewLoadingTracker({
    // The renderer owns completion. A slow visible town must keep its status until it presents or fails.
    timeoutMs: Infinity,
    onChange: busy => {
      spinner.setAttribute('aria-busy', String(busy));
      clearTimeout(showTimer);
      if (busy) showTimer = setTimeout(() => (spinner.hidden = false), SHOW_DELAY_MS);
      else spinner.hidden = true;
    },
  });
  const sync = (): void => {
    const activity = canvas.dataset.viewActivity;
    card.hidden = activity !== 'drawing';
    if (activity === 'town' || activity === 'view') {
      setText(spinner, activity === 'town' ? TOWN : VIEW);
      job ??= tracker.begin('viewport');
    } else {
      job?.end();
      job = undefined;
    }
  };
  const observer = new MutationObserver(sync);
  observer.observe(canvas, { attributes: true, attributeFilter: ['data-view-activity'] });
  canvas.ownerDocument.defaultView?.addEventListener(
    'beforeunload',
    () => {
      observer.disconnect();
      clearTimeout(showTimer);
      tracker.dispose();
    },
    { once: true },
  );
  sync();
  return tracker;
}
