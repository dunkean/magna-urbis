/** Files and local copies: import, download, keep, delete, rename. */
import { fileName, saveFile } from '../../battlemap/dom';
import { fr, t } from '../catalogue';
import { button, el, row } from '../controls';
import { example, readDesign } from '../document';
import { copyKey, deleteCopy, saveModel, savedCopies } from '../modelLibrary';
import { generator } from './drawBar';
import { file, heading, library, name, root, safely, tell } from './page';
import { beginReplacement, replace, update } from './planning';
import { doc, journal, markSaved } from './session';
import { state } from './state';

export function libraryList() {
  const copies = savedCopies(localStorage);
  library.replaceChildren(
    new Option(t('Bibliothèque', 'Library'), ''),
    new Option(t('Nouveau · vide', 'New · blank'), 'blank'),
    new Option(t('Garder une copie', 'Keep a copy'), 'keep'),
    new Option(t('Ajouter aux modèles de cette culture', 'Add model for this culture'), 'culture'),
    new Option(t('Ajouter aux modèles de toutes les cultures', 'Add model for all cultures'), 'all'),
    ...(copies.length ? [new Option(t('Supprimer une copie…', 'Delete a copy…'), 'delete')] : []),
    ...copies.map(copy => new Option(copy, copyKey + copy)),
  );
}
library.onchange = () =>
  safely(() => {
    const k = library.value;
    library.value = '';
    if (k === 'blank') replace(example(fr, true));
    else if (k === 'delete') openCopies();
    else if (k === 'keep' || k === 'culture' || k === 'all') {
      if (state.busy || state.proposing || !doc().levels.some(l => l.parts.length)) return tell(t('Attends la fin du calcul ou dessine un volume.', 'Wait for the plan or draw a volume first.'));
      if (localStorage.getItem(copyKey + doc().name) && !confirm(t('Remplacer cette copie ?', 'Replace this copy?'))) return;
      saveModel(localStorage, doc(), k === 'keep' ? undefined : k);
      markSaved(doc());
      generator.relist();
      libraryList();
      tell(k === 'keep' ? t('Copie enregistrée localement.', 'Local copy saved.') : k === 'all' ? t('Modèle disponible pour toutes les cultures.', 'Model available in every culture.') : t('Modèle ajouté à cette culture.', 'Model added to this culture.'));
    } else if (k) replace(readDesign(localStorage.getItem(k)!));
  });
function openCopies() {
  const picker = el('dialog', 'models picker');
  const list = el('div', 'model-list');
  const fill = () =>
    list.replaceChildren(
      ...savedCopies(localStorage).map(copy =>
        button(copy, () => {
          if (!confirm(t(`Supprimer définitivement la copie « ${copy} » ?`, `Delete the copy “${copy}” for good?`))) return;
          deleteCopy(localStorage, copy);
          generator.relist();
          libraryList();
          if (savedCopies(localStorage).length) fill();
          else picker.close();
        }),
      ),
    );
  fill();
  picker.append(
    row(
      heading(t('Supprimer une copie', 'Delete a copy')),
      button(t('Fermer', 'Close'), () => picker.close()),
    ),
    list,
  );
  picker.onclose = () => picker.remove();
  root.append(picker);
  picker.showModal();
}
export function download() {
  saveFile(new Blob([JSON.stringify(doc())], { type: 'application/json' }), fileName(doc().name) + '.mub.json');
  markSaved(doc());
}
file.onchange = async () => {
  const f = file.files?.[0];
  file.value = '';
  if (!f) return;
  const signal = beginReplacement();
  try {
    const { importBuildings } = await import('../importBuilding');
    if (signal.aborted) return;
    const entries = await importBuildings(f);
    if (signal.aborted) return;
    if (!entries.length) throw Error(t('Aucun bâtiment dans ce fichier.', 'No buildings in this file.'));
    if (entries.length === 1) {
      replace(entries[0].load());
      return;
    }
    const picker = el('dialog', 'models picker'),
      search = el('input'),
      list = el('div', 'model-list'),
      error = el('div', 'warning');
    search.type = 'search';
    search.placeholder = t('Rechercher…', 'Search…');
    const fill = () => {
      const matches = entries.filter(item => item.name.toLowerCase().includes(search.value.toLowerCase()));
      list.replaceChildren(
        ...matches.slice(0, 200).map(item =>
          button(item.name, () => {
            if (signal.aborted) return;
            try {
              replace(item.load());
              picker.close();
            } catch (e) {
              error.textContent = String(e);
            }
          }),
        ),
      );
      if (matches.length > 200) list.append(el('small', '', t('Affichage limité aux 200 premiers résultats. Affine ta recherche.', 'Showing the first 200 results. Refine your search.')));
    };
    search.oninput = fill;
    fill();
    picker.append(
      row(
        heading(t('Importer un bâtiment', 'Import a building')),
        button(t('Fermer', 'Close'), () => picker.close()),
      ),
      search,
      error,
      list,
    );
    picker.onclose = () => {
      if (!signal.aborted) journal.cancelReplacement();
      picker.remove();
    };
    signal.addEventListener('abort', () => picker.close(), { once: true });
    root.append(picker);
    picker.showModal();
  } catch (e) {
    if (!signal.aborted) tell(e);
  }
};
name.onchange = () => {
  const next = name.value.trim();
  if (next) update(d => (d.name = next));
  name.value = doc().name;
};
libraryList();
