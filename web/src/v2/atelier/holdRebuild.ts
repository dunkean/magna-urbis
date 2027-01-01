/** Keeps the controls of a panel alive while they are in use. Rebuilding under a
 * pressed pointer destroys the button before its click. Rebuilding while a value
 * is typed, or during the Tab that commits it, loses the text or the focus. */
const isText = (node: EventTarget | null) => !!(node as Element | null)?.matches?.('input:not([type="checkbox"], [type="radio"], [type="file"])');

/** Returns the function that asks for a rebuild: at once, or when the control is released. */
export function holdRebuild(root: EventTarget, rebuild: () => void) {
  let held = false,
    typing = false,
    pending = false,
    pressed: EventTarget | null = null;
  const run = () => {
    pending = held || typing;
    if (!pending) rebuild();
  };
  const flush = () => {
    if (pending) run();
  };
  const release = () => {
    held = false;
    flush();
  };
  const listen = (names: string[], heard: (event: Event) => void) => {
    for (const name of names) root.addEventListener(name, heard, true);
  };
  listen(['pointerdown', 'mousedown'], event => {
    held = true;
    pressed = event.target;
  });
  // The click follows the release within the same task.
  listen(['pointerup', 'mouseup', 'pointercancel'], () => setTimeout(release));
  listen(['click'], () => (held = false));
  // A list or a window edge can swallow the release.
  listen(['pointermove'], event => {
    if (held && !(event as PointerEvent).buttons) release();
  });
  listen(['keydown'], event => {
    if ((event as KeyboardEvent).key !== 'Tab') return;
    held = true;
    setTimeout(release);
  });
  listen(['input'], event => (typing = isText(event.target)));
  listen(['change'], event => {
    typing = false;
    if (event.target === pressed) held = false;
    setTimeout(flush);
  });
  listen(['focusout'], () => {
    typing = false;
    setTimeout(flush);
  });
  return run;
}

const nameOf = (node: Element) => node.closest('label')?.querySelector('span')?.textContent ?? node.getAttribute('aria-label') ?? node.textContent;

/** Rebuild the children of a host and give the focus back to the same control. */
export function keepFocus(host: HTMLElement, rebuild: () => void) {
  const old = document.activeElement;
  if (!old || !host.contains(old)) return rebuild();
  const similar = () => Array.from(host.querySelectorAll<HTMLElement>(old.tagName));
  const name = nameOf(old),
    before = similar(),
    place = before.indexOf(old as HTMLElement),
    rank = before.slice(0, place).filter(node => nameOf(node) === name).length;
  rebuild();
  if (host.contains(old)) return;
  const after = similar();
  const next = after.filter(node => nameOf(node) === name)[rank] ?? (after.length === before.length ? after[place] : undefined);
  next?.focus({ preventScroll: true });
}
