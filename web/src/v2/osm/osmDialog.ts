import { cleanSettlementName, CULTURE_LABELS, SETTLEMENT_NAME_MAX } from '../../gen/options';
import { getLanguage, numberLocale, registerMessages, setHTML, setText, setUserText, translate } from '../i18n';
import { $, options } from '../page/dom';
import type { PageActions, PageState } from '../page/contract';
import { runtimeWorkerOptions } from '../platform';
import { browserOsmFetchers, findOsmPlaces, OverpassUnavailable } from './browserSources';
import { fetchOsmDem, fetchOsmImportFeatures, osmImportFeatures, osmProjection, terrariumTiles, type OsmSquare } from './osmSources';
import { MAX_OSM_FILE_BYTES, OSM_FILE_ACCEPT, osmFileQuery, parseOsmFile, type OsmFile } from './osmFile';
import { fitOsmFile, intersectsOsmBounds, osmFilePreview } from './osmFilePreview';
import type { OsmImport, OsmImportInput, OsmImportOptions } from './osmImport';
import { AS_TODAY } from './osmLook';
import OsmWorker from './osm.worker?worker';
import './osmDialog.css';

const osmFileInstructions = 'Copy the query, replace the editor contents in Overpass Turbo, and click Run. When results appear, go to Export → Data and click Download next to “raw OSM data”. Choose the saved export.json file here.';

