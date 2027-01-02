import './gallery.css';
import { initializeLanguage } from '../v2/i18n';
import { startInLanguage } from '../v2/startLanguage';
import { GalleryPage } from './page';

/** `early`: what the worker said before the page was there to hear it. */
export function start(worker: Worker, early: readonly MessageEvent[]): void {
  startInLanguage(async () => {
    initializeLanguage();
    (window as unknown as { __gallery?: GalleryPage }).__gallery = new GalleryPage(document.querySelector<HTMLElement>('#gallery')!, worker);
    for (const event of early) worker.onmessage!(event);
  });
}
