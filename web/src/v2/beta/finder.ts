/** A search field and its answers: typed words, rows to click, the arrows and Enter. Each interface says where to look. */
import { make, setPlain } from './dom';
import { fold } from './named';

export interface Answer {
  label: string;
  where: string;
  run(): void;
}
export interface Finder {
  field: HTMLInputElement;
  results: HTMLElement;
  /** Empties the field and puts the answers away. */
  clear(): void;
}
/** `answers`: what is found for the folded words `wanted`, typed as `typed`. A click outside `box` puts the answers away. */
export function mountFinder(box: HTMLElement, answers: (wanted: string, typed: string) => Answer[], cleared: () => void = () => {}): Finder {
  const field = make('input'),
    results = make('div', 'bt-pane bt-results');
  field.type = 'search';
  results.hidden = true;
  function clear(): void {
    field.value = '';
    results.hidden = true;
    // The keys are the tools' again.
    field.blur();
    cleared();
  }
  field.oninput = () => {
    const wanted = fold(field.value.trim()),
      found = wanted ? answers(wanted, field.value) : [];
    results.replaceChildren(
      ...found.map(({ label, where, run }) => {
        const entry = make('button'),
          text = make('span'),
          place = make('small');
        setPlain(text, label);
        setPlain(place, where);
        entry.append(text, place);
        entry.onclick = () => {
          clear();
          run();
        };
        return entry;
      }),
      ...(found.length ? [] : [make('p', 'bt-note', 'Nothing with this name.')]),
    );
    results.hidden = !wanted;
  };
  field.onkeydown = event => {
    if (event.key === 'Escape') {
      clear();
      event.preventDefault();
    } else if (event.key === 'Enter') results.querySelector('button')?.click();
    else if (event.key === 'ArrowDown') {
      results.querySelector('button')?.focus();
      event.preventDefault();
    }
  };
  results.onkeydown = event => {
    const to = event.key === 'ArrowDown' ? document.activeElement?.nextElementSibling : event.key === 'ArrowUp' ? (document.activeElement?.previousElementSibling ?? field) : undefined;
    if (!to) return;
    (to as HTMLElement).focus();
    event.preventDefault();
  };
  document.addEventListener('pointerdown', event => {
    if (!results.hidden && !box.contains(event.target as Node)) results.hidden = true;
  });
  return { field, results, clear };
}
