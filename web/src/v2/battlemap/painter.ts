/** "Paint with GPT Image": the key, a few choices and one button, at the top of the battlemap collection. */
import { setText, translate } from '../i18n';
import { button, labelled } from './dom';
import { T } from './messages';
import { IMAGE_MODELS, IMAGE_SIDES, imageSize, paintWithOpenAi, saveKey, savedKey } from './openai';
import { genAiEnabled, onGenAi, setGenAiEnabled } from './preference';
import { PAINT_STYLES, type PaintStyle } from './prompt';

const CHOICES = 'magna-urbis-paint';
interface Choices {
  model: string;
  quality: string;
  side: number;
  style: PaintStyle;
}
/** The picture being painted. It outlives the window: closing it loses nothing that OpenAI bills. */
let running: { started: number; abort: AbortController } | undefined;

export interface PainterHost {
  /** Paints the framed view: `paint` turns a source and its prompt into a picture. */
  run(paint: (source: Blob, prompt: string) => Promise<Blob>, style: PaintStyle, wishes: string): Promise<void>;
  tell(message: string, error?: boolean): void;
  open(): boolean;
}
export interface Painter {
  element: HTMLElement;
  /** Starts from another button, such as the one of a prepared card. */
  start(run?: PainterHost['run']): Promise<void>;
}

function select(options: readonly (readonly [string, string])[], value: string, change: (value: string) => void): HTMLSelectElement {
  const element = document.createElement('select');
  for (const [id, label] of options) {
    const option = document.createElement('option');
    option.value = id;
    setText(option, label);
    element.append(option);
  }
  element.value = value;
  if (element.selectedIndex < 0) element.selectedIndex = 0;
  element.onchange = () => change(element.value);
  return element;
}

export function mountPainter(host: PainterHost): Painter {
  let saved: Partial<Choices> = {};
  try {
    saved = JSON.parse(localStorage.getItem(CHOICES) ?? '{}') as Partial<Choices>;
  } catch {
    /* The defaults serve. */
  }
  const choices: Choices = { model: IMAGE_MODELS[0][0], quality: 'high', side: IMAGE_SIDES[0], style: 'battlemap', ...saved };
  const keep = <K extends keyof Choices>(name: K, value: Choices[K]): void => {
    choices[name] = value;
    try {
      localStorage.setItem(CHOICES, JSON.stringify(choices));
    } catch {
      /* The choice still holds for this window. */
    }
  };

  const element = document.createElement('section'),
    offer = button(T.paintOn, () => setGenAiEnabled(true)),
    form = document.createElement('form'),
    key = document.createElement('input'),
    remember = document.createElement('input'),
    wishes = document.createElement('input'),
    help = document.createElement('p'),
    fields = document.createElement('div'),
    bar = document.createElement('div');
  element.className = 'battlemap-painter';
  const stored = savedKey();
  Object.assign(key, { type: 'password', autocomplete: 'off', spellcheck: false, value: stored.key, placeholder: 'sk-…' });
  key.id = 'openai-key';
  Object.assign(remember, { type: 'checkbox', checked: stored.remembered });
  const store = (): void => saveKey(key.value.trim(), remember.checked);
  key.onchange = remember.onchange = store;
  wishes.maxLength = 400;
  wishes.id = 'paint-wishes';
  const rememberLabel = labelled(T.rememberKey, remember);
  rememberLabel.className = 'checkline';
  rememberLabel.prepend(remember);
  fields.className = 'battlemap-painter-fields';
  fields.append(
    labelled(T.openAiKey, key),
    labelled(
      T.paintStyle,
      select(
        PAINT_STYLES.map(style => [style.id, style.label] as const),
        choices.style,
        value => keep('style', value as PaintStyle),
      ),
    ),
    labelled(
      T.model,
      select(IMAGE_MODELS, choices.model, value => keep('model', value)),
    ),
    labelled(
      T.quality,
      select(
        [
          ['low', T.low],
          ['medium', T.medium],
          ['high', T.high],
        ],
        choices.quality,
        value => keep('quality', value),
      ),
    ),
    labelled(
      T.pictureSize,
      select(
        IMAGE_SIDES.map(side => [String(side), `${side} px`] as const),
        String(choices.side),
        value => keep('side', Number(value)),
      ),
    ),
    labelled(T.wishes, wishes),
  );
  const go = button(T.paintView, () => undefined, 'primary');
  go.type = 'submit';
  go.id = 'paint-view';
  const cancel = button(T.cancelPaint, () => running?.abort.abort());
  bar.className = 'battlemap-actions';
  bar.append(go, cancel, rememberLabel);
  help.className = 'hint';
  setText(help, T.paintHelp);
  form.append(fields, bar, help);
  element.append(offer, form);
  // Pages of one origin share the preference: the switch of Settings opens and closes this panel too.
  offer.hidden = genAiEnabled();
  form.hidden = !offer.hidden;
  onGenAi(on => {
    offer.hidden = on;
    form.hidden = !on;
  });

  function sync(): void {
    go.disabled = !!running;
    cancel.hidden = !running;
  }
  /** Says how long the picture has been in the making, for as long as this window is open. */
  function follow(): void {
    sync();
    if (!running || !host.open()) return;
    host.tell(translate(T.painting).replace('{seconds}', String(Math.round((performance.now() - running.started) / 1000))));
    setTimeout(follow, 1000);
  }
  async function start(run: PainterHost['run'] = host.run): Promise<void> {
    if (running) return;
    if (!genAiEnabled()) setGenAiEnabled(true);
    if (!key.value.trim()) {
      host.tell(translate(T.keyMissing), true);
      key.focus();
      return;
    }
    store();
    const abort = new AbortController();
    running = { started: performance.now(), abort };
    follow();
    try {
      await run(
        async (source, prompt) => {
          const picture = await createImageBitmap(source),
            size = imageSize(picture.width, picture.height, choices.side);
          picture.close();
          return paintWithOpenAi({ key: key.value.trim(), model: choices.model, quality: choices.quality, prompt, source, size, signal: abort.signal });
        },
        choices.style,
        wishes.value.trim(),
      );
      running = undefined;
    } catch (error) {
      running = undefined;
      host.tell(error instanceof Error ? error.message : String(error), true);
    }
    sync();
  }
  form.onsubmit = event => {
    event.preventDefault();
    void start();
  };
  follow();
  return { element, start };
}
