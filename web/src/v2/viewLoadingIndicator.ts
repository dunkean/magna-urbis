/** The spinner left of the view selector (#map-style): shown while the displayed view is not completely drawn. */
import { insertHTML, registerMessages } from './i18n';
import { ViewLoadingTracker, type ViewJob } from './viewLoading';

const LABEL = 'Loading textures and view…';
registerMessages({ [LABEL]: { en: LABEL, fr: 'Chargement des textures et de la vue…' } });
/** Short loads (a cached tile, a quick redraw) do not flash the spinner. */
const SHOW_DELAY_MS = 150;

export function mountViewLoadingIndicator(select: HTMLElement): ViewLoadingTracker {
  insertHTML(select, 'beforebegin', `<span class="view-loading-slot"><span id="view-loading" class="view-loading" role="status" aria-live="polite" aria-busy="false" aria-label="${LABEL}" title="${LABEL}" style="display:none"></span></span>`);
  const element = select.previousElementSibling!.querySelector<HTMLElement>('#view-loading')!;
  let showTimer: ReturnType<typeof setTimeout> | undefined;
  // Shown and hidden at every gesture: an inline display restyles the spinner alone, where toggling `hidden` makes the
  // page's `[hidden]` :has() rules restyle the whole page (about 2 ms on the frame that starts or ends a pan).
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

/**
 * 2D tiles and textures: the renderer writes its pending work on the canvas every frame (data-render-pending).
 * A non-zero value starts a 'tiles' job, polled until the renderer reports none. A job dropped by the safety
 * timeout is not restarted until a frame reports a complete view.
 */
export function watchDisplayPending(tracker: ViewLoadingTracker, canvas: HTMLElement, pending: () => number, intervalMs = 200): void {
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
    if (pending() === 0) done();
  };
  new MutationObserver(() => {
    if ((Number(canvas.dataset.renderPending) || 0) === 0) {
      done();
      return;
    }
    if (stuck || job?.active) return;
    job = tracker.begin('tiles');
    stop();
    poll = setInterval(check, intervalMs);
  }).observe(canvas, { attributes: true, attributeFilter: ['data-render-pending'] });
}