const messages = {
  Import: 'Importer',
  'Import a real place': 'Importer un lieu réel',
  'City or region': 'Ville ou région',
  'Place results': 'Résultats de recherche',
  'Map name': 'Nom de la carte',
  'Centre latitude': 'Latitude du centre',
  'Centre longitude': 'Longitude du centre',
  'Square side (0.5–20 km)': 'Côté du carré (0,5 à 20 km)',
  'Building style': 'Style des bâtiments',
  'As today, from sizes and tags': 'Comme aujourd’hui, selon la taille et les étiquettes',
  'Houses, blocks and towers of a modern town; churches, castles and old walled places keep their style. Choose a culture to dress the houses in its own.':
    'Maisons, immeubles et tours d’une ville moderne ; églises, châteaux et vieilles places fortes gardent leur style. Choisissez une culture pour habiller les maisons dans le sien.',
  Buildings: 'Bâtiments',
  'Import OpenStreetMap buildings': 'Reprendre les bâtiments OpenStreetMap',
  'Generate buildings along OpenStreetMap streets': 'Générer les bâtiments le long des rues OpenStreetMap',
  'The generated option downloads the streets and generates buildings locally; the buildings of an imported file are kept and the generated ones fill the gaps.':
    'Le mode généré télécharge les rues et construit les bâtiments localement ; les bâtiments d’un fichier importé sont conservés et les bâtiments générés comblent les vides.',
  'Limit urban features to a commune (optional)': 'Limiter les éléments urbains à une commune (facultatif)',
  'Enter the exact OSM name of an admin level 8 boundary. Relief, regional roads and water cover the full square.': 'Saisissez le nom OSM exact d’une limite administrative de niveau 8. Le relief, les routes régionales et l’eau couvrent tout le carré.',
  'Relief preview': 'Aperçu du relief',
  'Preview relief': 'Aperçu du relief',
  'Import & generate': 'Importer et générer',
  'Import file & generate': 'Importer le fichier et générer',
  'The imported map replaces the current project. Save your map first if you want to keep it.': 'La carte importée remplace le projet actuel. Enregistrez votre carte si vous voulez la conserver.',
  'Searching for places…': 'Recherche de lieux…',
  'Choose a place from the results.': 'Choisissez un lieu parmi les résultats.',
  'No place found. Try a more specific name or enter the coordinates.': 'Aucun lieu trouvé. Précisez le nom ou saisissez les coordonnées.',
  'The search service is unavailable. You can enter the coordinates directly.': 'La recherche est indisponible. Vous pouvez saisir directement les coordonnées.',
  'Choose a square within the supported bounds (85° S to 85° N, without crossing 180° longitude).': 'Choisissez un carré entre 85° S et 85° N, sans franchir le méridien de 180°.',
  'Downloading AWS elevation…': 'Téléchargement du relief AWS…',
  'Downloading elevation and OpenStreetMap data…': 'Téléchargement du relief et des données OpenStreetMap…',
  'Use an OpenStreetMap file': 'Utiliser un fichier OpenStreetMap',
  'OpenStreetMap file': 'Fichier OpenStreetMap',
  'Accepted files are Overpass JSON (.json) and OpenStreetMap XML (.osm or .xml), up to 64 MB. Elevation downloads automatically.': 'Formats acceptés jusqu’à 64 Mo : JSON Overpass (.json) et XML OpenStreetMap (.osm ou .xml). Le relief est téléchargé automatiquement.',
  'Copy query': 'Copier la requête',
  'Open Overpass Turbo': 'Ouvrir Overpass Turbo',
  'About the Overpass query': 'À propos de la requête Overpass',
  'Overpass query': 'Requête Overpass',
  'Download query': 'Télécharger la requête',
  'Query copied. Paste it into the Overpass Turbo editor.': 'Requête copiée. Collez-la dans l’éditeur Overpass Turbo.',
  'Select and copy the query text, then open Overpass Turbo.': 'Sélectionnez et copiez le texte de la requête, puis ouvrez Overpass Turbo.',
  'The query uses the current square, building option and optional commune name. Copy it again after changing any of these settings.':
    'La requête utilise le carré actuel, le mode de bâtiments et le nom de commune facultatif. Copiez-la de nouveau après toute modification de ces réglages.',
  [osmFileInstructions]:
    'Copiez la requête, remplacez le contenu de l’éditeur dans Overpass Turbo et cliquez sur Exécuter. Quand les résultats s’affichent, ouvrez Exporter → Données et cliquez sur « télécharger » à côté de « données brutes de OSM ». Choisissez ici le fichier export.json enregistré.',
  'Remove file': 'Retirer le fichier',
  'Crop to file area': 'Recadrer sur la zone du fichier',
  'OpenStreetMap file and selected square': 'Fichier OpenStreetMap et carré sélectionné',
  'Click the file preview to move the square. Set its size above.': 'Cliquez sur l’aperçu du fichier pour déplacer le carré. Réglez sa taille ci-dessus.',
  'Choose a square that overlaps the OpenStreetMap file.': 'Choisissez un carré qui recouvre la zone du fichier OpenStreetMap.',
  'Reading the OpenStreetMap file…': 'Lecture du fichier OpenStreetMap…',
  'The OpenStreetMap file could not be read.': 'Impossible de lire le fichier OpenStreetMap.',
  'The OpenStreetMap file is larger than 64 MB.': 'Le fichier OpenStreetMap dépasse 64 Mo.',
  'Downloading elevation for the selected square…': 'Téléchargement du relief pour le carré sélectionné…',
  'Waiting for OpenStreetMap…': 'En attente du serveur OpenStreetMap…',
  'Receiving OpenStreetMap data…': 'Réception des données OpenStreetMap…',
  'Trying another OpenStreetMap server…': 'Nouvelle tentative sur un autre serveur OpenStreetMap…',
  'A 6 km square is suggested for this place. Increase the side length to cover more of the area.': 'Un carré de 6 km est proposé pour ce lieu. Augmentez le côté pour couvrir une plus grande zone.',
  'Map import progress': 'Progression de l’import',
  'Building the imported map…': 'Construction de la carte importée…',
  'Generating buildings along the imported streets…': 'Génération des bâtiments le long des rues importées…',
  'Drawing the imported map…': 'Affichage de la carte importée…',
  'The relief preview could not be loaded.': 'Impossible de charger l’aperçu du relief.',
  'The map could not be imported.': 'Impossible d’importer la carte.',
  'OpenStreetMap data unavailable': 'Données OpenStreetMap indisponibles',
  'The OpenStreetMap servers could not provide data for this area. Retry or follow the Overpass Turbo instructions under “Use an OpenStreetMap file”.':
    'Les serveurs OpenStreetMap n’ont pas pu fournir les données de cette zone. Réessayez ou suivez les étapes Overpass Turbo dans « Utiliser un fichier OpenStreetMap ».',
  'AWS elevation unavailable': 'Relief AWS indisponible',
  'The elevation download failed. Retry to fetch the relief for this area again.': 'Le téléchargement du relief a échoué. Tu peux réessayer pour la même zone.',
  Retry: 'Réessayer',
  'Technical details': 'Détails techniques',
  'Real place imported.': 'Lieu réel importé.',
  'The map was imported. No buildable frontage was found along the imported streets.': 'La carte a été importée. Aucun terrain constructible n’a été trouvé le long des rues importées.',
};
registerMessages(Object.fromEntries(Object.entries(messages).map(([en, fr]) => [en, { en, fr }])));

const MIN_KM = 0.5;
const MAX_KM = 20;
const MAX_SUGGESTED_KM = 6;
const GRID = 512;

class ReliefUnavailable extends Error {}

