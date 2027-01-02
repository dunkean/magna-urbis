export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const made = document.createElement(tag);
  if (className) made.className = className;
  if (text) made.textContent = text;
  if (made instanceof HTMLButtonElement) made.type = 'button';
  return made;
};
/** A button that is a picture: its name is its title. */
export function iconButton(icon: SVGElement, name: string, act: () => void, className = 'g-icon'): HTMLButtonElement {
  const button = el('button', className);
  button.append(icon);
  button.title = name;
  button.setAttribute('aria-label', name);
  button.onclick = act;
  return button;
}
