/** Building workshop, opened by `?atelier=1`. Assembles the page, then opens the building. */
import './atelier.css';
import './workshop.css';
import './drawPanel.css';
// The page is laid out in this order.
import './editor/page';
import './editor/session';
import './editor/modelView';
import './editor/boardView';
import './editor/header';
import './editor/library';
import './editor/toolbar';
import './editor/drawBar';
import './editor/refresh';
import { board } from './editor/boardView';
import { remove, setTool } from './editor/edits';
import { mapLink, showView } from './editor/header';
import { download } from './editor/library';
import { root } from './editor/page';
import { cancelPreview, changed, openFirst, travel } from './editor/planning';
import { doc } from './editor/session';
import { state } from './editor/state';
import { focusOf, shortcut } from './shortcuts';
import './editor/testHook';

showView('both');
document.addEventListener('keydown', e => {
  const command = shortcut(e, focusOf(e.target));
  if (!command) return;
  if (command === 'save') e.preventDefault();
  if (root.querySelector('dialog[open]')) return;
  if (command === 'undo' || command === 'redo') e.preventDefault();
  if (command === 'save') {
    // Commit the value being typed before writing the file.
    const typed = focusOf(e.target) === 'text' ? (e.target as HTMLElement) : undefined;
    typed?.blur();
    download();
    if (typed?.isConnected) typed.focus();
  } else if (command === 'undo' || command === 'redo') travel(command === 'undo');
  else if (command === 'cancel') {
    cancelPreview();
    setTool(state.layout ? 'pickRoom' : 'select');
  } else remove();
});
window.addEventListener('pagehide', e => {
  if (!e.persisted) {
    state.planRevision++;
    cancelPreview();
    board.destroy();
    state.scene?.destroy();
  }
});
changed(true);
// A building that failed to open from the map must not be replaced by another one.
if (!doc().levels.some(l => l.parts.length) && doc() === state.savedDesign && !mapLink) void openFirst();
