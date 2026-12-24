/** The sheet of a note: its title, what the players know, and the secret under its wax. */
import type { MapPin } from '../../contracts';
import { hasSecret, isSealed, playersPin } from '../../gameNotes';
import { mountLabelTypography } from '../../labelStyleEditor';
import { button, line, make, setPlain, setText, setTitle, square, words } from '../dom';
import { splitOf, type Desk } from './desk';
import { sealOf, sealSvg } from './seal';

const WIDTH = 326,
  GAP = 58;
export interface Sheet {
  element: HTMLElement;
  /** `fresh`: just placed, so Escape before a word is written takes it back. */
  open(index: number, fresh?: boolean): void;
  close(): void;
  sync(): void;
}

export function mountSheet(desk: Desk, room: () => { left: number; top: number; right: number; bottom: number }): Sheet {
  const { showing, map } = desk,
    element = make('aside', 'bt-pane bt-note-sheet'),
    head = make('header'),
    mark = make('b', 'bt-n-number'),
    title = make('input', 'bt-serif'),
    write = make('div', 'bt-n-write'),
    read = make('div', 'bt-n-read'),
    known = make('textarea'),
    secret = make('textarea'),
    fold = make('section', 'bt-n-fold'),
    wax = make('button', 'bt-n-wax'),
    state = make('small'),
    onMap = make('input'),
    hidden = make('input'),
    lettering = make('details', 'bt-n-lettering');
  element.hidden = true;
  element.id = 'beta-note';
  title.maxLength = 80;
  known.rows = 3;
  secret.rows = 3;
  known.maxLength = secret.maxLength = 20000;
  onMap.type = hidden.type = 'checkbox';
  let index = -1,
    fresh = false;
  const pin = (): MapPin | undefined => desk.pins()[index];
  /** `key`: the words of one field, typed in several goes, are one step to undo. */
  function edit(patch: Partial<MapPin>, key?: string): void {
    const at = index;
    fresh = false;
    desk.change(
      words('Note'),
      settings => {
        settings.pins = (settings.pins ?? []).map((each, i) => {
          if (i !== at) return each;
          const next = { ...each, ...patch };
          for (const name of Object.keys(patch) as (keyof MapPin)[]) if (next[name] === undefined || next[name] === '' || next[name] === false) delete next[name];
          return next;
        });
      },
      key && `note-${at}-${key}`,
    );
  }
  const typed = (field: HTMLInputElement | HTMLTextAreaElement, key: 'text' | 'note' | 'secret'): void => {
    field.onchange = () => edit({ [key]: field.value.trim() || undefined }, key);
  };
  typed(title, 'text');
  typed(known, 'note');
  typed(secret, 'secret');
  // The wax takes as soon as there is something to seal.
  secret.oninput = () => syncSeal(!!secret.value.trim());
  title.onkeydown = event => event.key === 'Enter' && known.focus();
  wax.onclick = () => {
    if (secret.value.trim() !== (pin()?.secret ?? '')) edit({ secret: secret.value.trim() || undefined }, 'secret');
    const now = pin();
    if (now && hasSecret(now)) edit({ unsealed: isSealed(now) || undefined });
    else secret.focus();
  };
  onMap.onchange = () => edit({ showText: onMap.checked || undefined });
  hidden.onchange = () => edit({ hidden: hidden.checked || undefined });
  const letteringName = make('summary', '', 'Lettering of the title');
  lettering.append(letteringName);
  let letters: ReturnType<typeof mountLabelTypography> | undefined;
  lettering.ontoggle = () => {
    if (!lettering.open || letters) return;
    letters = mountLabelTypography(lettering, style => edit({ typography: style }, 'typography'));
    letters.sync(pin()?.typography, title.value);
  };

  function remove(): void {
    const at = index;
    close();
    desk.change(words('Note removed'), settings => {
      const pins = (settings.pins ?? []).filter((_, i) => i !== at);
      if (pins.length) settings.pins = pins;
      else delete settings.pins;
    });
  }
  const check = (label: string, input: HTMLInputElement): HTMLElement => {
    const box = make('label', 'bt-n-check');
    box.append(input, make('span', '', label));
    return box;
  };
  const captioned = (label: string, field: HTMLElement): HTMLElement => {
    const box = make('label', 'bt-n-field');
    box.append(make('span', '', label), field);
    return box;
  };
  head.append(
    mark,
    title,
    square('close', 'Close', () => close()),
  );
  const foldHead = make('div');
  foldHead.append(make('span', '', 'Secret'), state);
  fold.append(foldHead, secret, wax);
  const foot = make('div', 'bt-n-foot');
  foot.append(check('Title on the map', onMap), check('Hide the whole note from the players', hidden), button('Remove', remove, 'bt-quiet', line('trash')));
  write.append(captioned('What the players know', known), fold, foot, lettering);
  element.append(head, write, read);
  element.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    const untouched = fresh && known.value === '' && secret.value === '' && title.value === (pin()?.text ?? '');
    if (untouched) remove();
    else close();
  });

  function syncSeal(filled: boolean): void {
    const now = pin(),
      sealed = filled && !now?.unsealed;
    wax.replaceChildren(sealSvg({ wax: sealed, hidden: false }, '✦', filled && !sealed));
    wax.disabled = !filled;
    setTitle(wax, sealed ? 'Break the seal: the players know it' : 'Seal it again');
    fold.dataset.state = !filled ? 'empty' : sealed ? 'sealed' : 'broken';
    setText(state, !filled ? 'For you alone' : sealed ? 'Sealed: for you alone' : 'The players know it now');
  }
  /** Left of the curtain, or on the players' screen, the sheet only says what they know. */
  function forPlayers(): boolean {
    const at: [number, number] = [0, 0],
      now = pin();
    return showing.table || (!!now && showing.curtain !== undefined && desk.state.client.viewer.projection().project(now.x, now.y, at) && at[0] < splitOf(showing, map.clientWidth));
  }
  function sync(): void {
    const now = pin();
    if (element.hidden) return;
    if (!now) return close();
    const reading = forPlayers(),
      open = playersPin(now);
    if (reading && !open) return close();
    element.classList.toggle('bt-read', reading);
    mark.replaceChildren(sealSvg(reading ? { wax: false, hidden: false } : sealOf(now), String(index + 1)));
    write.hidden = reading;
    read.hidden = !reading;
    title.readOnly = reading;
    title.placeholder = words('Title');
    title.setAttribute('aria-label', title.placeholder);
    // A field in use keeps what is being typed.
    for (const [field, value] of [
      [title, now.text],
      [known, now.note],
      [secret, now.secret],
    ] as const)
      if (field !== document.activeElement) field.value = value ?? '';
    onMap.checked = !!now.showText;
    hidden.checked = !!now.hidden;
    if (reading) {
      const parts = [open?.note, open?.secret].filter(text => !!text).map(text => setPlainOn(make('p'), text!));
      read.replaceChildren(...parts);
      // Nothing of the secret stays behind in the page the players look at.
      secret.value = '';
    } else syncSeal(!!secret.value.trim());
    letters?.sync(now.typography, title.value);
  }
  const setPlainOn = (paragraph: HTMLElement, text: string): HTMLElement => (setPlain(paragraph, text), paragraph);

  function put(): void {
    const now = pin(),
      at: [number, number] = [0, 0];
    if (!now) return;
    desk.state.client.viewer.projection().project(now.x, now.y, at);
    const free = room(),
      height = element.offsetHeight,
      right = at[0] + GAP + WIDTH <= free.right || at[0] - GAP - WIDTH < free.left,
      left = Math.max(free.left, Math.min(free.right - WIDTH, right ? at[0] + GAP : at[0] - GAP - WIDTH)),
      top = Math.max(free.top, Math.min(free.bottom - height, at[1] - 50));
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
    showing.sheet = { left, top, width: WIDTH, height };
  }
  /** What is still being typed, before the sheet goes. */
  function flush(): void {
    if (element.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }
  function close(): void {
    if (element.hidden) return;
    flush();
    element.hidden = true;
    index = -1;
    showing.selected = showing.sheet = undefined;
    desk.refresh();
  }
  return {
    element,
    open(next, isNew = false) {
      if (!element.hidden) flush();
      if (!desk.pins()[next]) return;
      index = next;
      showing.selected = next;
      element.hidden = false;
      lettering.open = false;
      sync();
      // Hidden from the players: the click said nothing.
      if (element.hidden) return;
      put();
      fresh = isNew;
      if (isNew) {
        title.focus();
        title.select();
      }
      desk.refresh();
    },
    close,
    sync,
  };
}
