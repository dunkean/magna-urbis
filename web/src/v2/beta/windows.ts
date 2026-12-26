/**
 * The page's windows, docked beside the map instead of over it: while the new interface is on, the ones listed here
 * open without closing the rest of the page, on the right, one at a time. Questions that need an answer stay in front.
 */
const DOCKED = '.workbench-illustration, #export-dialog, .battlemap-collection, #battlemap-collection, #osm-dialog, #fmg-dialog, #import-dialog, #extent-dialog, #changelog-dialog, #project-links-dialog, #expert-dialog, #hardware-dialog, #pins-dialog';
export const WINDOW_CLASS = 'bt-window';

/** `docked`: the windows that open beside the map. */
export function mountWindows(changed: () => void, docked = DOCKED): { show(on: boolean): void; close(): void } {
  const modal = HTMLDialogElement.prototype.showModal;
  let on = false,
    current: HTMLDialogElement | undefined;
  const compact = matchMedia('(max-width: 720px)');
  function closed(this: HTMLDialogElement): void {
    this.removeEventListener('close', closed);
    this.classList.remove(WINDOW_CLASS);
    if (current === this) current = undefined;
    changed();
  }
  function dock(this: HTMLDialogElement): void {
    // On a phone a window takes the whole screen anyway.
    if (!on || compact.matches || !this.matches(docked)) return modal.call(this);
    if (current && current !== this) current.close();
    if (this.open) return;
    current = this;
    this.classList.add(WINDOW_CLASS);
    this.addEventListener('close', closed);
    this.show();
    changed();
  }
  window.addEventListener('keydown', event => {
    // The browser gives Escape to modal windows only.
    if (event.key !== 'Escape' || !current || event.defaultPrevented || document.querySelector('dialog:modal')) return;
    event.preventDefault();
    if (current.dispatchEvent(new Event('cancel', { cancelable: true }))) current.close();
  });
  return {
    show(next) {
      on = next;
      if (!on) current?.close();
      if (on) HTMLDialogElement.prototype.showModal = dock;
      else if (HTMLDialogElement.prototype.showModal === dock) HTMLDialogElement.prototype.showModal = modal;
    },
    close: () => current?.close(),
  };
}
