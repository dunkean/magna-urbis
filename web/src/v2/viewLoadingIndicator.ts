/** The map viewport spinner while a new map or appearance is preparing its first ground coverage. */
import { insertHTML, registerMessages } from './i18n';
import { ViewLoadingTracker, type ViewJob } from './viewLoading';

const LABEL = 'Loading textures and view…';
registerMessages({ [LABEL]: { en: LABEL, fr: 'Chargement des textures et de la vue…' } });
/** Short loads (a cached tile, a quick redraw) do not flash the spinner. */
const SHOW_DELAY_MS = 150;

export function mountViewLoadingIndicator(select: HTMLElement): ViewLoadingTracker {
  const map = select.ownerDocument.getElementById('map')!;
  insertHTML(map, 'beforeend', `<span id="view-loading" class="view-loading" role="status" aria-live="polite" aria-busy="false" aria-label="${LABEL}" style="display:none"></span>`);
  const element = map.querySelector<HTMLElement>('#view-loading')!;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  const show = (shown: boolean): void => {
    element.style.display = shown ? '' : 'none';
  };
  return new ViewLoadingTracker({
    onChange: busy => {
      element.setAttribute('aria-busy', String(busy));
      clearTimeout(showTimer);
      showTimer = undefined;
      if (busy) showTimer = setTimeout(() => show(true), SHOW_DELAY_MS);
      else show(false);
    },
  });
}

/** Only the first ground coverage of a new request can start a job. */
export function watchInitialBake(tracker: ViewLoadingTracker, canvas: HTMLElement, pending: () => boolean, intervalMs = 200): void {
  let job: ViewJob | undefined,
    poll: ReturnType<typeof setInterval> | undefined,
    stuck = false;
  const stop = (): void => {
    if (poll !== undefined) clearInterval(poll);
    poll = undefined;
  };
  const done = (): void => {
    stuck = false;
    job?.end();
    job = undefined;
    stop();
  };
  const check = (): void => {
    if (job && !job.active) {
      stuck = true;
      job = undefined;
      stop();
      return;
    }
    if (!pending()) done();
  };
  new MutationObserver(() => {
    if (canvas.dataset.viewBakePending !== 'true') {
      done();
      return;
    }
    if (stuck || job?.active) return;
    job = tracker.begin('tiles');
    stop();
    poll = setInterval(check, intervalMs);
  }).observe(canvas, { attributes: true, attributeFilter: ['data-view-bake-pending'] });
}
