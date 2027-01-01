/** Keyboard commands of the workshop, by what has the focus. */
export type Focus = 'text' | 'choice' | 'page';
export type Shortcut = 'save' | 'undo' | 'redo' | 'cancel' | 'remove';

export function focusOf(target: EventTarget | null): Focus {
  if (target instanceof HTMLInputElement && !['checkbox', 'radio', 'button', 'file'].includes(target.type)) return 'text';
  return target instanceof HTMLInputElement || target instanceof HTMLSelectElement ? 'choice' : 'page';
}

/** A text field keeps its own undo. A list keeps its plain keys. Saving always belongs to the workshop. */
export function shortcut({ key, ctrlKey, metaKey, shiftKey }: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey'>, focus: Focus): Shortcut | undefined {
  const letter = key.toLowerCase();
  if (ctrlKey || metaKey) {
    if (letter === 's') return 'save';
    if (focus === 'text') return;
    if (letter === 'z') return shiftKey ? 'redo' : 'undo';
    if (letter === 'y') return 'redo';
  } else if (focus === 'page') {
    if (letter === 'escape') return 'cancel';
    if (letter === 'delete') return 'remove';
  }
}
