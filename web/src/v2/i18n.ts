import { interfaceEnglish, interfaceFrench } from './interfaceMessages';
import { fixedText, forgetRuntimeMessages, mayMatch, translateRuntimeMessage } from './runtimeMessages';
import { LANGUAGES, LANGUAGE_STORAGE_KEY, isLanguage, preferredLanguage, type Language } from './languages';
import { isCatalogueText, loadLanguageTable, localeMessages } from './localeMessages';
import { onUnitsChange } from './units';
import { editingMessages } from './editingMessages';
import { roadEditorMessages } from './roadEditorMessages';
import { isolatedPlaceMessages } from './isolatedPlaceMessages';
import { linkedTownMessages } from './linkedTownMessages';
import { activityKindNames, activityResourceNames, urbanActivityNames, urbanCultureNames } from './urbanLabelNames';

export type { Language } from './languages';
export { LANGUAGES, LANGUAGE_STORAGE_KEY, resolveLanguage } from './languages';
const supported = isLanguage;
let language: Language = preferredLanguage(typeof location === 'undefined' ? '' : location.search);
const listeners = new Set<() => void>();
const dynamicBindings = new Map<Element, () => string>();
const registeredMessages: Record<string, { en: string; fr: string }> = Object.create(null);
/** English source strings that exist in the interface catalogue: French is the reverse lookup of interfaceEnglish. */
const reverseInterface = new Map<string, string>();
for (const [fr, en] of Object.entries(interfaceEnglish)) if (!reverseInterface.has(en)) reverseInterface.set(en, fr);
/** Whether a text has a translation: the same option names come back in many lists, each is looked up once, until a module registers new ones. */
const translatable = new Map<string, boolean>();
/** Feature modules register intentional UI copy without translating user values. */
export function registerMessages(messages: Record<string, { en: string; fr: string }>): void {
  translatable.clear();
  for (const [key, message] of Object.entries(messages)) {
    const normalized = { en: message.en.trim(), fr: message.fr.trim() };
    registeredMessages[key.trim()] = normalized;
    registeredMessages[normalized.en] = normalized;
    registeredMessages[normalized.fr] = normalized;
  }
}
/** English texts of every registered message, for coverage checks. */
export function registeredEnglishMessages(): string[] {
  return [...new Set(Object.values(registeredMessages).map(message => message.en))];
}
registerMessages(Object.fromEntries(editingMessages.map(row => [row[0], { en: row[0], fr: row[1] }])));
registerMessages(Object.fromEntries(roadEditorMessages.map(row => [row[0], { en: row[0], fr: row[1] }])));
registerMessages(Object.fromEntries(isolatedPlaceMessages.map(row => [row[0], { en: row[0], fr: row[1] }])));
registerMessages(Object.fromEntries(linkedTownMessages.map(row => [row[0], { en: row[0], fr: row[1] }])));
// Activity-site and culture names: the Places panel, the entity sheet and the urban controls read the same tables.
registerMessages(Object.fromEntries([...Object.values(urbanActivityNames), ...Object.values(activityKindNames), ...Object.values(activityResourceNames), ...Object.values(urbanCultureNames)].map(([en, fr]) => [en, { en, fr }])));
registerMessages({
  'Magna Urbis: Fantasy & Historical Map and City Generator': { en: 'Magna Urbis: Fantasy & Historical Map and City Generator', fr: 'Magna Urbis : générateur de cartes et de villes fantasy et historiques' },
  'Free fantasy and historical map generator in your browser: regions, rivers and towns down to streets, parcels and buildings, in 2D and 3D, across many cultures.': {
    en: 'Free fantasy and historical map generator in your browser: regions, rivers and towns down to streets, parcels and buildings, in 2D and 3D, across many cultures.',
    fr: 'Générateur gratuit de cartes fantasy et historiques dans votre navigateur : régions, rivières et villes jusqu’aux rues, parcelles et bâtiments, en 2D et en 3D, pour de nombreuses cultures.',
  },
});
export const getLanguage = (): Language => language;
export const numberLocale = (): string => LANGUAGES.find(item => item.code === language)!.locale;
export function translate(source: string, target: Language = language): string {
  const leading = source.match(/^\s*/)?.[0] ?? '',
    trailing = source.match(/\s*$/)?.[0] ?? '',
    body = source.trim();
  if (!body) return source;
  let translated: string;
  const bilingualTarget = target === 'fr' ? 'fr' : 'en';
  if (Object.hasOwn(registeredMessages, body)) translated = registeredMessages[body][bilingualTarget];
  else if (Object.hasOwn(interfaceEnglish, body)) translated = target === 'fr' ? body : interfaceEnglish[body];
  else if (Object.hasOwn(interfaceFrench, body)) translated = target === 'fr' ? interfaceFrench[body] : body;
  else if (target === 'fr' && reverseInterface.has(body)) translated = reverseInterface.get(body)!;
  else {
    if (target !== 'en' && target !== 'fr' && Object.hasOwn(localeMessages[target], body)) return leading + localeMessages[target][body] + trailing;
    translated = translateRuntimeMessage(body, target);
    if (target !== 'en' && target !== 'fr' && translated !== body) return leading + translated + trailing;
  }
  if (target !== 'en' && target !== 'fr') translated = localeMessages[target][translated] ?? translateCatalogTemplate(translated, target);
  return leading + translated + trailing;
}
/** Match complete registered UI templates and preserve every interpolated user value. */
const templateCache = new Map<string, { pattern: RegExp; keys: string[] }>();
const catalogTemplates = new Map<string, { template: string; translated: string; fixed: ReturnType<typeof fixedText> }[]>();
/** The templates of a language, listed when it is first shown. */
function catalogOf(target: Exclude<Language, 'en' | 'fr'>) {
  let known = catalogTemplates.get(target);
  if (!known) {
    known = Object.entries(localeMessages[target]).flatMap(([template, translated]) => (template.includes('{') ? [{ template, translated, fixed: fixedText(template) }] : []));
    catalogTemplates.set(target, known);
  }
  return known;
}
function translateCatalogTemplate(source: string, target: Exclude<Language, 'en' | 'fr'>): string {
  for (const { template, translated, fixed } of catalogOf(target)) {
    if (!mayMatch(fixed, source)) continue;
    let compiled = templateCache.get(template);
    if (!compiled) {
      const keys: string[] = [],
        parts = template.split(/(\{[a-zA-Z][a-zA-Z0-9_]*\})/g);
      const pattern = parts.map(part => (/^\{/.test(part) ? (keys.push(part.slice(1, -1)), '([\\s\\S]+?)') : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
      compiled = { pattern: new RegExp(`^${pattern}$`, 'u'), keys };
      templateCache.set(template, compiled);
    }
    const match = compiled.pattern.exec(source);
    if (!match) continue;
    const values = Object.fromEntries(compiled.keys.map((key, index) => [key, match[index + 1]]));
    return translated.replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}/g, (placeholder, key: string) => values[key] ?? placeholder);
  }
  return source;
}
function isTranslatable(source: string): boolean {
  const text = source.trim();
  let known = translatable.get(text);
  if (known === undefined) translatable.set(text, (known = hasTranslation(text)));
  return known;
}
function hasTranslation(text: string): boolean {
  // Numbers and signs read the same everywhere.
  return /\p{L}/u.test(text) && (Object.hasOwn(registeredMessages, text) || Object.hasOwn(interfaceEnglish, text) || Object.hasOwn(interfaceFrench, text) || isCatalogueText(text) || translateRuntimeMessage(text, 'en') !== text || translateRuntimeMessage(text, 'fr') !== text);
}
const ELEMENT = 1,
  TEXT = 3;
const protectedContent = '[data-l10n-keep],textarea,pre,code,script,style';
/** Register only intentional UI copy; user content, form values and technical JSON stay untouched. */
export function bindTree(root: ParentNode): void {
  const element = 'closest' in root ? (root as Element) : undefined;
  if (element?.closest(protectedContent)) return;
  if (element) bindAttributes(element);
  bindChildren(root, element, !!element?.closest('[data-i18n]'));
}
/** One descent: a protected element is left with all it holds, and `bound` says that a text belongs to an element already registered. */
function bindChildren(parent: ParentNode, element: Element | undefined, bound: boolean): void {
  let next: ChildNode | null;
  for (let node = parent.firstChild; node; node = next) {
    next = node.nextSibling;
    if (node.nodeType === ELEMENT) {
      const child = node as Element;
      if (child.matches(protectedContent)) continue;
      if (child.hasAttributes()) bindAttributes(child);
      if (child.firstChild) bindChildren(child, child, bound || child.hasAttribute('data-i18n'));
    } else if (element && !bound && node.nodeType === TEXT && isTranslatable((node as Text).data)) {
      const source = (node as Text).data;
      if (element.childNodes.length === 1) {
        element.setAttribute('data-i18n', source);
        element.textContent = translate(source);
        return;
      }
      const span = document.createElement('span');
      span.setAttribute('data-i18n', source);
      span.textContent = translate(source);
      node.replaceWith(span);
    }
  }
}
function bindAttributes(element: Element): void {
  for (const attr of ['aria-label', 'title', 'placeholder', 'alt']) {
    const source = element.getAttribute(attr);
    if (source && isTranslatable(source)) {
      element.setAttribute(`data-i18n-${attr}`, source);
      element.setAttribute(attr, translate(source));
    }
  }
}
/** The renderers provide controlled HTML; binding markers survive insertion and support live switching. */
export function localeHTML(source: string): string {
  const template = document.createElement('template');
  template.innerHTML = source;
  bindTree(template.content);
  return template.innerHTML;
}
export function setHTML(element: Element, source: string): void {
  dynamicBindings.delete(element);
  element.removeAttribute('data-i18n');
  element.innerHTML = localeHTML(source);
}
export function insertHTML(element: Element, position: InsertPosition, source: string): void {
  element.insertAdjacentHTML(position, localeHTML(source));
}
/** Writes an element's text through its single text node when it has one. Replacing the children (`textContent`) is a
 * child-list change, which the page's `:has()` rules answer with a style recalculation of the whole page (about 2 ms);
 * a text node's data change restyles nothing. */
export function writeText(element: Element, text: string): void {
  const node = element.firstChild;
  if (node && node === element.lastChild && node.nodeType === TEXT) {
    if ((node as Text).data !== text) (node as Text).data = text;
  } else element.textContent = text;
}
export function setText(element: Element, source: string): void {
  dynamicBindings.delete(element);
  element.removeAttribute('data-l10n-keep');
  element.setAttribute('data-i18n', source);
  writeText(element, translate(source));
}
export function setUserText(element: Element, value: string | undefined, fallback: string): void {
  dynamicBindings.delete(element);
  if (value) {
    element.removeAttribute('data-i18n');
    element.setAttribute('data-l10n-keep', '');
    element.textContent = value;
  } else setText(element, fallback);
}
export function nameHTML(value: string | undefined, fallback: string): string {
  const span = document.createElement('span');
  if (value) {
    span.setAttribute('data-l10n-keep', '');
    span.textContent = value;
  } else {
    span.setAttribute('data-i18n', fallback);
    span.textContent = translate(fallback);
  }
  return span.outerHTML;
}
export function numberHTML(value: number): string {
  return `<span data-i18n-number="${value}">${value.toLocaleString(numberLocale())}</span>`;
}
export function setDynamicText(element: Element, source: () => string): void {
  element.removeAttribute('data-i18n');
  dynamicBindings.set(element, source);
  element.textContent = translate(source());
}
/** The documentation is published on GitHub Pages; the app never serves it (local pages would open the V1). */
export const ATLAS_BASE = 'https://magna-urbis.org/scientific/';
export function atlasUrl(href = './scientific/index.html'): string {
  const local = new URL(href, document.baseURI),
    page = local.pathname.slice(local.pathname.lastIndexOf('/scientific/') + '/scientific/'.length) || 'index.html';
  const url = new URL(page + local.hash, ATLAS_BASE);
  url.pathname = url.pathname.replace(/\/(?:index|fr)\.html$/, language === 'fr' ? '/fr.html' : '/index.html');
  url.searchParams.set('lang', language);
  return url.href;
}
function applyDocumentLanguage(): void {
  document.documentElement.lang = language;
  document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
  document.title = translate('Magna Urbis: Fantasy & Historical Map and City Generator');
  document.querySelector('meta[name="description"]')?.setAttribute('content', translate('Free fantasy and historical map generator in your browser: regions, rivers and towns down to streets, parcels and buildings, in 2D and 3D, across many cultures.'));
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach(element => {
    if (!element.closest(protectedContent)) element.textContent = translate(element.getAttribute('data-i18n')!);
  });
  for (const attr of ['aria-label', 'title', 'placeholder', 'alt']) document.querySelectorAll(`[data-i18n-${attr}]`).forEach(element => element.setAttribute(attr, translate(element.getAttribute(`data-i18n-${attr}`)!)));
  for (const [element, value] of dynamicBindings) {
    if (!element.isConnected) {
      dynamicBindings.delete(element);
      continue;
    }
    element.textContent = translate(value());
  }
  document.querySelectorAll<HTMLAnchorElement>('a[href*="scientific/"]').forEach(link => (link.href = atlasUrl(link.href)));
  const select = document.querySelector<HTMLSelectElement>('#language-select');
  if (select) select.value = language;
  document.querySelectorAll('[data-i18n-number]').forEach(element => {
    element.textContent = Number(element.getAttribute('data-i18n-number')).toLocaleString(numberLocale());
  });
}
let asked: Language | undefined;
export function setLanguage(next: Language): void {
  if (!supported(next)) return;
  asked = next;
  const table = loadLanguageTable(next);
  if (!table) return showLanguage(next);
  // The page keeps its language until the other one is there, and when it cannot be had.
  table.then(
    () => asked === next && showLanguage(next),
    error => {
      console.warn('Language unavailable', error);
      const select = document.querySelector<HTMLSelectElement>('#language-select');
      if (asked === next && select) select.value = language;
    },
  );
}
function showLanguage(next: Language): void {
  forgetRuntimeMessages();
  language = next;
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
  } catch {
    /* Private mode remains usable. */
  }
  if (typeof history !== 'undefined') {
    const url = new URL(location.href);
    url.searchParams.set('lang', next);
    history.replaceState(history.state, '', url);
  }
  applyDocumentLanguage();
  listeners.forEach(listener => listener());
}
export function onLanguageChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function initializeLanguage(): void {
  applyDocumentLanguage();
  try {
    if (new URLSearchParams(location.search).has('lang')) localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    /* Optional preference. */
  }
}
onUnitsChange(() => {
  if (typeof document !== 'undefined') applyDocumentLanguage();
});