function reliefZoom(square: OsmSquare): number {
  const { bounds } = osmProjection(square);
  let zoom = square.size <= 10000 ? 14 : 13;
  // The same ground area spans many more Mercator tiles near the poles.
  while (terrariumTiles(bounds, zoom).length > 64) zoom--;
  return zoom;
}

export const osmCredits = `<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a> · <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener noreferrer">AWS Terrain Tiles</a>`;

function convert(input: OsmImportInput, signal: AbortSignal, onHousing: (completed: number) => void): Promise<OsmImport> {
  signal.throwIfAborted();
  const worker = new OsmWorker(runtimeWorkerOptions());
  let cancel: () => void;
  return new Promise<OsmImport>((resolve, reject) => {
    cancel = () => reject(signal.reason);
    signal.addEventListener('abort', cancel, { once: true });
    worker.onmessage = ({ data }) => {
      if (typeof data.housing === 'number') onHousing(data.housing);
      else if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = event => reject(new Error(event.message));
    worker.onmessageerror = () => reject(new Error('Could not read the imported map.'));
    worker.postMessage(input);
  }).finally(() => {
    signal.removeEventListener('abort', cancel);
    worker.terminate();
  });
}

function drawRelief(canvas: HTMLCanvasElement, dem: Awaited<ReturnType<typeof fetchOsmDem>>['dem'], square: OsmSquare): boolean {
  const context = canvas.getContext('2d');
  if (!context) return false;
  const pixels = context.createImageData(canvas.width, canvas.height);
  const { elevations, min, max } = dem;
  const n = canvas.width;
  const step = GRID / n;
  const cell = square.size / n;
  const range = Math.max(1, max - min);
  const height = (x: number, y: number) => elevations[Math.floor(y * step + step / 2) * GRID + Math.floor(x * step + step / 2)];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const z = height(x, y);
      const slope = (height(Math.max(0, x - 1), Math.max(0, y - 1)) - height(Math.min(n - 1, x + 1), Math.min(n - 1, y + 1))) / (2 * cell);
      const tone = Math.max(-48, Math.min(48, slope * 95));
      const h = (z - min) / range;
      const offset = (y * n + x) * 4;
      pixels.data.set(z < 0 ? [52, 86, 102, 255] : [120 + 95 * h + tone, 140 + 66 * h + tone, 110 + 72 * h + tone, 255], offset);
    }
  }
  context.putImageData(pixels, 0, 0);
  return true;
}

