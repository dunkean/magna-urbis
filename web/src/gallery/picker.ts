/** The list of building types: a button, then a search over the types by kind. */
export interface Choice {
  value: string;
  label: string;
  group: string;
  /** Other names it is found by: the first that matches is shown beside it. */
  also?: readonly string[];
}
const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export class Picker {
  readonly root = document.createElement('div');
  private readonly button = document.createElement('button');
  private readonly panel = document.createElement('div');
  private readonly search = document.createElement('input');
  private readonly list = document.createElement('div');
  private active = -1;

  constructor(
    private readonly choices: readonly Choice[],
    private value: string,
    private readonly words: { label: string; search: string; none: string },
    private readonly chosen: (value: string) => void,
  ) {
    this.root.className = 'g-picker';
    this.button.type = 'button';
    this.button.className = 'g-type';
    this.button.setAttribute('aria-haspopup', 'listbox');
    this.button.setAttribute('aria-label', words.label);
    this.panel.className = 'g-panel';
    this.panel.hidden = true;
    this.search.type = 'search';
    this.search.placeholder = words.search;
    this.search.setAttribute('aria-label', words.search);
    this.list.className = 'g-list';
    this.list.setAttribute('role', 'listbox');
    this.panel.append(this.search, this.list);
    this.root.append(this.button, this.panel);
    this.name();
    this.button.onclick = () => this.open(this.panel.hidden);
    this.search.oninput = () => this.fill();
    this.root.onkeydown = event => this.key(event);
    this.root.addEventListener('focusout', event => {
      if (!this.root.contains(event.relatedTarget as Node | null)) this.open(false);
    });
  }
  private name(): void {
    this.button.textContent = this.choices.find(choice => choice.value === this.value)?.label ?? this.value;
  }
  private open(shown: boolean): void {
    if (this.panel.hidden === !shown) return;
    this.panel.hidden = !shown;
    this.button.setAttribute('aria-expanded', String(shown));
    if (!shown) return;
    this.search.value = '';
    this.fill();
    this.search.focus();
  }
  private get options(): HTMLElement[] {
    return Array.from(this.list.querySelectorAll<HTMLElement>('[role=option]'));
  }
  private fill(): void {
    const words = plain(this.search.value).split(/\s+/).filter(Boolean),
      holds = (text: string): boolean => words.every(word => plain(text).includes(word)),
      found = this.choices.filter(({ label, group, also }) => holds(`${label} ${group}`) || also?.some(holds)),
      nodes: HTMLElement[] = [];
    let group = '';
    for (const choice of found) {
      if (choice.group !== group) {
        group = choice.group;
        const head = document.createElement('div');
        head.className = 'g-kind';
        head.textContent = group;
        nodes.push(head);
      }
      const option = document.createElement('button');
      option.type = 'button';
      option.tabIndex = -1;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(choice.value === this.value));
      option.textContent = choice.label;
      const other = words.length && !holds(`${choice.label} ${choice.group}`) ? choice.also?.find(holds) : undefined;
      if (other) {
        const name = document.createElement('small');
        name.textContent = other;
        option.append(name);
      }
      option.onclick = () => this.pick(choice.value);
      nodes.push(option);
    }
    if (!found.length) {
      const none = document.createElement('p');
      none.textContent = this.words.none;
      nodes.push(none);
    }
    this.list.replaceChildren(...nodes);
    this.mark(
      Math.max(
        0,
        found.findIndex(choice => choice.value === this.value),
      ),
    );
  }
  private mark(index: number): void {
    const options = this.options;
    this.active = Math.max(0, Math.min(options.length - 1, index));
    options.forEach((option, i) => option.classList.toggle('g-active', i === this.active));
    options[this.active]?.scrollIntoView({ block: 'nearest' });
  }
  private pick(value: string): void {
    this.open(false);
    this.button.focus();
    if (value === this.value) return;
    this.value = value;
    this.name();
    this.chosen(value);
  }
  private key(event: KeyboardEvent): void {
    if (this.panel.hidden) return;
    const moves: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 };
    if (moves[event.key]) this.mark(this.active + moves[event.key]);
    else if (event.key === 'Enter' && event.target === this.search) this.options[this.active]?.click();
    else if (event.key === 'Escape') {
      this.open(false);
      this.button.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
}
