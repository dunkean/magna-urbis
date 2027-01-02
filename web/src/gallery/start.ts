/**
 * The first thing of the gallery that runs: written into the page by scripts/gallery_start_plugin.ts, before its scripts are there.
 * It asks for the engine at once and shows how far the page is, until the first row of buildings is on the screen.
 */
import { preferredLanguage, type Language } from '../v2/languages';

/** Engine, compilation, first buildings: what each says. */
const WORDS: Record<Language, readonly [download: string, prepare: string, draw: string]> = {
  en: ['Downloading the building engine', 'Preparing the engine', 'Drawing the first buildings: {n} of {all}'],
  fr: ['Téléchargement du moteur de bâtiments', 'Préparation du moteur', 'Dessin des premiers bâtiments : {n} sur {all}'],
  es: ['Descargando el motor de edificios', 'Preparando el motor', 'Dibujando los primeros edificios: {n} de {all}'],
  pt: ['Baixando o motor de edifícios', 'Preparando o motor', 'Desenhando os primeiros edifícios: {n} de {all}'],
  zh: ['正在下载建筑引擎', '正在准备引擎', '正在绘制第一批建筑：{n} / {all}'],
  ar: ['جارٍ تنزيل محرك المباني', 'جارٍ تجهيز المحرك', 'جارٍ رسم المباني الأولى: {n} من {all}'],
  ru: ['Загрузка движка зданий', 'Подготовка движка', 'Отрисовка первых зданий: {n} из {all}'],
  ja: ['建物エンジンをダウンロード中', 'エンジンを準備中', '最初の建物を描画中：{n} / {all}'],
  de: ['Gebäude-Engine wird geladen', 'Engine wird vorbereitet', 'Erste Gebäude werden gezeichnet: {n} von {all}'],
  it: ['Download del motore degli edifici', 'Preparazione del motore', 'Disegno dei primi edifici: {n} di {all}'],
  pl: ['Pobieranie silnika budynków', 'Przygotowywanie silnika', 'Rysowanie pierwszych budynków: {n} z {all}'],
  ko: ['건물 엔진 다운로드 중', '엔진 준비 중', '첫 건물 그리는 중: {n} / {all}'],
};
/** Where each step ends on the bar. */
const DOWNLOADED = 0.8,
  PREPARED = 0.88;

export interface GalleryStart {
  /** The engine, compiled: the worker starts with it. */
  engine: Promise<WebAssembly.Module>;
  /** Buildings of the first row drawn so far. */
  drawn(count: number, all: number): void;
  /** The first row is on the screen, or the page says what went wrong. */
  done(): void;
}
declare global {
  interface Window {
    /** Address of the engine and its size once unpacked: the server announces the packed one. */
    galleryEngine: { url: string; bytes: number };
    galleryStart: GalleryStart;
  }
}

const card = document.querySelector<HTMLElement>('#start')!,
  phrase = card.querySelector('p')!,
  bar = card.querySelector<HTMLElement>('[role=progressbar]')!,
  language = preferredLanguage(location.search),
  words = WORDS[language];
document.documentElement.lang = language;
document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
bar.setAttribute('aria-label', words[0]);
let reached = 0;
function show(text: string, part: number): void {
  reached = Math.max(reached, Math.min(1, part));
  if (phrase.textContent !== text) phrase.textContent = text;
  bar.setAttribute('aria-valuenow', String(Math.round(100 * reached)));
  (bar.firstElementChild as HTMLElement).style.transform = `scaleX(${reached})`;
}

async function engine(): Promise<WebAssembly.Module> {
  const { url, bytes } = window.galleryEngine,
    answer = await fetch(url, { cache: 'force-cache' });
  if (!answer.ok || !answer.body) throw new Error(`HTTP ${answer.status}`);
  let got = 0;
  // Counted as they go to the compiler, which works while they come.
  const counted = answer.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, next) {
        got += chunk.byteLength;
        show(got < bytes ? words[0] : words[1], (DOWNLOADED * got) / bytes);
        next.enqueue(chunk);
      },
    }),
  );
  const module = await WebAssembly.compileStreaming(new Response(counted, { headers: { 'Content-Type': 'application/wasm' } }));
  if (!reached || reached < PREPARED) show(words[1], PREPARED);
  return module;
}
show(words[0], 0);
window.galleryStart = { engine: engine(), drawn: (count, all) => show(words[2].replace('{n}', String(count)).replace('{all}', String(all)), PREPARED + ((1 - PREPARED) * count) / all), done: () => card.remove() };
// Said by the page (client.ts), which waits for it too.
window.galleryStart.engine.catch(() => {});