export function mountOsmImport(state: PageState, actions: PageActions): void {
  setHTML(
    $('#osm-dialog'),
    `
    <div class="dialog-head"><h2 id="osm-title">Import a real place</h2><button id="osm-close" type="button" aria-label="Close">×</button></div>
    <form id="osm-search" class="osm-search"><label class="label" for="osm-query">City or region</label><div class="row"><input id="osm-query" type="search" maxlength="100" minlength="2" required placeholder="Carcassonne"><button type="submit">Search</button></div></form>
    <div id="osm-results-row" hidden><label class="label" for="osm-results">Place results</label><select id="osm-results"></select></div>
    <form id="osm-form">
      <div class="osm-layout">
        <div class="osm-fields">
          <label><span class="label">Map name</span><input name="mapName" maxlength="${SETTLEMENT_NAME_MAX}" value="Carcassonne" required></label>
          <div class="osm-coordinates">
            <label><span class="label">Centre latitude</span><input name="latitude" type="number" min="-85" max="85" step="any" value="43.2085" required></label>
            <label><span class="label">Centre longitude</span><input name="longitude" type="number" min="-180" max="180" step="any" value="2.3575" required></label>
          </div>
          <label><span class="label">Square side (0.5–20 km)</span><input name="side" type="number" min="${MIN_KM}" max="${MAX_KM}" step="any" value="4" required></label>
          <p class="hint" id="osm-size-hint" hidden>A 6 km square is suggested for this place. Increase the side length to cover more of the area.</p>
          <label><span class="label">Buildings</span><select name="buildings" aria-describedby="osm-buildings-hint"><option value="osm">Import OpenStreetMap buildings</option><option value="generate">Generate buildings along OpenStreetMap streets</option></select></label>
          <p class="hint" id="osm-buildings-hint">The generated option downloads the streets and generates buildings locally; the buildings of an imported file are kept and the generated ones fill the gaps.</p>
          <label><span class="label">Building style</span><select name="culture" aria-describedby="osm-style-hint"><option value="${AS_TODAY}">As today, from sizes and tags</option>${options(CULTURE_LABELS)}</select></label>
          <p class="hint" id="osm-style-hint">Houses, blocks and towers of a modern town; churches, castles and old walled places keep their style. Choose a culture to dress the houses in its own.</p>
          <label><span class="label">Limit urban features to a commune (optional)</span><input name="commune" maxlength="100" aria-describedby="osm-commune-hint"></label>
          <p class="hint" id="osm-commune-hint">Enter the exact OSM name of an admin level 8 boundary. Relief, regional roads and water cover the full square.</p>
        </div>
        <figure class="osm-relief"><div class="osm-preview-frame"><canvas id="osm-preview" width="256" height="256" aria-label="Relief preview" hidden></canvas><span aria-hidden="true">N ↑</span></div><figcaption><button id="osm-preview-go" type="button">Preview relief</button><output id="osm-elevation" class="hint" hidden></output></figcaption></figure>
      </div>
      <details id="osm-file-options" class="osm-file-options">
        <summary>Use an OpenStreetMap file</summary>
        <p class="hint">${osmFileInstructions}</p>
        <div class="osm-file-actions">
          <button id="osm-query-copy" type="button">Copy query</button>
          <button id="osm-query-open" type="button">Open Overpass Turbo</button>
          <button id="osm-query-help" type="button" aria-label="About the Overpass query" aria-expanded="false" aria-controls="osm-query-help-panel">?</button>
        </div>
        <div id="osm-query-help-panel" hidden>
          <p class="hint">The query uses the current square, building option and optional commune name. Copy it again after changing any of these settings.</p>
          <label for="osm-query-code" class="label">Overpass query</label>
          <textarea id="osm-query-code" rows="4" style="width: 100%" readonly></textarea>
          <button id="osm-query-text" type="button">Download query</button>
        </div>
        <label><span class="label">OpenStreetMap file</span><input id="osm-file" type="file" accept="${OSM_FILE_ACCEPT}" aria-describedby="osm-file-hint"></label>
        <p id="osm-file-hint" class="hint">Accepted files are Overpass JSON (.json) and OpenStreetMap XML (.osm or .xml), up to 64 MB. Elevation downloads automatically.</p>
        <div id="osm-file-crop" hidden>
          <div class="osm-preview-frame osm-file-preview"><canvas id="osm-file-preview" width="320" height="320" role="img" aria-label="OpenStreetMap file and selected square"></canvas><span aria-hidden="true">N ↑</span></div>
          <p class="hint">Click the file preview to move the square. Set its size above.</p>
          <button id="osm-file-fit" type="button">Crop to file area</button>
        </div>
      </details>
      <p class="hint">The imported map replaces the current project. Save your map first if you want to keep it.</p>
      <p class="hint osm-credits">${osmCredits} · <a href="https://github.com/komoot/photon#demo-server" target="_blank" rel="noopener noreferrer">Photon</a></p>
      <div class="osm-feedback">
        <div class="osm-progress-heading"><p id="osm-status" role="status" hidden></p><span id="osm-elapsed" class="hint" aria-hidden="true" hidden></span></div>
        <progress id="osm-progress" max="4" aria-label="Map import progress" aria-describedby="osm-status" hidden></progress>
        <p id="osm-bytes" class="hint" hidden></p>
        <section id="osm-warning" class="osm-warning" hidden>
          <div role="alert"><p class="osm-warning-heading"><span aria-hidden="true">⚠</span> <strong id="osm-warning-title"></strong></p><p id="osm-warning-message" hidden></p></div>
          <div class="osm-warning-actions"><button id="osm-retry" type="button" aria-describedby="osm-warning-title">Retry</button><details id="osm-warning-details"><summary>Technical details</summary><p id="osm-error" class="hint" hidden></p></details></div>
        </section>
      </div>
      <div class="dialog-actions"><button id="osm-file-remove" type="button" hidden>Remove file</button><button id="osm-cancel" type="button">Cancel</button><button id="osm-generate" type="submit" class="primary">Import &amp; generate</button></div>
    </form>
  `,
  );

  const dialog = $<HTMLDialogElement>('#osm-dialog');
  const form = $<HTMLFormElement>('#osm-form');
  const search = $<HTMLFormElement>('#osm-search');
  const query = $<HTMLInputElement>('#osm-query');
  const resultField = $<HTMLSelectElement>('#osm-results');
  const resultRow = $('#osm-results-row');
  const status = $('#osm-status');
  const detail = $('#osm-error');
  const warning = $('#osm-warning');
  const warningTitle = $('#osm-warning-title');
  const warningMessage = $('#osm-warning-message');
  const warningDetails = $<HTMLDetailsElement>('#osm-warning-details');
  const retryButton = $<HTMLButtonElement>('#osm-retry');
  const transferred = $('#osm-bytes');
  const sizeHint = $('#osm-size-hint');
  const progress = $<HTMLProgressElement>('#osm-progress');
  const elapsed = $('#osm-elapsed');
  const canvas = $<HTMLCanvasElement>('#osm-preview');
  const fileOptions = $<HTMLDetailsElement>('#osm-file-options');
  const queryHelp = $<HTMLButtonElement>('#osm-query-help');
  const queryHelpPanel = $('#osm-query-help-panel');
  const queryCode = $<HTMLTextAreaElement>('#osm-query-code');
  const fileInput = $<HTMLInputElement>('#osm-file');
  const cropControls = $('#osm-file-crop');
  const cropCanvas = $<HTMLCanvasElement>('#osm-file-preview');
  const removeFile = $<HTMLButtonElement>('#osm-file-remove');
  const elevation = $('#osm-elevation');
  const closeButton = $<HTMLButtonElement>('#osm-close');
  const cancelButton = $<HTMLButtonElement>('#osm-cancel');
  const generateButton = $<HTMLButtonElement>('#osm-generate');
  const inputs = form.elements.namedItem.bind(form.elements);
  const mapName = inputs('mapName') as HTMLInputElement;
  const latitude = inputs('latitude') as HTMLInputElement;
  const longitude = inputs('longitude') as HTMLInputElement;
  const side = inputs('side') as HTMLInputElement;
  const buildings = inputs('buildings') as HTMLSelectElement;
  const culture = inputs('culture') as HTMLSelectElement;
  const commune = inputs('commune') as HTMLInputElement;
  culture.value = AS_TODAY;
  const cache = new Map<string, Awaited<ReturnType<typeof findOsmPlaces>>>();
  let places: Awaited<ReturnType<typeof findOsmPlaces>> = [];
  let active: AbortController | undefined;
  let applying = false;
  let progressTimer: ReturnType<typeof setInterval> | undefined;
  let retry: (() => void) | undefined;
  let preview: { key: string; data: Awaited<ReturnType<typeof fetchOsmDem>>['dem'] } | undefined;
  let localFile: OsmFile | undefined;
  let cropPreview: ReturnType<typeof osmFilePreview> | undefined;
  let squareConfigured = false;

  function hideWarning(): void {
    warning.hidden = detail.hidden = true;
    retry = undefined;
  }

  function feedback(message = ''): void {
    hideWarning();
    if (status.dataset.i18n !== message) setText(status, message);
    status.hidden = !message;
  }

  function showFailure(fallbackTitle: string, error: unknown, retryTask: () => void): void {
    feedback();
    let title = fallbackTitle;
    let message = '';
    if (error instanceof OverpassUnavailable) {
      title = 'OpenStreetMap data unavailable';
      message = 'The OpenStreetMap servers could not provide data for this area. Retry or follow the Overpass Turbo instructions under “Use an OpenStreetMap file”.';
      fileOptions.open = true;
    } else if (error instanceof ReliefUnavailable) {
      title = 'AWS elevation unavailable';
      message = 'The elevation download failed. Retry to fetch the relief for this area again.';
    }
    setText(warningTitle, title);
    setText(warningMessage, message);
    setUserText(detail, error instanceof Error ? error.message : String(error), '');
    warningMessage.hidden = !message;
    warningDetails.open = false;
    retry = retryTask;
    warning.hidden = detail.hidden = false;
  }

  retryButton.onclick = () => retry?.();
  for (const fields of [form, search]) fields.addEventListener('input', hideWarning);

  function showProgress(message: string, completed: number): void {
    if (!progressTimer) {
      const start = performance.now();
      const tick = () => {
        elapsed.textContent = `${Math.floor((performance.now() - start) / 1000)} s`;
        if (applying) $('#progress-time').textContent = elapsed.textContent;
      };
      tick();
      progressTimer = setInterval(tick, 1000);
    }
    feedback(message);
    progress.value = completed;
    progress.hidden = elapsed.hidden = false;
  }

  function syncBusy(next: boolean): void {
    dialog.querySelectorAll<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input, button, select').forEach(field => (field.disabled = next));
    closeButton.disabled = cancelButton.disabled = applying;
  }

  async function run(failure: string, task: (signal: AbortSignal) => Promise<void>): Promise<void> {
    if (active || state.busy) return;
    const controller = new AbortController();
    active = controller;
    syncBusy(true);
    try {
      await task(controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) showFailure(failure, error, () => void run(failure, task));
    } finally {
      controller.abort();
      if (progressTimer) clearInterval(progressTimer);
      progressTimer = undefined;
      progress.hidden = elapsed.hidden = transferred.hidden = true;
      active = undefined;
      syncBusy(false);
      if (!warning.hidden) {
        warning.scrollIntoView({ block: 'nearest' });
        retryButton.focus({ preventScroll: true });
      }
    }
  }

  function clearPreview(): void {
    preview = undefined;
    elevation.hidden = canvas.hidden = true;
    cropPreview?.draw(currentSquare());
    showQuery();
    feedback();
  }

  function currentSquare(): OsmSquare | undefined {
    if (![latitude, longitude, side].every(field => field.validity.valid)) return;
    return { lat: latitude.valueAsNumber, lon: longitude.valueAsNumber, size: side.valueAsNumber * 1000 };
  }

  function area(): OsmSquare | undefined {
    if (![latitude, longitude, side].every(field => field.reportValidity())) return;
    const square = currentSquare()!;
    const { bounds } = osmProjection(square);
    if (bounds.south < -85 || bounds.north > 85 || bounds.west <= -180 || bounds.east >= 180) {
      feedback('Choose a square within the supported bounds (85° S to 85° N, without crossing 180° longitude).');
      return;
    }
    return square;
  }

  function setCentre(lat: number, lon: number): void {
    latitude.value = lat.toFixed(7);
    longitude.value = lon.toFixed(7);
    sizeHint.hidden = true;
    clearPreview();
  }

  function fitFile(): void {
    if (!localFile) return;
    const { lat, lon, size } = fitOsmFile(localFile.bounds, MIN_KM * 1000, MAX_KM * 1000);
    side.value = String(size / 1000);
    setCentre(lat, lon);
  }

  fileInput.onchange = () => {
    localFile = undefined;
    cropPreview = undefined;
    cropControls.hidden = true;
    const selected = fileInput.files?.[0];
    removeFile.hidden = !selected;
    setText(generateButton, selected ? 'Import file & generate' : 'Import & generate');
    if (!selected) return;
    void run('The OpenStreetMap file could not be read.', async signal => {
      feedback('Reading the OpenStreetMap file…');
      if (selected.size > MAX_OSM_FILE_BYTES) throw new Error(translate('The OpenStreetMap file is larger than 64 MB.'));
      const text = await selected.text();
      signal.throwIfAborted();
      const parsed = parseOsmFile(text);
      const preview = osmFilePreview(cropCanvas, parsed);
      localFile = parsed;
      cropPreview = preview;
      cropControls.hidden = false;
      const square = currentSquare();
      const overlaps = square && intersectsOsmBounds(parsed.bounds, osmProjection(square).bounds);
      if (!overlaps || !squareConfigured) {
        if (!overlaps && mapName.value === 'Carcassonne') mapName.value = cleanSettlementName(selected.name.replace(/\.[^.]+$/, '')) ?? '';
        fitFile();
      } else {
        preview.draw(square);
        feedback();
      }
    });
  };
  removeFile.onclick = () => {
    fileInput.value = '';
    localFile = undefined;
    cropPreview = undefined;
    cropControls.hidden = removeFile.hidden = true;
    setText(generateButton, 'Import & generate');
    feedback();
    fileInput.focus();
  };
  $('#osm-file-fit').onclick = fitFile;
  cropCanvas.onclick = event => {
    if (!cropPreview || active || state.busy) return;
    const rect = cropCanvas.getBoundingClientRect();
    const { lat, lon } = cropPreview.position((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
    squareConfigured = true;
    setCentre(lat, lon);
  };

  function manualQuery(): string | undefined {
    const square = area();
    if (!square) return;
    squareConfigured = true;
    return osmFileQuery(square, commune.value.trim() || undefined, buildings.value === 'osm');
  }

  function showQuery(text?: string): void {
    queryCode.value = text ?? '';
    queryHelpPanel.hidden = !text;
    queryHelp.setAttribute('aria-expanded', String(!!text));
  }

  for (const field of [buildings, commune]) field.addEventListener('input', () => showQuery());
  queryHelp.onclick = () => showQuery(queryHelpPanel.hidden ? manualQuery() : undefined);
  $('#osm-query-copy').onclick = async () => {
    const query = manualQuery();
    if (!query) return;
    try {
      await navigator.clipboard.writeText(query);
      feedback('Query copied. Paste it into the Overpass Turbo editor.');
    } catch {
      showQuery(query);
      queryCode.focus();
      queryCode.select();
      feedback('Select and copy the query text, then open Overpass Turbo.');
    }
  };
  $('#osm-query-open').onclick = () => window.open('https://overpass-turbo.eu/', '_blank', 'noopener,noreferrer');
  $('#osm-query-text').onclick = () => {
    const query = manualQuery();
    if (!query) return;
    const url = URL.createObjectURL(new Blob([query], { type: 'text/plain' }));
    const download = document.createElement('a');
    download.href = url;
    download.download = 'openstreetmap.overpass';
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  async function getRelief(square: OsmSquare, zoom: number, signal: AbortSignal, onTiles?: (done: number, total: number) => void) {
    const key = JSON.stringify(square);
    if (preview?.key === key) return preview.data;
    const { dem } = await fetchOsmDem(square, { grid: GRID, zoom }, browserOsmFetchers(signal), onTiles).catch(error => {
      signal.throwIfAborted();
      throw new ReliefUnavailable(error instanceof Error ? error.message : String(error));
    });
    signal.throwIfAborted();
    preview = { key, data: dem };
    return dem;
  }

  function showRelief(dem: Awaited<ReturnType<typeof getRelief>>, square: OsmSquare): boolean {
    if (!drawRelief(canvas, dem, square)) return false;
    const number = new Intl.NumberFormat(numberLocale(), { maximumFractionDigits: 0 });
    elevation.textContent = `${number.format(dem.min)} – ${number.format(dem.max)} m`;
    elevation.hidden = canvas.hidden = false;
    return true;
  }

  function close(): void {
    if (applying) return;
    active?.abort();
    dialog.close();
  }

  closeButton.onclick = cancelButton.onclick = close;
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    close();
  });
  $('#osm-open').onclick = () => {
    if (state.busy) return;
    feedback();
    actions.dialog('#osm-dialog');
  };

  search.onsubmit = event => {
    event.preventDefault();
    const text = query.value.trim();
    if (text.length < 2) return;
    void run('The search service is unavailable. You can enter the coordinates directly.', async signal => {
      feedback('Searching for places…');
      resultRow.hidden = true;
      const key = `${getLanguage()}:${text.toLowerCase()}`;
      places = cache.get(key) ?? (await findOsmPlaces(text, getLanguage(), signal));
      signal.throwIfAborted();
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(key, places);
      if (!places.length) return feedback('No place found. Try a more specific name or enter the coordinates.');
      // The first place found is taken at once: an import right after a search is the place that was typed.
      resultField.replaceChildren(new Option(translate('Choose a place from the results.'), ''), ...places.map(({ properties: p }, i) => new Option([...new Set([p.name, p.city, p.county, p.state, p.country].filter(Boolean))].join(', '), String(i))));
      resultRow.hidden = false;
      feedback();
      resultField.disabled = false;
      resultField.value = '0';
      resultField.dispatchEvent(new Event('change'));
      resultField.focus();
    });
  };

  resultField.onchange = () => {
    if (resultField.value === '') return;
    squareConfigured = true;
    const {
      geometry: {
        coordinates: [lon, lat],
      },
      properties,
    } = places[Number(resultField.value)];
    mapName.value = cleanSettlementName(properties.name) ?? '';
    latitude.value = lat.toFixed(6);
    longitude.value = lon.toFixed(6);
    const extent = properties.extent;
    sizeHint.hidden = true;
    if (extent?.length === 4 && extent.every(Number.isFinite)) {
      const [west, north, east, south] = extent;
      const size = 222.4 * Math.max(Math.abs(north - lat), Math.abs(south - lat), Math.max(Math.abs(east - lon), Math.abs(west - lon)) * Math.cos((lat * Math.PI) / 180));
      side.value = String(Math.min(MAX_SUGGESTED_KM, Math.max(MIN_KM, Math.ceil(size * 10) / 10)));
      sizeHint.hidden = size <= MAX_SUGGESTED_KM;
    } else side.value = '4';
    clearPreview();
  };
  for (const field of [latitude, longitude, side])
    field.oninput = () => {
      squareConfigured = true;
      sizeHint.hidden = true;
      clearPreview();
    };

  $('#osm-preview-go').onclick = () => {
    const square = area();
    if (!square) return;
    void run('The relief preview could not be loaded.', async signal => {
      feedback('Downloading AWS elevation…');
      const dem = await getRelief(square, reliefZoom(square), signal);
      if (!showRelief(dem, square)) throw new Error('Canvas 2D unavailable');
      feedback();
    });
  };

  form.onsubmit = event => {
    event.preventDefault();
    const square = area();
    const name = cleanSettlementName(mapName.value);
    if (!square) return;
    const source = localFile;
    if (fileInput.files?.length && !source) {
      feedback('The OpenStreetMap file could not be read.');
      return;
    }
    if (source && !intersectsOsmBounds(source.bounds, osmProjection(square).bounds)) {
      feedback('Choose a square that overlaps the OpenStreetMap file.');
      return;
    }
    if (!name) {
      mapName.value = '';
      mapName.reportValidity();
      return;
    }
    const options: OsmImportOptions = { ...square, name, culture: culture.value, grid: GRID, zoom: reliefZoom(square), communeName: commune.value.trim() || undefined, importBuildings: buildings.value === 'osm' };
    void run('The map could not be imported.', async signal => {
      let relief = 0;
      let osm = source ? 1 : 0;
      let fallback = false;
      let received = false;
      let displayedBytes = '';
      const megabytes = new Intl.NumberFormat(numberLocale(), { style: 'unit', unit: 'megabyte', maximumFractionDigits: 1 });
      const updateNetworkProgress = () => {
        if (signal.aborted) return;
        let message = 'Downloading elevation and OpenStreetMap data…';
        if (source) message = 'Downloading elevation for the selected square…';
        else if (osm) message = 'Downloading AWS elevation…';
        else if (received) message = 'Receiving OpenStreetMap data…';
        else if (fallback) message = 'Trying another OpenStreetMap server…';
        else if (relief === 1) message = 'Waiting for OpenStreetMap…';
        showProgress(message, relief + osm);
      };
      updateNetworkProgress();
      const [dem, features] = await Promise.all([
        getRelief(square, options.zoom, signal, (done, total) => {
          relief = done / total;
          updateNetworkProgress();
        }).then(dem => {
          signal.throwIfAborted();
          if (canvas.hidden) showRelief(dem, square);
          relief = 1;
          updateNetworkProgress();
          return dem;
        }),
        source
          ? Promise.resolve().then(() => osmImportFeatures(source.osm, options.communeName))
          : fetchOsmImportFeatures(
              square,
              { commune: options.communeName, importBuildings: options.importBuildings },
              browserOsmFetchers(signal, {
                onFallback() {
                  fallback = true;
                  received = false;
                  transferred.hidden = true;
                  updateNetworkProgress();
                },
                onBytes(bytes) {
                  if (signal.aborted) return;
                  if (!received) {
                    received = true;
                    updateNetworkProgress();
                  }
                  const amount = megabytes.format(bytes / 1_000_000);
                  if (amount !== displayedBytes || transferred.hidden) {
                    displayedBytes = amount;
                    transferred.textContent = `OpenStreetMap · ${amount}`;
                    transferred.hidden = false;
                  }
                },
              }),
            ).then(features => {
              osm = 1;
              updateNetworkProgress();
              return features;
            }),
      ]);
      transferred.hidden = true;
      showProgress('Building the imported map…', 2);
      const result = await convert({ ...features, options, elevations: dem.elevations }, signal, completed => {
        showProgress('Generating buildings along the imported streets…', Math.max(progress.value, 2 + completed));
      });
      signal.throwIfAborted();
      if (state.busy) throw new Error(translate('A computation is already running.'));
      applying = true;
      syncBusy(true);
      actions.setBusy(true);
      $<HTMLButtonElement>('#cancel-job').disabled = true;
      try {
        setText($('#progress-label'), 'Drawing the imported map…');
        setText($('#progress-detail'), '');
        $('#progress-time').textContent = elapsed.textContent;
        const mapProgress = $<HTMLProgressElement>('#progress');
        mapProgress.value = 75;
        dialog.close();
        // A new map uses the current display settings, including the app's lightweight preset on slow hardware.
        if (state.settings.appearance) result.settings.appearance = structuredClone(state.settings.appearance);
        await actions.loadProject({ settings: result.settings, world: result.world, mods: [] });
        state.client.viewer.fit();
        actions.selectTab(result.summary.buildings ? 'cities' : 'map');
        actions.log(`OpenStreetMap import: ${options.name} · ${result.summary.buildings} buildings · ${result.summary.roads + result.summary.streets} roads and streets`);
        mapProgress.value = 100;
        actions.toast(options.importBuildings === false && !result.summary.buildings ? 'The map was imported. No buildable frontage was found along the imported streets.' : 'Real place imported.');
      } catch (error) {
        actions.reportAppearanceError(error);
      } finally {
        applying = false;
        actions.setBusy(false);
      }
    });
  };
}
