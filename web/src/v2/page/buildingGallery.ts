/**
 * The building gallery (buildings.html) in the desktop app. Its window opens no other one and has no tab to keep the map in: the
 * page, which the app carries, shows over the map and leaves it as it was.
 */
import { translate } from '../i18n';

export function openGalleryInside(link: HTMLAnchorElement): void {
  link.onclick = event => {
    event.preventDefault();
    const dialog = document.createElement('dialog'),
      head = document.createElement('div'),
      title = document.createElement('h2'),
      close = document.createElement('button'),
      page = document.createElement('iframe');
    dialog.id = 'building-gallery-dialog';
    head.className = 'dialog-head';
    title.textContent = page.title = translate('Building gallery');
    close.textContent = '×';
    close.setAttribute('aria-label', translate('Close'));
    close.onclick = () => dialog.close();
    page.src = link.href;
    head.append(title, close);
    dialog.append(head, page);
    // A key pressed in the page stays there: it says when Escape finds nothing of its own to close (gallery/page.ts).
    const asked = (event: MessageEvent): void => void (event.source === page.contentWindow && event.data === 'mu-gallery-close' && dialog.close());
    window.addEventListener('message', asked);
    // Nothing of it stays: its pictures and its engine go with it.
    dialog.onclose = () => {
      window.removeEventListener('message', asked);
      dialog.remove();
    };
    document.body.append(dialog);
    dialog.showModal();
  };
}
