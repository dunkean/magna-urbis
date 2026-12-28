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
  refresh(): void;
  /** Empties the field and puts the answers away. */
  clear(): void;
}
/** `answers`: what is found for the folded words `wanted`, typed as `typed`. A click outside `box` puts the answers away. */
export function mountFinder(box: HTMLElement, answers: (wanted: string, typed: string) => Answer[], cleared: () => void = () => {}, towns?: HTMLButtonElement): Finder {
  const field = make('input'),
    results = make('div', 'bt-pane bt-results');
  field.type = 'search';
  function hide(): void {
    results.hidden = true;
    towns?.setAttribute('aria-expanded', 'false');
  }
  hide();
  function clear(): void {
    field.value = '';
    hide();
    // The keys are the tools' again.
    field.blur();
    cleared();
  }
  function show(): void {
    const wanted = fold(field.value.trim());
    if (!wanted && (!towns || towns.disabled)) return hide();
    const found = answers(wanted, field.value);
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
      ...(found.length ? [] : [make('p', 'bt-note', wanted ? 'Nothing with this name.' : 'No towns yet.')]),
    );
    results.scrollTop = 0;
    results.hidden = false;
    towns?.setAttribute('aria-expanded', String(!wanted));
  }
  field.oninput = show;
  if (towns) {
    towns.onkeydown = event => {
      if (event.key === 'Enter') event.stopPropagation();
      if (event.key === 'Escape' && !results.hidden) {
        event.preventDefault();
        clear();
      }
    };
    field.onfocus = () => {
      if (results.hidden) show();
    };
    towns.onclick = () => {
      if (towns.getAttribute('aria-expanded') === 'true') return clear();
      field.value = '';
      show();
      field.focus();
    };
  }
  field.onkeydown = event => {
    if (event.key === 'Escape') {
      clear();
      event.preventDefault();
    } else if (!results.hidden && event.key === 'Enter') {
      results.querySelector('button')?.click();
      event.preventDefault();
    } else if (!results.hidden && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      results.querySelector<HTMLElement>(event.key === 'ArrowDown' ? 'button' : 'button:last-child')?.focus();
      event.preventDefault();
    }
  };
  results.onkeydown = event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      clear();
      return;
    }
    if (event.key === 'Enter') event.stopPropagation();
    const to = event.key === 'ArrowDown' ? document.activeElement?.nextElementSibling : event.key === 'ArrowUp' ? (document.activeElement?.previousElementSibling ?? field) : undefined;
    if (!to) return;
    (to as HTMLElement).focus();
    event.preventDefault();
  };
  document.addEventListener(
    'pointerdown',
    event => {
      if (!results.hidden && !box.contains(event.target as Node)) hide();
    },
    true,
  );
  return {
    field,
    results,
    clear,
    refresh: () => {
      if (results.hidden) return;
      const top = results.scrollTop,
        index = Array.from(results.children).findIndex(row => row === document.activeElement);
      show();
      results.scrollTop = top;
      if (index >= 0) results.querySelectorAll('button')[index]?.focus({ preventScroll: true });
    },
  };
}
