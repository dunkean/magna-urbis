/** Keep preset identifiers and translated option text intact; only decorate the displayed label. */
export function markStyleCustomized(select: HTMLSelectElement, customized: boolean): void {
  for (const option of Array.from(select.options)) option.label = `${option.text}${customized && option.selected ? ' *' : ''}`;
  select.dataset.styleCustomized = String(customized);
}
