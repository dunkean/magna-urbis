/** The rows of the page's own forms, as a search reads them. */
const FIELD = '.parameter-field, .stage-field, .regional-population-field, .style-studio-param, .regional-exit-row, .terrain-width-row';
/** Fields a group shows (one form row each). */
export const fieldsOf = (host: Element): HTMLElement[] => Array.from(host.querySelectorAll<HTMLElement>(FIELD)).filter(field => !field.parentElement?.closest(FIELD));
export const caption = (field: Element): string => field.getAttribute('aria-label') ?? (field.querySelector('.parameter-caption, .label, label, .regional-exit-name') ?? field).textContent?.replace(/\s+/g, ' ').trim() ?? '';
export const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Every word asked, in any order. */
export const said = (text: string, wanted: string): boolean => {
  const all = plain(text);
  return wanted.split(/\s+/).every(word => all.includes(word));
};
