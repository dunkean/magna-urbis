/** Keeps a message where it covers nothing: over the free part of the map, near its usual place, at any window size. */
const CONTROL = 'button, a, input, select, textarea, summary, label, [role="button"], [role="slider"], [role="tab"]';
const STEP = 24,
  EDGE = 8;

type Free = (hit: Element | null) => boolean;
const onMap: Free = hit => !!hit?.closest('#map') && !hit.closest(CONTROL);
const offControls: Free = hit => !hit?.closest(CONTROL);

/** The page under the box, met every few pixels and along its far edges. */
function isFree(left: number, top: number, width: number, height: number, free: Free): boolean {
  for (let y = 0; ; y = Math.min(y + STEP, height)) {
    for (let x = 0; ; x = Math.min(x + STEP, width)) {
      if (!free(document.elementFromPoint(left + x, top + y))) return false;
      if (x === width) break;
    }
    if (y === height) return true;
  }
}

function place(element: HTMLElement): void {
  // The message itself is never what a point meets.
  element.style.pointerEvents = 'none';
  try {
    const now = element.getBoundingClientRect(),
      { width, height } = now;
    if (!width || isFree(now.left, now.top, width, height, element.style.translate ? offControls : onMap)) return;
    element.style.translate = '';
    const { left, top } = element.getBoundingClientRect(),
      sides = [left, (innerWidth - width) / 2, EDGE, innerWidth - width - EDGE].filter(x => x >= 0 && x + width <= innerWidth);
    const places: { x: number; y: number }[] = [];
    for (let y = EDGE; y + height <= innerHeight - EDGE; y += STEP) for (const x of sides) places.push({ x, y });
    const away = ({ x, y }: { x: number; y: number }): number => Math.abs(y - top) + Math.abs(x - left) / 2;
    places.sort((a, b) => away(a) - away(b));
    const found = [onMap, offControls].map(free => places.find(({ x, y }) => isFree(x, y, width, height, free))).find(Boolean);
    if (found) element.style.translate = `${Math.round(found.x - left)}px ${Math.round(found.y - top)}px`;
  } finally {
    element.style.pointerEvents = '';
  }
}

let watch = 0;
/** Places a message just shown, and again when a panel or a button comes under it. */
export function placeToast(element: HTMLElement): void {
  clearInterval(watch);
  element.style.translate = '';
  place(element);
  watch = window.setInterval(() => (element.hidden ? clearInterval(watch) : place(element)), 400);
}
