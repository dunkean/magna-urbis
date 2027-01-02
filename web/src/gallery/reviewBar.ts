/** The review's own controls: a flag on each building and row, the note under it, and the list to copy. Nothing of it exists for visitors. */
import { line } from '../v2/beta/dom';
import { el, iconButton } from './element';
import { GALLERY_TEXT, translate } from './messages';
import { Review, type Mark } from './review';

type Place = Omit<Mark, 'note'>;
const markKey = ({ culture, type, seed }: Place): string => [culture, type, seed ?? ''].join('|');
const shelf = (): Storage | undefined => {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
};
export class ReviewTools {
  readonly review = new Review(shelf());
  readonly root = el('div', 'g-review');
  private readonly said = el('span');
  private form?: HTMLFormElement;
  constructor() {
    const copy = el('button', 'g-button', translate(GALLERY_TEXT.copyMarks)),
      clear = el('button', 'g-button', translate(GALLERY_TEXT.clearMarks));
    copy.onclick = async () => {
      const text = this.review.text();
      try {
        await navigator.clipboard.writeText(text);
        this.said.textContent = translate(GALLERY_TEXT.copied);
      } catch {
        prompt(translate(GALLERY_TEXT.copyMarks), text);
      }
    };
    clear.onclick = () => {
      if (!confirm(translate(GALLERY_TEXT.clearAsk))) return;
      this.review.clear();
      for (const flag of Array.from(document.querySelectorAll('.g-flag[aria-pressed="true"]'))) this.show(flag as HTMLButtonElement, undefined);
      this.count();
    };
    this.said.setAttribute('role', 'status');
    this.root.append(this.said, copy, clear);
    this.count();
  }
  private count(): void {
    this.said.textContent = translate(GALLERY_TEXT.marks).replace('{count}', String(this.review.count));
  }
  flag(place: Place): HTMLButtonElement {
    const flag = iconButton(line('pin'), translate(GALLERY_TEXT.mark), () => this.ask(flag, place), 'g-flag');
    flag.dataset.mark = markKey(place);
    this.show(flag, this.review.note(place));
    return flag;
  }
  private show(flag: HTMLButtonElement, note: string | undefined): void {
    flag.setAttribute('aria-pressed', String(note !== undefined));
    flag.title = note || translate(GALLERY_TEXT.mark);
  }
  private ask(flag: HTMLButtonElement, place: Place): void {
    this.form?.remove();
    const form = (this.form = el('form', 'g-note-form')),
      note = el('textarea'),
      keep = el('button', 'g-button', translate(GALLERY_TEXT.keep)),
      drop = el('button', 'g-button', translate(GALLERY_TEXT.unmark)),
      box = flag.getBoundingClientRect();
    const end = (): void => {
      form.remove();
      flag.focus();
    };
    const set = (text: string | undefined): void => {
      const kept = this.review.set(place, text);
      // The same building may show its flag in its row and large.
      for (const same of Array.from(document.querySelectorAll<HTMLButtonElement>('.g-flag'))) if (same.dataset.mark === markKey(place)) this.show(same, text);
      this.count();
      if (!kept) this.said.textContent = translate(GALLERY_TEXT.notKept);
      end();
    };
    note.rows = 3;
    note.maxLength = 400;
    note.placeholder = translate(GALLERY_TEXT.notePlaceholder);
    note.setAttribute('aria-label', note.placeholder);
    note.value = this.review.note(place) ?? '';
    keep.type = 'submit';
    form.onsubmit = event => {
      event.preventDefault();
      set(note.value);
    };
    drop.onclick = () => set(undefined);
    form.onkeydown = event => {
      event.stopPropagation();
      if (event.key === 'Escape') end();
      else if (event.key === 'Enter' && !event.shiftKey && event.target === note) {
        event.preventDefault();
        set(note.value);
      }
    };
    form.append(note, keep, drop);
    document.body.append(form);
    form.style.left = `${Math.max(8, Math.min(innerWidth - form.offsetWidth - 8, box.left))}px`;
    form.style.top = `${Math.max(8, Math.min(innerHeight - form.offsetHeight - 8, box.bottom + 4))}px`;
    note.focus();
  }
}
