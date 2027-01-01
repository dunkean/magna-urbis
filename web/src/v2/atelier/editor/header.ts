/** Top bar: undo, save, the view tabs, and the link that applies the building to the map. */
import { t } from '../catalogue';
import { button, icon } from '../controls';
import { trackEditor } from '../editorTab';
import { connectMap } from '../mapLink';
import type { Design } from '../types';
import { board } from './boardView';
import { download } from './library';
import { brand, file, header, library, name, root, tabs, tell } from './page';
import { travel } from './planning';
import { refresh } from './refresh';
import { boundary, channel, current, doc, markSaved, plotOf, requireFit } from './session';
import { state } from './state';

export const undo = icon('undo', t('Annuler', 'Undo') + ' (Ctrl+Z)', () => travel(true)),
  redo = icon('redo', t('Rétablir', 'Redo') + ' (Ctrl+Y)', () => travel(false));
const fileButton = button(t('Importer', 'Import'), () => file.click());
const save = button(t('Enregistrer', 'Save'), () => download());
export const mapLink =
  channel &&
  connectMap<Design>(channel, {
    applied: markSaved,
    settled(result) {
      refresh();
      if (!result) tell(t('Carte sans réponse. Gardez son onglet ouvert.', 'No response. Keep the map tab open.'));
      else if ('ok' in result) tell(t('Bâtiment mis à jour sur la carte.', 'Map building updated.'));
      else if ('busy' in result) tell(t('La carte applique encore la version précédente. Réessayez dans un instant.', 'The map is still applying the previous version. Try again in a moment.'));
      else tell(result.error);
    },
  });
export const transfer = button(mapLink ? t('Appliquer sur la carte', 'Apply to map') : t('Vers la carte', 'Send to map'), async () => {
  const design = doc();
  try {
    if (mapLink) {
      requireFit(design, plotOf(current()));
      // Keep the approved layout, including furniture and manual locks.
      const levels = design.levels.map((l, i) => (l.fixed || !state.plan?.storeys[i] ? l : { ...l, layout: state.plan.storeys[i] }));
      mapLink.send(design, JSON.stringify({ ...design, levels }), boundary && current().shift);
      transfer.disabled = true;
      return;
    }
    const { preparePlacement } = await import('../placement');
    preparePlacement(design);
    tell(
      t(
        'Copie prête. Sur la carte de ce navigateur, ouvrez Bâtiment → Générer → Dernier envoi de l’atelier. Sur un autre serveur, utilisez le fichier .mub.json.',
        'Copy ready. On the map in this browser, choose Building → Generate → Latest workshop transfer. For another server use the .mub.json file.',
      ),
    );
  } catch (e) {
    tell(e);
  }
});
transfer.className = 'to-map';
transfer.setAttribute('aria-label', transfer.textContent!);
export function showView(which: string) {
  root.dataset.view = which;
  for (const b of Array.from(tabs.children)) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.view === which));
  if (which !== 'model') board.fit();
}
for (const [key, label] of [
  ['plan', t('Plan', 'Plan')],
  ['both', t('Double', 'Both')],
  ['model', '3D'],
]) {
  const b = button(label, () => showView(key));
  b.dataset.view = key;
  tabs.append(b);
}
header.append(brand, name, undo, redo, library, fileButton, file, save, transfer);
undo.before(
  button(t('Planches', 'Sheets'), () => {
    const url = new URL(location.href);
    url.searchParams.set('planches', '1');
    url.searchParams.set('culture', doc().culture);
    url.searchParams.set('role', doc().role);
    url.searchParams.set('wealth', String(Math.round((doc().lot?.wealth ?? 0.55) * 100)));
    window.open(url, '_blank', 'noopener');
  }),
);
trackEditor(() => (mapLink?.applying ? 'saving' : doc() === state.savedDesign ? 'clean' : 'edited'));
