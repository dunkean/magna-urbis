/**
 * On a phone the panels are sheets at the foot of the screen, over the map. Dragging the map (or drawing on it) lowers
 * them to their heading, so that what is being done stays in sight; their grip, the tool's button or a tap that
 * selects something brings them back. Only the phone rules of beta.css read the class: elsewhere nothing changes.
 */
import { line, make, setTitle } from './dom';

const LOWERED = 'beta-lowered',
  /** A finger moves this far (px) before a tap becomes a drag. */
  DRAG = 10;

export interface Sheets {
  lowered(): boolean;
  lower(down: boolean): void;
}
/** `sheets`: each gets a grip at its top. `map`: where a drag lowers them. `drawing`: a tap on the map puts a point down, it selects nothing. */
export function mountSheets(sheets: readonly HTMLElement[], map: HTMLElement, tools: HTMLElement, compact: MediaQueryList, on: () => boolean, drawing: () => boolean): Sheets {
  const lowered = (): boolean => document.body.classList.contains(LOWERED);
  const grips = sheets.map(sheet => {
    const grip = make('button', 'bt-grip');
    grip.append(line('down'));
    grip.onclick = () => lower(!lowered());
    sheet.prepend(grip);
    return grip;
  });
  function lower(down: boolean): void {
    document.body.classList.toggle(LOWERED, down);
    for (const grip of grips) {
      setTitle(grip, down ? 'Show the panel' : 'Fold the panel');
      grip.setAttribute('aria-expanded', String(!down));
    }
  }
  lower(false);

  let from: [number, number] | undefined;
  const live = (): boolean => on() && compact.matches;
  window.addEventListener('pointerdown', event => (from = live() && map.contains(event.target as Node) ? [event.clientX, event.clientY] : undefined), true);
  window.addEventListener(
    'pointermove',
    event => {
      if (!from || Math.hypot(event.clientX - from[0], event.clientY - from[1]) < DRAG) return;
      from = undefined;
      lower(true);
    },
    true,
  );
  window.addEventListener(
    'pointerup',
    () => {
      // A tap: what it selects shows whole.
      if (from) lower(drawing());
      from = undefined;
    },
    true,
  );
  // The button of the tool in hand brings its panel back before it puts the tool down.
  tools.addEventListener(
    'click',
    event => {
      const tool = (event.target as Element).closest('.bt-tool');
      // Its panel is read from the top, whatever took the focus in it.
      if (tool && live()) requestAnimationFrame(() => requestAnimationFrame(() => sheets.forEach(sheet => (sheet.scrollTop = 0))));
      if (!tool || !live() || !lowered()) return;
      if (tool.getAttribute('aria-pressed') === 'true' && sheets.some(sheet => !sheet.hidden && sheet.querySelector('.bt-grip')?.checkVisibility())) event.stopPropagation();
      lower(false);
    },
    true,
  );
  return { lowered, lower };
}
