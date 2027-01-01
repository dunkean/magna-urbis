// FMG and other hosts receive only a textured map. The standalone page retains its demo shell.
import { engine } from '../v2/cityEmbedEngine';
import { isolateFrame } from '../v2/embedIsolation';
if (window.parent === window) import('../v2/startLanguage').then(({ startInLanguage }) => startInLanguage(() => import('../v2/cityEmbed')));
else if (!(await isolateFrame())) {
  // The engine loads while the page does.
  engine();
  await import('../v2/cityEmbedPreview');
}
