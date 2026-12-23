/** The "Generative illustration (GenAI)" switch of Settings: a preference of this browser, off until the user turns it on. */
import { setText } from '../i18n';
import { T } from './messages';

const KEY = 'magna-urbis-v2-genai';
const listeners = new Set<(on: boolean) => void>();
export function genAiEnabled(): boolean {
  try {
    return globalThis.localStorage?.getItem(KEY) === 'true';
  } catch {
    return false;
  }
}
export function setGenAiEnabled(on: boolean): void {
  try {
    globalThis.localStorage?.setItem(KEY, String(on));
  } catch {
    /* The switch still works for this page when preferences cannot be saved. */
  }
  for (const listener of listeners) listener(on);
}
/** Calls `listener` now and at each change. */
export function onGenAi(listener: (on: boolean) => void): void {
  listeners.add(listener);
  listener(genAiEnabled());
}

/** The switch and its explanation, a section of the Settings dialog. */
export function genAiSetting(): HTMLElement {
  const section = document.createElement('section'),
    label = document.createElement('label'),
    input = document.createElement('input'),
    name = document.createElement('span'),
    help = document.createElement('p');
  section.id = 'genai-setting';
  label.className = 'checkline';
  input.type = 'checkbox';
  input.id = 'genai-enabled';
  input.onchange = () => setGenAiEnabled(input.checked);
  onGenAi(on => (input.checked = on));
  setText(name, T.genAi);
  help.className = 'hint';
  setText(help, T.genAiHelp);
  label.append(input, name);
  section.append(label, help);
  return section;
}
