import { setText, translate } from '../i18n';

export function button(text: string, action: () => void, className = ''): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  setText(element, text);
  element.onclick = action;
  return element;
}
export function labelled(text: string, control: HTMLElement): HTMLLabelElement {
  const label = document.createElement('label'),
    name = document.createElement('span');
  setText(name, text);
  label.append(name, control);
  return label;
}
export function range(min: number, max: number, step: number, value: number, change: (value: number) => void, name?: string): HTMLInputElement {
  const input = document.createElement('input');
  Object.assign(input, { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
  if (name) input.setAttribute('aria-label', translate(name));
  input.oninput = () => change(Number(input.value));
  return input;
}
export function saveFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob),
    link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export const fileName = (name: string): string =>
  name
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase() || 'battlemap';
/** A modal of its own, removed from the page once closed. `tell` writes its status line: a page toast lies under a modal. */
export function openDialog(id: string, title: string, closed?: () => void): { dialog: HTMLDialogElement; body: HTMLElement; tell(message: string, error?: boolean): void } {
  const dialog = document.createElement('dialog'),
    head = document.createElement('div'),
    heading = document.createElement('h2'),
    body = document.createElement('div'),
    close = document.createElement('button');
  dialog.id = id;
  head.className = 'dialog-head';
  setText(heading, title);
  close.type = 'button';
  close.textContent = '×';
  close.setAttribute('aria-label', translate('Close'));
  close.onclick = () => dialog.close();
  dialog.setAttribute('aria-label', translate(title));
  head.append(heading, close);
  const status = document.createElement('p');
  status.className = 'battlemap-status';
  status.setAttribute('role', 'status');
  dialog.append(head, status, body);
  dialog.addEventListener('close', () => {
    closed?.();
    dialog.remove();
  });
  document.body.append(dialog);
  dialog.showModal();
  return {
    dialog,
    body,
    tell(message, error = false) {
      status.textContent = message;
      status.classList.toggle('is-error', error);
    },
  };
}
