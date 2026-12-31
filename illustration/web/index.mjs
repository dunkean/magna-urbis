/** Shared, build-free illustration client used by both applications. GPT Image is called from the page itself (direct.mjs);
 * the local connector serves the local models and Gemini. The OpenAI key is kept only as openai.mjs says. */
import { battlemapAvailability, groundFrame } from './framing.mjs';
import { mountBattlemapAtlas, neighbourView } from './atlas.mjs';
import { BATTLEMAP_STYLES, battlemapChoices, CELLS, keepBattlemapChoices } from './battle.mjs';
import { codexReady } from './codex.mjs';
import { bounds, createPageService, griddedPicture, layGrid, PAGE } from './direct.mjs';
import { DEFAULT_MODEL, IMAGE_MODELS, saveKey, savedKey } from './openai.mjs';
import STYLE_TABLE from './styles.json';
import { bindTexts, dateTime, known, msg, number, speak, t } from './text.mjs';
const terminal = new Set(['succeeded', 'failed', 'cancelled']);
/** The styles by family (styles.json), after the one of the map on screen. */
const styles = [['auto', msg('Style de la couche visible')], ...Object.entries(STYLE_TABLE).map(([id, style]) => [id, style.name, style.group])];
const tuningFields = ['sdxlVariant', 'sdxlInit', 'fluxVariant', 'controlPreset', 'edgeScale', 'edgeStart', 'edgeEnd', 'depthScale', 'depthStart', 'depthEnd', 'guideResolution', 'sdxlGuidance', 'denoiseStrength', 'fluxGuidance', 'referenceMode', 'referenceResolution', 'negativePrompt'];
const controlPresets = {
  balanced: [.3, 0, .45, .6, 0, .7], plan: [.65, 0, .8, .4, 0, .65],
  volume: [.15, 0, .35, .7, 0, .75], free: [.15, 0, .3, .35, 0, .5],
};
/** Field of view (degrees) of a battlemap whose houses stand. */
const LENS = 35;
const defaultNegative = 'untextured blockout, plain cuboids, clay render, low-poly placeholder buildings, blurry architecture, distorted perspective, modern skyscrapers, text, watermark, interface';
const css = `
.illustration-dialog{color:#e9edf0;background:#172126;border:1px solid #657b85;border-radius:14px;width:min(1120px,94vw);max-height:92vh;padding:0;font:14px/1.45 system-ui,sans-serif;box-shadow:0 20px 80px #0008}.illustration-dialog::backdrop{background:#071014bd}.illustration-dialog *{box-sizing:border-box}.illustration-dialog header{display:flex;align-items:center;gap:12px;background:none;padding:18px 22px;border-bottom:1px solid #415158}.illustration-dialog h2{margin:0;font-size:20px}.illustration-dialog header button{margin-inline-start:auto}.illustration-body{padding:18px 22px;display:grid;grid-template-columns:minmax(230px,300px) minmax(0,1fr);gap:22px}.illustration-fields{display:flex;flex-direction:column;gap:12px}.illustration-dialog label{display:flex;flex-direction:column;gap:5px;font-size:13px;color:#c9d7dc}.illustration-dialog input:not([type=range]),.illustration-dialog select,.illustration-dialog textarea{width:100%;padding:8px;color:#edf2f4;background:#243239;border:1px solid #5a707a;border-radius:5px;font:inherit}.illustration-dialog button,.illustration-dialog a.illustration-download{padding:8px 12px;color:#edf2f4;background:#2e444d;border:1px solid #6e8994;border-radius:6px;cursor:pointer;font:inherit;text-decoration:none}.illustration-dialog button:disabled{opacity:.5;cursor:default}.illustration-dialog .illustration-primary{background:#447369;font-weight:600}.illustration-dialog small{color:#aabfc8;font-size:12px}.illustration-dialog details{border-top:1px solid #415158;padding-top:10px}.illustration-dialog summary{cursor:pointer;margin-bottom:8px}.illustration-dialog progress{width:100%;height:9px;accent-color:#8ac2ac}.illustration-preview{position:relative;background:#0c1317;border-radius:7px;overflow:hidden;min-height:190px;display:grid;place-items:center}.illustration-preview img{display:block;width:100%;max-height:62vh;object-fit:contain;grid-area:1/1}.illustration-preview .illustration-result{position:absolute;inset:0;width:100%;height:100%;clip-path:inset(0 0 0 50%)}.illustration-preview .illustration-placeholder{padding:50px 20px;color:#b3c5cd;text-align:center}.illustration-actions{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.illustration-status{white-space:pre-wrap;overflow-wrap:anywhere;min-height:40px}.illustration-status[role=alert]{color:#ffc6a7}.illustration-history{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.illustration-history button{padding:3px;width:76px;height:60px;overflow:hidden}.illustration-history img{width:100%;height:100%;object-fit:cover}.illustration-prompt{white-space:pre-wrap;max-height:180px;overflow:auto;font:12px/1.5 monospace;color:#bbced5}.illustration-dialog [hidden]{display:none!important}.illustration-trigger{cursor:pointer}@media(max-width:720px){.illustration-body{grid-template-columns:1fr;padding:14px}.illustration-preview img{max-height:42vh}.illustration-dialog{max-height:96vh}.illustration-fields{display:grid;grid-template-columns:1fr 1fr}.illustration-fields>details,.illustration-fields>.illustration-full{grid-column:1/-1}}`;

const resetCss = `.illustration-dialog .illustration-styles{display:flex;flex-wrap:wrap;gap:6px}.illustration-dialog .illustration-styles[hidden]{display:none}.illustration-dialog .illustration-styles button{padding:6px 10px;font-size:12px}.illustration-dialog .illustration-styles button[aria-checked=true]{border-color:#e2c27a;color:#f2dca6;box-shadow:inset 0 0 0 1px #e2c27a}.illustration-dialog .illustration-preview [data-grid-overlay]{position:absolute;pointer-events:none;z-index:2}.illustration-dialog .illustration-grid{display:grid;grid-template-columns:1fr 1fr;align-items:end;gap:8px 14px;margin:10px 0}.illustration-dialog .illustration-grid[hidden]{display:none}.illustration-dialog .illustration-grid label{display:grid;gap:4px;margin:0}.illustration-dialog .illustration-grid input[type=color]{width:46px;min-height:34px;padding:3px}.illustration-dialog .illustration-grid input[type=range]{width:100%}.illustration-dialog .illustration-grid small{grid-column:1/-1}.illustration-dialog .illustration-preview{position:relative}.illustration-dialog .illustration-busy{position:absolute;inset:0;display:grid;place-items:center;background:#0b0f0db0;z-index:3}.illustration-dialog .illustration-busy[hidden]{display:none}.illustration-dialog .illustration-busy b{padding:12px 18px;border-radius:10px;background:#1c211dee;color:#f2dca6;font-size:16px;text-align:center}.illustration-trigger[data-state]::after{content:' ' attr(data-state)}.illustration-dialog{max-width:min(1120px,94vw)}.illustration-dialog label{align-items:stretch;justify-content:initial;width:100%;margin:0;text-align:start}.illustration-dialog input:not([type=range]),.illustration-dialog select,.illustration-dialog button,.illustration-dialog textarea{height:auto;min-height:36px;line-height:1.4;max-width:none;white-space:normal;text-indent:0}.illustration-dialog select{width:100%;min-width:0;font-size:14px}.illustration-dialog header{height:auto}.illustration-dialog .illustration-history button{height:60px}.illustration-dialog[open]{display:flex;flex-direction:column;overflow:hidden}.illustration-dialog header{flex:none}.illustration-dialog .illustration-body{flex:1 1 auto;min-height:0;overflow:auto}`;

export function serviceUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) throw Error(t('Utilisez une adresse locale http://127.0.0.1:port.'));
  return url.origin;
}

export function targetSize(width, height, pixels = 786432) {
  const scale = Math.sqrt(pixels / (width * height));
  return { width: Math.max(16, Math.round(width * scale / 16) * 16), height: Math.max(16, Math.round(height * scale / 16) * 16) };
}

export async function dataUrl(blob) {
  return await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(Error(t('Lecture de capture impossible.'))); reader.readAsDataURL(blob); });
}

export async function canvasBlob(canvas) {
  return await new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error(t('Capture indisponible.'))), 'image/png'));
}

/** Freeze all canvas layers before the first await, then resolve SVG images from the frozen clone. */
export async function captureViewport(viewport, { exclude = [], structural = false, width = Infinity, height = Infinity, left = 0, top = 0 } = {}) {
  viewport.querySelectorAll('[data-city-canvas]').forEach(host => host.dispatchEvent(new Event('illustration:capture')));
  // CSS pixels relative to the viewport, before scaling the frozen layers.
  const full = viewport.getBoundingClientRect(), rect = new DOMRect(full.x + left, full.y + top, Math.min(width, full.width - left), Math.min(height, full.height - top));
  if (rect.width < 1 || rect.height < 1) throw Error(t('Vue inactive.'));
  const size = targetSize(rect.width, rect.height, Math.min(2097152, rect.width * rect.height * Math.min(2, devicePixelRatio || 1) ** 2));
  const output = document.createElement('canvas'); Object.assign(output, size);
  const context = output.getContext('2d'); context.fillStyle = structural ? '#000' : getComputedStyle(viewport).backgroundColor; context.fillRect(0, 0, size.width, size.height);
  const layers = [], excluded = ['[data-illustration-exclude]', '.ruler-layer', ...exclude].join(',');
  for (const element of viewport.querySelectorAll('canvas,svg')) {
    if (element.closest(excluded) || element.closest('[hidden]') || element.parentElement?.closest('svg')) continue;
    if (element.checkVisibility && !element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const style = getComputedStyle(element), box = element.getBoundingClientRect();
    if (style.display === 'none' || style.visibility === 'hidden' || !box.width || !box.height || +style.opacity === 0) continue;
    if (element.tagName.toLowerCase() === 'canvas') {
      if (structural) continue;
      const frozen = document.createElement('canvas'); frozen.width = element.width; frozen.height = element.height;
      frozen.getContext('2d').drawImage(element, 0, 0);
      layers.push({ image: frozen, box, opacity: +style.opacity, filter: style.filter });
    } else {
      const clone = element.cloneNode(true); clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); clone.setAttribute('width', String(box.width)); clone.setAttribute('height', String(box.height));
      clone.style.cssText = 'display:block;visibility:visible;position:static;background:transparent!important;';
      // Ancestor-dependent rules (e.g. the GPU layer hiding the SVG terrain) do not
      // survive a standalone SVG. Freeze those visibility decisions before serialization.
      const originals = element.querySelectorAll('*'), copies = clone.querySelectorAll('*');
      const livePaint = element.querySelectorAll('foreignObject'), copiedPaint = clone.querySelectorAll('foreignObject');
      originals.forEach((original, index) => { const computed = getComputedStyle(original); if (computed.display === 'none' || computed.visibility === 'hidden') copies[index]?.remove(); });
      copiedPaint.forEach((node, index) => {
        if (!clone.contains(node)) return;
        const paint = livePaint[index], box = paint.getBoundingClientRect();
        const canvases = [...paint.querySelectorAll('canvas')].filter(canvas => {
          const style = getComputedStyle(canvas);
          return canvas.width && canvas.height && style.display !== 'none' && style.visibility !== 'hidden' && +style.opacity > 0;
        });
        if (structural || !canvases.length || !box.width || !box.height) { node.remove(); return; }
        // The city host stacks GPU streets/blocks below 2D native roofs and labels.
        // Freeze every visible canvas, including a Canvas-only fallback.
        const composite = document.createElement('canvas');
        composite.width = Math.max(...canvases.map(canvas => canvas.width)); composite.height = Math.max(...canvases.map(canvas => canvas.height));
        const context = composite.getContext('2d');
        for (const canvas of canvases) {
          const rect = canvas.getBoundingClientRect(), style = getComputedStyle(canvas);
          context.save(); context.globalAlpha = +style.opacity; context.filter = style.filter;
          context.drawImage(canvas, (rect.left - box.left) / box.width * composite.width, (rect.top - box.top) / box.height * composite.height,
            rect.width / box.width * composite.width, rect.height / box.height * composite.height); context.restore();
        }
        const image = document.createElementNS('http://www.w3.org/2000/svg', 'image');
        for (const key of ['x', 'y', 'width', 'height']) image.setAttribute(key, node.getAttribute(key) || '0');
        image.setAttribute('href', composite.toDataURL('image/png')); node.replaceWith(image);
      });
      clone.querySelectorAll('[data-illustration-exclude],#cityPins,#pins,.selection,.selected-overlay,.ruler,text,foreignObject').forEach(node => node.remove());
      const definitions = document.createElementNS('http://www.w3.org/2000/svg', 'style');
      definitions.textContent = [...document.styleSheets].flatMap(sheet => { try { return [...sheet.cssRules].map(rule => rule.cssText); } catch { return []; } }).join('\n');
      if (structural) {
        clone.querySelectorAll('image,#cityBackground,[data-layer="terrain"],.terrain').forEach(node => node.remove());
        definitions.textContent += '\n*{fill:none!important;stroke:white!important;stroke-opacity:1!important;opacity:1!important;filter:none!important}';
      }
      clone.prepend(definitions); layers.push({ svg: clone, box, opacity: +style.opacity });
    }
  }
  for (const layer of layers) {
    let image = layer.image;
    if (layer.svg) {
      for (const node of layer.svg.querySelectorAll('image')) {
        const href = node.getAttribute('href') || node.getAttribute('xlink:href');
        if (href && !href.startsWith('data:')) {
          const response = await fetch(new URL(href, document.baseURI));
          if (!response.ok) throw Error(t('Une image de la carte ne peut pas être capturée.'));
          node.setAttribute('href', await dataUrl(await response.blob()));
        }
      }
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(layer.svg)], { type: 'image/svg+xml' }));
      try { image = await loadImage(url); } finally { URL.revokeObjectURL(url); }
    }
    context.save(); context.globalAlpha = layer.opacity; context.filter = layer.filter || 'none';
    context.drawImage(image, (layer.box.left - rect.left) / rect.width * size.width, (layer.box.top - rect.top) / rect.height * size.height, layer.box.width / rect.width * size.width, layer.box.height / rect.height * size.height); context.restore();
  }
  return canvasBlob(output);
}

function loadImage(url) { return new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(Error(t('Image de capture illisible.'))); image.src = url; }); }

/** Invoke the picker in the click task; retain the exact result bytes and extension. */
export async function saveIllustrationFile(blob, name, fallbackUrl) {
  const extension = name.toLowerCase().endsWith('.json') ? '.json' : '.png';
  const mime = extension === '.png' ? 'image/png' : 'application/json';
  const filename = name.toLowerCase().endsWith(extension) ? name : name + extension;
  if (typeof globalThis.showSaveFilePicker === 'function') {
    let handle;
    try {
      handle = await globalThis.showSaveFilePicker({ suggestedName: filename,
        types: [{ description: extension === '.png' ? t('Image PNG') : t('Recette JSON'), accept: { [mime]: [extension] } }], excludeAcceptAllOption: true });
    } catch (error) { if (error.name === 'AbortError') return; throw error; }
    const stream = await handle.createWritable();
    try { await stream.write(blob); await stream.close(); }
    catch (error) { await stream.abort().catch(() => {}); throw error; }
    return t('Fichier enregistré : {name}.', { name: handle.name || filename });
  }
  const url = fallbackUrl || URL.createObjectURL(new Blob([blob], { type: mime })), link = document.createElement('a');
  link.href = url; link.download = filename; link.style.display = 'none'; document.body.append(link); link.click(); link.remove();
  if (!fallbackUrl) setTimeout(() => URL.revokeObjectURL(url), 10000);
  return t('Téléchargement demandé : {name}. Ouvrez les téléchargements du navigateur (Ctrl+J) pour trouver le fichier et son emplacement.', { name: filename });
}

export function mountIllustration({ host, capture, prepareBattlemap, navigation, animate, language, engine = () => 'http://127.0.0.1:8791', defaultService = 'http://127.0.0.1:8794' }) {
  if (language) speak(language);
  if (!document.getElementById('illustration-css')) { const sheet = document.createElement('style'); sheet.id = 'illustration-css'; sheet.textContent = css + resetCss; document.head.append(sheet); }
  const button = document.createElement('button'); button.type = 'button'; button.className = 'illustration-trigger'; host.append(button);
  const label = () => { button.textContent = t('✦ Illustrer'); button.title = t('Créer une illustration de cette vue'); };
  const dialog = document.createElement('dialog'); dialog.className = 'illustration-dialog'; dialog.setAttribute('aria-label', 'Illustrer cette vue');
  dialog.innerHTML = `<header><h2>Illustrer cette vue</h2><button type="button" data-illustration-close aria-label="Fermer">✕</button></header><div class="illustration-body"><div class="illustration-fields">
    <label>Moteur<select name="mode"><option value="cloud">Modèle d’image externe</option><option value="quality">Local · FLUX · édition</option><option value="fast">Local · SDXL · ControlNet</option></select></label>
    <div class="illustration-full illustration-styles" data-battle-styles role="radiogroup" aria-label="Style de la battlemap" hidden></div>
    <label><span data-style-label>Style artistique</span><select name="style"></select></label>
    <label>Usage<select name="output"><option value="illustration">Illustration de la vue</option><option value="battlemap">Battlemap</option></select></label>
    <small class="illustration-full" data-framing></small><small class="illustration-full" data-battlemap-hint></small>
    <button type="button" class="illustration-full" data-prepare-battlemap hidden>Cadrer la vue 3D pour une battlemap</button>
    <label data-standing hidden style="display:flex;flex-direction:row;justify-content:flex-start;gap:8px;align-items:center"><input name="standing" type="checkbox" style="width:auto;min-height:0"> Maisons debout</label><small class="illustration-full" data-standing-hint hidden></small>
    <label>Résolution de génération<select name="pixels"><option value="393216">0,4 MP · petit aperçu</option><option value="786432">0,8 MP · aperçu</option><option value="1048576" selected>1 MP</option><option value="2097152">2 MP · détaillé</option><option value="4194304">4 MP · haute résolution</option><option value="8294400">Jusqu’à 4K · OpenAI · expérimental</option></select></label>
    <label>Taille du PNG exporté<select name="outputPixels"><option value="0">Résolution native · conserver tous les détails</option><option value="4194304">4 MP minimum · agrandissement si nécessaire</option><option value="8388608">8 MP minimum · agrandissement si nécessaire</option><option value="16777216">16 MP minimum · agrandissement si nécessaire</option></select><small data-output-size>Un agrandissement augmente la taille du fichier, sans ajouter de détails générés.</small></label>
    <label data-fidelity>Respect du plan<select name="fidelity"><option value="strong">Strict · détails libres</option><option value="balanced">Plan conservé · architecture libre</option><option value="free">Plan conservé · interprétation large</option></select></label>
    <label data-cloud hidden>Image peinte par<select name="provider"><option value="openai">OpenAI · GPT Image · votre clé API</option><option value="codex" hidden disabled>Codex sur cet ordinateur · sans clé</option><option value="gemini">Google · Gemini Image</option></select></label><small data-codex hidden>Utilise le compte Codex de cet ordinateur et son quota. Comptez deux à cinq minutes par image ; Codex choisit la taille, l’image est remise au format exact du cadre.</small>
    <label data-cloud data-keyed hidden>Clé API personnelle<input name="apiKey" dir="ltr" type="password" autocomplete="off" placeholder="sk-…"></label><label data-openai hidden style="display:flex;flex-direction:row;justify-content:flex-start;gap:8px;align-items:center"><input name="rememberKey" type="checkbox" style="width:auto;min-height:0"> Garder la clé dans ce navigateur</label><label data-cloud data-keyed hidden>Modèle<input name="model" dir="ltr" list="illustration-models" spellcheck="false" value="${DEFAULT_MODEL}"><datalist id="illustration-models">${IMAGE_MODELS.map(name => `<option value="${name}">`).join('')}</datalist></label><label data-openai hidden>Qualité<select name="cloudQuality"><option value="low">Brouillon · rapide et économique</option><option value="medium">Moyenne</option><option value="high" selected>Haute</option><option value="xhigh">Très haute</option></select></label>
    <label class="illustration-full">Instruction supplémentaire<textarea name="instruction" dir="auto" rows="3" placeholder="Lumière du matin, ambiance brumeuse…"></textarea></label>
    <details data-local-tuning open><summary>Contrôles du modèle</summary>
    <label data-sdxl>Version SDXL<select name="sdxlVariant"><option value="base">Complet · 20–50 étapes · CFG réglable</option><option value="lightning">Lightning · aperçu en 4/8 étapes</option></select></label>
    <label data-sdxl-cfg>Point de départ SDXL<select name="sdxlInit"><option value="noise">Guides seuls · détails libres</option><option value="source">Capture couleur + guides · formes conservées</option></select></label>
    <label data-flux>Version FLUX<select name="fluxVariant"><option value="base">Complet · 20–50 étapes · CFG réglable</option><option value="distilled">Rapide · 4 étapes · CFG fixe</option></select></label>
    <label data-flux>Images de référence<select name="referenceMode"><option value="source+edges">Capture + contours · plan renforcé</option><option value="source">Capture seule</option><option value="source+depth">Capture + profondeur · volumes</option><option value="edges">Contours seuls · réinterprétation</option></select></label>
    <label data-flux>Détail de la capture de référence<select name="referenceResolution"><option value="256">256 px · masses générales</option><option value="512">512 px · détails atténués</option><option value="1024" selected>1024 px · référence détaillée</option><option value="2048">2048 px · détail maximal, limité à 1 MP</option></select></label>
    <label data-sdxl>Préréglage ControlNet<select name="controlPreset"><option value="balanced">Équilibré · libérer les détails</option><option value="plan">Priorité au plan</option><option value="volume">Volumes · contours légers</option><option value="free">Interprétation plus libre</option><option value="custom">Personnalisé</option></select></label>
    <div data-sdxl>${[['edge', msg('Contours · poids'), msg('Contours · début du contrôle (0–1)'), msg('Contours · fin du contrôle (0–1)')], ['depth', msg('Profondeur · poids'), msg('Profondeur · début du contrôle (0–1)'), msg('Profondeur · fin du contrôle (0–1)')]].map(([key, weight, start, end]) => `<label>${weight}<input name="${key}Scale" type="number" min="0" max="1.5" step="0.05" value="${key === 'edge' ? '.3' : '.6'}"></label><label>${start}<input name="${key}Start" type="number" min="0" max=".99" step=".05" value="0"></label><label>${end}<input name="${key}End" type="number" min=".01" max="1" step=".05" value="${key === 'edge' ? '.45' : '.7'}"></label>`).join('')}<small>0,45 libère ce guide après 45 % des étapes. Des contours faibles et arrêtés tôt évitent de figer chaque cube.</small></div>
    <label data-local>Détail des guides<select name="guideResolution"><option value="256">256 px · structure générale</option><option value="512" selected>512 px · contours simplifiés</option><option value="768">768 px</option><option value="1024">1024 px · précis</option><option value="1536">1536 px · très précis</option></select></label>
    <label data-sdxl-cfg>Adhérence au prompt SDXL · CFG<input name="sdxlGuidance" type="number" min="1" max="12" step=".5" value="6"></label>
    <label data-sdxl-source>Transformation de la capture · SDXL<input name="denoiseStrength" type="number" min=".2" max="1" step=".05" value=".85"><small>Faible : conserve les formes et couleurs. Élevée : réinvente davantage les bâtiments. Pour libérer davantage l’architecture, choisissez « Guides seuls ».</small></label>
    <label data-flux-cfg>Adhérence au prompt FLUX · CFG<input name="fluxGuidance" type="number" min="1" max="8" step=".5" value="4"></label>
    <label data-negative>Prompt négatif<textarea name="negativePrompt" dir="auto" rows="3" maxlength="1500"></textarea></label><small data-fixed-cfg hidden>Cette version rapide a un CFG fixe. La version complète permet de régler le CFG et d’utiliser un prompt négatif.</small>
    <button type="button" data-preview-guides>Aperçu des guides / références</button><div data-guide-previews style="display:flex;flex-wrap:wrap;gap:8px" hidden></div>
    </details>
    <details><summary>Réglages avancés</summary><label data-connector>Service local<input name="service" dir="ltr" spellcheck="false"></label><button type="button" data-connector data-connect>Vérifier la connexion</button><small data-connector data-connection>Le connecteur local doit être démarré.</small>
    <label>Guide<select name="control"><option value="auto">Automatique</option><option value="edges">Contours</option><option value="depth">Profondeur</option><option value="both">Contours + profondeur · SDXL</option></select></label>
    <label>Étapes<select name="steps"><option value="4" selected>4 · FLUX / aperçu SDXL</option><option value="8">8 · SDXL détaillé</option></select></label><label>Seed<input name="seed" type="number" min="0" max="4294967295" placeholder="Aléatoire"></label></details>
    <small class="illustration-full" data-budget>Rapide : privilégie la latence. Premier chargement et téléchargement plus longs.</small><small class="illustration-full">La fidélité reste indicative. Les images générées peuvent modifier des détails de la carte.</small>
    <button type="button" class="illustration-primary illustration-full" data-generate>Générer l’illustration</button><button type="button" data-cancel hidden>Annuler</button></div>
    <div><div class="illustration-preview"><div class="illustration-placeholder">Préparation de la capture…</div><img data-source alt="Vue capturée" hidden><img data-result class="illustration-result" alt="Illustration générée" hidden>
    <canvas data-grid-overlay hidden></canvas><div class="illustration-busy" hidden><b></b></div></div>
    <div class="illustration-grid" data-grid hidden><label>Grille<select name="grid"><option value="square">Carrée</option><option value="hex">Hexagonale</option><option value="none">Sans grille</option></select></label>
    <label>Case<select name="cellMetres"></select></label><label>Couleur<input name="gridColour" type="color"></label><label>Intensité<input name="gridStrength" type="range" dir="ltr" min=".1" max="1" step=".05"></label>
    <small>Posée par l’application à l’échelle de l’image, jamais peinte : changez-la à tout moment. Une grande case permet de cadrer une zone plus large.</small></div>
    <label data-compare hidden>Original ↔ illustration<input type="range" dir="ltr" min="0" max="100" value="50" aria-label="Comparer original et illustration"></label>
    <div class="illustration-actions"><button type="button" class="illustration-primary" data-animate hidden>▶ Animer cette battlemap</button><button type="button" data-recapture>Capturer la vue actuelle</button><button type="button" data-source-download hidden>Source PNG</button><button type="button" data-download hidden>Illustration PNG</button><button type="button" data-artwork hidden>Sans grille PNG</button><button type="button" data-recipe hidden>Recette JSON</button><button type="button" data-explore hidden>Explorer / prolonger la battlemap</button></div><div class="illustration-actions" data-current-neighbours hidden><button type="button" data-current-move="north">↑ Nord</button><button type="button" data-current-move="west">← Ouest</button><button type="button" data-current-move="east">Est →</button><button type="button" data-current-move="south">Sud ↓</button><small>Explorer depuis cette illustration · les voisins existants sont réutilisés.</small></div><div data-atlas hidden></div>
    <progress value="0" max="1" hidden></progress><div class="illustration-status" role="status" aria-live="polite"></div>
    <details open><summary>Description et prompt</summary><p data-scene-description dir="auto"></p><figure data-key hidden style="margin:0 0 8px"><img data-layer alt="Légende en couleurs" style="display:block;max-width:180px;max-height:130px;border-radius:6px"><figcaption><small>Légende en couleurs, jointe comme deuxième image</small></figcaption></figure><small data-prompt-state>Template automatique</small><pre class="illustration-prompt" dir="auto"></pre><textarea data-prompt-editor dir="auto" rows="10" aria-label="Prompt complet" spellcheck="false" hidden></textarea><small>Les templates suivent le style choisi. Vos modifications sont conservées pour chaque combinaison de réglages, pendant cette session. L’image de référence reste jointe.</small><div class="illustration-actions"><button type="button" data-prompt-edit>Modifier le prompt</button><button type="button" data-prompt-reset>Revenir au template</button><button type="button" data-prompt-preview>Actualiser le prompt</button></div></details><details data-history><summary>Historique local</summary><div class="illustration-history"></div></details></div></div>`;
  document.body.append(dialog);
  const $ = selector => dialog.querySelector(selector), field = name => $(`[name="${name}"]`);
  for (const [value, label, group] of styles) {
    if (!group) { field('style').add(new Option(label, value)); continue; }
    let family = field('style').lastElementChild;
    if (family?.label !== group) { family = document.createElement('optgroup'); family.label = group; field('style').append(family); }
    family.append(new Option(label, value));
  }
  const battle = battlemapChoices(); field('style').value = 'fineart-photo';
  for (const metres of CELLS) field('cellMetres').add(new Option(metres === 1.5 ? '1.5 m · 5 ft' : `${metres} m`, String(metres)));
  for (const [value, source] of BATTLEMAP_STYLES.map(id => [id, STYLE_TABLE[id].name])) {
    const pick = document.createElement('button'); pick.type = 'button'; pick.dataset.style = value; pick.setAttribute('role', 'radio'); pick.textContent = source;
    pick.onclick = () => { field('style').value = value; field('style').dispatchEvent(new Event('input')); }; $('[data-battle-styles]').append(pick);
  }
  for (const name of ['grid', 'cellMetres', 'gridColour', 'gridStrength']) field(name).value = String(battle[name]);
  const texts = bindTexts(dialog); label();
  let preferences = {}; try { preferences = JSON.parse(localStorage.getItem('magna-illustration-settings') || '{}'); } catch {}
  field('service').value = preferences.service || defaultService;
  field('negativePrompt').value = defaultNegative;
  for (const name of ['mode', 'style', 'outputPixels', 'fidelity', 'provider', 'model', 'cloudQuality', 'control', 'pixels', 'steps', ...tuningFields]) if (preferences[name] !== undefined) field(name).value = preferences[name];
  let snapshot, activeId, activeServer, timer, previewTimer, previewTicket = 0, guideTicket = 0, captureTicket = 0, disposed = false, metadata, resultBlob, resultServer, busy = false, unseen = false;
  /** The style of each use is remembered on its own. */
  const usedStyles = { illustration: field('style').value, battlemap: battle.style }; let usage = 'illustration';
  const styleName = style => { const name = styles.find(([key]) => key === style)?.[1]; return name ? t(name) : style; };
  const promptDrafts = new Map();
  let snapshotRevision = 0;
  /** The view as captured, and what is worn of it: itself, or the battlemap drawn from it at the pixels and with the lens asked for. */
  let view, worn = {};
  const standing = () => field('standing').checked && !view?.opened ? LENS : 0;
  /** A battlemap is a picture of its own, drawn off the view with its key; any other use sends the view itself. */
  function dress() {
    if (!view || busy) return;
    const source = view, ask = field('output').value === 'battlemap' && source.plan ? `${field('pixels').value}/${standing()}` : '';
    if (worn.view === source && worn.ask === ask) return;
    const own = worn = { view: source, ask };
    const wear = picture => { snapshot = picture; setImage('[data-source]', picture.image); if (picture.layer) setImage('[data-layer]', picture.layer); };
    if (!ask) { wear(source); return; }
    own.drawing = true; status(t('Dessin de la battlemap en détail…'));
    source.plans ??= new Map();
    if (!source.plans.has(ask)) source.plans.set(ask, source.plan({ pixels: +field('pixels').value, standing: standing() }));
    own.done = source.plans.get(ask).then(picture => { if (own === worn && !disposed) { wear({ ...picture, context: structuredClone(picture.context) }); status(t('Capture prête.')); } }, error => {
      source.plans.delete(ask);
      if (own === worn && !disposed) { wear(source); status(t('Battlemap détaillée indisponible ({reason}). La vue capturée la remplace.', { reason: known(error.message) }), true); }
    }).finally(() => { own.drawing = false; if (own === worn && !disposed) { sync(); if (!busy) void previewPrompt(); } });
  }
  const promptKey = () => JSON.stringify([snapshotRevision, standing(), ...['mode', 'style', 'output', 'cellMetres', 'fidelity', 'instruction', 'sdxlVariant', 'sdxlInit', 'fluxVariant', 'referenceMode'].map(name => field(name).value)]);
  const objectUrls = new Map();
  const setImage = (selector, blob) => { const image = $(selector); if (objectUrls.has(selector)) URL.revokeObjectURL(objectUrls.get(selector)); const url = URL.createObjectURL(blob); objectUrls.set(selector, url); image.src = url; image.hidden = false; };
  const say = (message, error = false) => { $('.illustration-status').textContent = known(message); $('.illustration-status').setAttribute('role', error ? 'alert' : 'status'); }, status = say;
  const settings = () => ({ ...Object.fromEntries(['mode', 'style', 'output', 'cellMetres', 'outputPixels', 'fidelity', 'provider', 'model', 'cloudQuality', 'control', 'pixels', 'steps', 'instruction', 'seed', ...tuningFields].map(name => [name, field(name).value]).filter(([name, value]) => name !== 'seed' || value !== '')),
    // The model never paints the grid, and no service draws it: it is laid over the picture here.
    grid: 'none',
    ...(snapshot?.layer && home() === PAGE ? { layerImage: 2 } : {}),
    ...(promptDrafts.has(promptKey()) ? { promptOverride: promptDrafts.get(promptKey()) } : {}) });
  const renderPrompt = prompt => { $('.illustration-prompt').textContent = prompt; $('[data-prompt-editor]').value = prompt; };
  let outputChosen = false;
  /** GPT Image is served by the page; the local models and Gemini by the connector. */
  const page = createPageService();
  const home = () => field('mode').value === 'cloud' && field('provider').value !== 'gemini' ? PAGE : serviceUrl(field('service').value);
  const askPage = (path, { json } = {}) => {
    const [, id, action] = /^\/v1\/illustrations\/jobs\/([^/]+)(?:\/(\w+))?$/.exec(path) ?? [];
    if (id) return action === 'atlas' ? page.atlas(id) : action === 'cancel' ? page.cancel(id) : page.get(id);
    if (path === '/v1/illustrations/prompt') return page.prompt(json.context, json.settings);
    if (path === '/v1/illustrations/mosaics') return page.mosaic(json.jobs, gridChoices());
    if (path === '/v1/illustrations/jobs') return json ? page.submit(json) : page.history().then(jobs => ({ jobs }));
    throw Error(t('Indisponible sans le service local.'));
  };
  /** A file of an illustration, or undefined. */
  const asset = async (id, name, server) => {
    if (server === PAGE) return page.asset(id, name);
    const response = await fetch(`${server}/v1/illustrations/jobs/${id}/${name}`);
    return response.ok ? response.blob() : undefined;
  };
  const api = async (path, options = {}, server = home()) => {
    if (server === PAGE) return askPage(path, options);
    let response;
    const { timeoutMs = 12000, json, ...request } = options;
    if (json) Object.assign(request, { method: 'POST', body: JSON.stringify({ ...json, ...(json.image ? { image: await dataUrl(json.image) } : {}) }) });
    try { response = await fetch(server + path, { ...request, headers: { 'Content-Type': 'application/json', ...request.headers }, signal: AbortSignal.timeout(timeoutMs) }); }
    catch (error) {
      throw Error(error.name === 'TimeoutError' ? t('Connecteur d’illustration injoignable à {server}. Depuis web/, lancez npm run illustration:serve. Délai de connexion dépassé.', { server })
        : t('Connecteur d’illustration injoignable à {server}. Depuis web/, lancez npm run illustration:serve. Vérifiez aussi l’autorisation d’accès au réseau local du navigateur.', { server }));
    }
    const result = await response.json(); if (!response.ok) throw Error(result.error ? known(result.error) : t('Service HTTP {status}', { status: response.status })); return result;
  };
  const gridChoices = () => ({ grid: field('grid').value, cellMetres: +field('cellMetres').value, gridColour: field('gridColour').value, gridStrength: +field('gridStrength').value });
  /** The painted picture: older battlemaps kept a second one with a grid drawn in. */
  const clean = async (id, server) => await asset(id, 'artwork.png', server) ?? await asset(id, 'result.png', server);
  /** The picture as it is shown and saved: under its grid when it is a battlemap. */
  const gridded = (blob, job) => job.settings.output === 'battlemap' ? griddedPicture(blob, job.context, gridChoices()) : blob;
  /** Draws the grid over the picture in sight, whatever its size on screen. */
  function overlayGrid() {
    const overlay = $('[data-grid-overlay]'), image = $('[data-source]'), choices = gridChoices(), shown = field('output').value === 'battlemap' && choices.grid !== 'none' && !!snapshot && !image.hidden && !!image.naturalWidth, box = shown ? $('.illustration-preview').getBoundingClientRect() : { width: 0 };
    overlay.hidden = !box.width;
    if (overlay.hidden) return;
    const place = image.getBoundingClientRect(), scale = Math.min(place.width / image.naturalWidth, place.height / image.naturalHeight), width = image.naturalWidth * scale, height = image.naturalHeight * scale, ratio = Math.min(2, devicePixelRatio || 1);
    Object.assign(overlay.style, { left: `${place.x - box.x + (place.width - width) / 2}px`, top: `${place.y - box.y + (place.height - height) / 2}px`, width: `${width}px`, height: `${height}px` });
    overlay.width = Math.round(width * ratio); overlay.height = Math.round(height * ratio);
    try { layGrid(overlay.getContext('2d'), snapshot.context, choices, overlay.width, overlay.height); } catch { overlay.hidden = true; }
  }
  $('[data-source]').addEventListener('load', overlayGrid);
  const watched = new ResizeObserver(overlayGrid); watched.observe($('.illustration-preview'));
  const atlas = mountBattlemapAtlas({ host: $('[data-atlas]'), onStatus: status,
    getAsset: async (id, name, server) => { const [blob, job] = await Promise.all([clean(id, server), api(`/v1/illustrations/jobs/${id}`, {}, server)]); return blob && gridded(blob, job); }, onAnimate: animate && ((jobs, server) => animateJobs(jobs, server)),
    getRelated: (job, server) => api(`/v1/illustrations/jobs/${job.id}/atlas`, {}, server),
    requestMosaic: (jobs, server) => api('/v1/illustrations/mosaics', { timeoutMs: 600000, json: { version: 1, jobs } }, server),
    requestNeighbour: async (...asked) => { const { job, blob } = await neighbour(...asked); return { job, blob: await gridded(blob, job) }; } });
  /** Paints the ground beyond one side of a finished battlemap. `told` hears how it goes. */
  async function neighbour(parent, direction, neighbours, server, told = () => {}) {
    const status = (message, error) => { say(message, error); told(known(message)); };
    if (!navigation || busy) throw Error(t('La capture d’une zone voisine est déjà en cours.'));
    busy = true; sync(); $('progress').hidden = false; $('progress').value = 0;
    let completed;
    try {
      if (server !== PAGE && !(await api('/status', {}, server)).outpainting?.includes('openai-orthographic')) throw Error(t('Redémarrez le connecteur local pour activer l’extension OpenAI.'));
      status(t('Capture du terrain voisin…'));
      const previous = { ...navigation.getView() }, target = neighbourView(parent, direction);
      let captured;
      const ready = async () => { await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); await navigation.ready?.(); };
      try { navigation.setView(target); await ready(); captured = await capture(); }
      finally { navigation.setView(previous); await ready(); }
      if (captured.plan) {
        status(t('Dessin de la battlemap en détail…'));
        captured = { ...captured, ...await captured.plan({ pixels: +parent.settings.pixels, opened: !!parent.context.visibleScene?.openedHouses, ground: { cx: target.cx, cy: target.cy, ...parent.context.extentMetres } }) };
      }
      const chosen = { ...parent.settings, style: parent.resolvedStyle || parent.settings.style }; delete chosen.promptOverride;
      if (server === PAGE) chosen.provider = field('provider').value === 'codex' ? 'codex' : 'openai';
      activeServer = server;
      const job = await api('/v1/illustrations/jobs', { json: { version:1, image:captured.image, layer:server === PAGE ? captured.layer : undefined, guides:{}, context:captured.context, battlemap:captured.battlemap, settings:chosen,
        continuation:{ parentId:parent.id, direction, neighbours }, engine:engine(), apiKey:field('provider').value === 'openai' ? field('apiKey').value.trim() : credentials.get('openai') || '' } }, server);
      activeId = job.id;
      for (;;) {
        if (disposed) throw Error(t('Exploration fermée.'));
        let state;
        try { state = await api(`/v1/illustrations/jobs/${job.id}`, {}, server); }
        catch (error) { status(t('Connexion interrompue ; la génération continue. Reconnexion…')); await new Promise(resolve=>setTimeout(resolve,1500)); continue; }
        follow(state); told(known(state.message));
        if (terminal.has(state.status)) {
          if (state.status !== 'succeeded') throw Error(state.message);
          completed = state; break;
        }
        await new Promise(resolve=>setTimeout(resolve,1000));
      }
      const blob = await clean(completed.id, server);
      if (!blob) throw Error(t('La tuile est générée mais son téléchargement a échoué. Elle reste disponible dans l’historique.'));
      void collect(completed, server);
      status(t('Zone voisine terminée · {seconds}s · {width} × {height} px', { seconds: completed.totalSeconds, width: completed.outputSize[0], height: completed.outputSize[1] }));
      void history().catch(()=>{});
      return { job:completed, blob };
    } finally { activeId=undefined;busy=false;follow();$('progress').hidden=true;sync(); }
  }
  async function previewPrompt() {
    dress();
    if (!snapshot || busy || disposed) return;
    const ticket = ++previewTicket, source = snapshot;
    try {
      const result = await api('/v1/illustrations/prompt', { json: { version: 1, context: source.context, settings: settings() } });
      if (ticket !== previewTicket || source !== snapshot || disposed || busy) return;
      $('[data-scene-description]').textContent = result.description;
      renderPrompt(result.prompt); sync();
    } catch (error) {
      if (ticket === previewTicket && source === snapshot && !disposed && !busy) $('.illustration-prompt').textContent = known(error.message);
    }
  }
  const schedulePreview = () => {
    ++guideTicket; $('[data-guide-previews]').hidden = true;
    ++previewTicket; clearTimeout(previewTimer);
    if (promptDrafts.has(promptKey())) renderPrompt(promptDrafts.get(promptKey()));
    sync(); previewTimer = setTimeout(previewPrompt, 250);
  };
  function sync() {
    // The style of the use left is kept, that of the new one comes back.
    if (field('output').value !== usage) { usedStyles[usage] = field('style').value; usage = field('output').value; field('style').value = usedStyles[usage]; }
    const mode = field('mode').value;
    const sdxl = mode === 'fast', flux = mode === 'quality', complete = sdxl ? field('sdxlVariant').value === 'base' : flux && field('fluxVariant').value === 'base';
    for (const [selector, visible] of [['[data-sdxl]', sdxl], ['[data-flux]', flux], ['[data-sdxl-cfg]', sdxl && complete], ['[data-flux-cfg]', flux && complete], ['[data-negative]', complete]]) dialog.querySelectorAll(selector).forEach(node => node.hidden = !visible);
    $('[data-sdxl-source]').hidden = !(sdxl && complete && field('sdxlInit').value === 'source');
    $('[data-local-tuning]').hidden = mode === 'cloud'; $('[data-fixed-cfg]').hidden = mode === 'cloud' || complete;
    for (const name of tuningFields) field(name).disabled = busy;
    for (const name of ['depthScale', 'depthStart', 'depthEnd']) field(name).disabled = busy || !snapshot?.guides?.depth;
    $('[data-fidelity]').hidden = mode !== 'cloud';
    dialog.querySelectorAll('[data-cloud]').forEach(node => node.hidden = mode !== 'cloud');
    const codex = mode === 'cloud' && field('provider').value === 'codex';
    $('[data-codex]').hidden = !codex; dialog.querySelectorAll('[data-keyed]').forEach(node => { if (codex) node.hidden = true; });
    $('[data-style-label]').textContent = field('output').value === 'battlemap' ? t('Tous les styles') : t('Style artistique');
    dialog.querySelectorAll('[data-openai]').forEach(node => { node.hidden = home() !== PAGE || codex; node.style.display = node.hidden ? 'none' : node.querySelector('[type=checkbox]') ? 'flex' : ''; });
    dialog.querySelectorAll('[data-connector]').forEach(node => node.hidden = home() === PAGE);
    $('[data-animate]').hidden = !animate || !metadata?.animated;
    field('control').disabled = mode !== 'fast' || busy;
    if (mode !== 'fast') field('control').value = 'auto';
    const steps = complete ? [20, 30, 40, 50] : sdxl ? [4, 8] : [4], previousSteps = +field('steps').value;
    if ([...field('steps').options].map(option => +option.value).join() !== steps.join()) field('steps').replaceChildren(...steps.map(value => new Option(String(value), String(value))));
    field('steps').value = String(steps.includes(previousSteps) ? previousSteps : complete ? 30 : 4);
    field('steps').disabled = mode === 'cloud' || (flux && !complete) || busy;
    const smallPreview = sdxl && !complete;
    if (smallPreview && +field('pixels').value > 1048576) field('pixels').value = '786432';
    const pixelLimit = smallPreview ? 1048576 : mode !== 'cloud' ? 4194304 : field('provider').value !== 'gemini' ? 8294400 : 2097152;
    if (+field('pixels').value > pixelLimit) field('pixels').value = String(pixelLimit);
    for (const option of field('pixels').options) option.disabled = +option.value > pixelLimit;
    const tactical = field('output').value === 'battlemap', battlemap = battlemapAvailability(snapshot?.context, +field('pixels').value, +field('cellMetres').value);
    field('output').querySelector('[value="battlemap"]').disabled = !battlemap.eligible;
    $('[data-grid]').hidden = !tactical || !$('[data-atlas]').hidden; $('[data-artwork]').hidden = !metadata || metadata.settings.output !== 'battlemap' || field('grid').value === 'none';
    $('[data-battle-styles]').hidden = !tactical;
    for (const pick of $('[data-battle-styles]').children) { pick.setAttribute('aria-checked', String(pick.dataset.style === field('style').value)); pick.disabled = busy; }
    for (const name of ['cellMetres', 'gridColour', 'gridStrength']) field(name).disabled = name === 'cellMetres' ? busy : field('grid').value === 'none';
    overlayGrid();
    const stands = tactical && !!view?.plan;
    $('[data-standing]').hidden = !stands; $('[data-standing]').style.display = stands ? 'flex' : 'none';
    field('standing').disabled = busy || !!view?.opened;
    $('[data-standing-hint]').hidden = !stands || !(view.opened || field('standing').checked);
    $('[data-standing-hint]').textContent = view?.opened ? t('Remettez les toits sur la carte pour peindre les maisons debout.') : t('Les toits penchent vers les bords : ils ne tombent plus sur les murs d’un fichier de table virtuelle, et l’image ne se prolonge pas.');
    $('[data-key]').hidden = !snapshot?.layer || home() !== PAGE;
    const frame = snapshot && groundFrame(snapshot.context);
    const extent = frame && { width: number(frame.width), height: number(frame.height), angle: number(frame.angle ?? 90) };
    $('[data-framing]').textContent = !frame ? '' : frame.perspective ? t('Vue capturée : {width} × {height} m · inclinaison {angle}° · emprise horizontale estimée.', extent) : t('Vue capturée : {width} × {height} m.', extent);
    $('[data-prepare-battlemap]').hidden = !prepareBattlemap || snapshot?.context.projection !== 'perspective';
    $('[data-prepare-battlemap]').disabled = busy;
    $('[data-prepare-battlemap]').title = t('Redresser la caméra vers le sol et ajuster le zoom autour du même point, puis recapturer. Aucune génération automatique.');
    $('[data-battlemap-hint]').textContent = !battlemap.eligible ? t('Battlemap : {reason} Après déplacement ou zoom, capturez à nouveau la vue.', battlemap)
      : [t('Battlemap disponible · {metres} m par case · {pixels} px par case à la génération.', { metres: number(battlemap.cellMetres, 2), pixels: number(battlemap.cellPixels) }), battlemap.warning,
        battlemap.approximate && t('En 3D, la grille est projetée sur le plan horizontal de la cible ; les pentes ne sont pas mesurées.')].filter(Boolean).join(' ');
    if (frame) {
      const aspect = snapshot.context.viewport?.width / snapshot.context.viewport?.height || frame.width / frame.height;
      const size = targetSize(aspect, 1, Math.max(+field('pixels').value, +field('outputPixels').value));
      $('[data-output-size]').textContent = +field('outputPixels').value ? t('PNG estimé : {width} × {height} px, en conservant le cadrage. L’agrandissement n’ajoute pas de détails générés ; la grille est tracée après celui-ci.', size) : t('Le PNG conserve la résolution réellement renvoyée par le modèle, sans réduction. Le fournisseur API peut adapter le format demandé.');
    }
    for (const option of field('control').options) option.disabled = (['depth', 'both'].includes(option.value) && !snapshot?.guides?.depth) || (option.value === 'both' && mode !== 'fast');
    if (field('control').selectedOptions[0]?.disabled) field('control').value = 'auto';
    for (const option of field('referenceMode').options) option.disabled = option.value === 'source+depth' && !snapshot?.guides?.depth;
    if (field('referenceMode').selectedOptions[0]?.disabled) field('referenceMode').value = 'source+edges';
    $('[data-budget]').textContent = sdxl ? t('Contours et profondeur ont des poids et durées indépendants. Des contrôles faibles et arrêtés tôt libèrent les détails. La capture couleur est optionnelle : elle renforce les formes, mais peut conserver les cubes.') : flux ? t('Pour renforcer le plan : capture + contours, référence détaillée. La version complète offre davantage d’étapes et un CFG réglable ; elle est plus lente.') : codex ? t('Image peinte par Codex sur cet ordinateur, avec son compte et son quota : aucune clé, aucun autre envoi.') : snapshot?.layer && home() === PAGE ? t('La battlemap, sa légende en couleurs et le prompt partent de cette page vers OpenAI, qui facture votre compte API. La légende ajoute environ un centime de dollar par image.') : t('La capture et le prompt partent de cette page vers le fournisseur choisi, qui facture votre compte API. Avec OpenAI, aucun service local n’est nécessaire.');
    $('[data-generate]').disabled = !snapshot || busy || !!worn.drawing || (tactical && !battlemap.eligible) || (promptDrafts.has(promptKey()) && !promptDrafts.get(promptKey()).trim()); $('[data-recapture]').disabled = busy; $('[data-cancel]').hidden = !busy;
    $('[data-prompt-preview]').disabled = !snapshot || busy;
    $('[data-preview-guides]').disabled = !snapshot || busy || mode === 'cloud';
    $('[data-prompt-edit]').disabled = !snapshot || busy; $('[data-prompt-editor]').disabled = busy;
    $('[data-prompt-editor]').maxLength = { fast: 3000, quality: 6000, cloud: 28000 }[mode];
    $('[data-prompt-reset]').disabled = busy || !promptDrafts.has(promptKey());
    $('[data-explore]').disabled = busy;
    for (const button of dialog.querySelectorAll('[data-current-move]')) button.disabled = busy;
    $('[data-prompt-state]').textContent = promptDrafts.has(promptKey()) ? t('Prompt personnalisé · texte transmis tel que modifié') : t('Template automatique · {style}', { style: styleName(field('style').value) });
    $('[data-prompt-edit]').textContent = $('[data-prompt-editor]').hidden ? t('Modifier le prompt') : t('Fermer l’éditeur');
    $('[data-explore]').textContent = $('[data-atlas]').hidden ? t('Explorer / prolonger la battlemap') : t('Revenir à l’illustration');
    for (const name of ['mode', 'style', 'output', 'outputPixels', 'fidelity', 'instruction', 'pixels', 'provider', 'model', 'cloudQuality', 'seed', 'service']) field(name).disabled = busy;
  }
  async function recapture() {
    const ticket = ++captureTicket; ++snapshotRevision; ++previewTicket; clearTimeout(previewTimer); ++guideTicket; $('[data-guide-previews]').hidden = true; snapshot = view = undefined; worn = {}; metadata = undefined; resultBlob = undefined; resultServer = undefined; unseen = false; sync(); status(t('Capture de la vue…'));
    $('[data-result]').hidden = true; $('[data-compare]').hidden = true; $('[data-download]').hidden = true; $('[data-artwork]').hidden = true; $('[data-recipe]').hidden = true;
    $('[data-explore]').hidden = true; $('[data-current-neighbours]').hidden = true; $('[data-atlas]').hidden = true; $('.illustration-preview').hidden = false;
    try {
      const captured = await capture(); if (disposed || ticket !== captureTicket) return;
      if (!(captured.image instanceof Blob)) throw Error(t('Capture invalide.'));
      snapshot = view = { ...captured, context: structuredClone(captured.context), guides: { ...captured.guides } };
      if (!battlemapAvailability(snapshot.context, +field('pixels').value, +field('cellMetres').value).eligible) field('output').value = 'illustration';
      setImage('[data-source]', snapshot.image); $('.illustration-placeholder').hidden = true; $('[data-source-download]').hidden = false;
      $('[data-scene-description]').textContent = ''; $('.illustration-prompt').textContent = t('Préparation de la description et du prompt…'); status(t('Capture prête.')); sync(); void previewPrompt();
    } catch (error) { if (ticket === captureTicket) { status(error.message, true); sync(); } }
  }
  async function history() {
    const server = home(), result = await api('/v1/illustrations/jobs', {}, server), container = $('.illustration-history'); container.replaceChildren();
    for (const job of result.jobs.filter(job => job.status === 'succeeded')) {
      const item = document.createElement('button'); item.type = 'button'; item.title = `${dateTime(job.createdAt)} · ${styleName(job.resolvedStyle)}`;
      const image = document.createElement('img'); if (server === PAGE) void asset(job.id, 'result.png', server).then(blob => { if (blob) { image.src = URL.createObjectURL(blob); image.onload = () => URL.revokeObjectURL(image.src); } }); else image.src = `${server}/v1/illustrations/jobs/${job.id}/result.png`; image.alt = styleName(job.resolvedStyle); image.loading = 'lazy'; item.append(image);
      item.onclick = async () => {
        if (busy) return; ++captureTicket; busy = true; sync();
        try { await showResult(job, server, true); } catch (error) { status(error.message, true); }
        finally { busy = false; sync(); }
      }; container.append(item);
    }
  }
  async function showResult(job, server, fromHistory = false) {
    const blob = await clean(job.id, server); if (!blob) throw Error(t('Illustration indisponible.'));
    setImage('[data-result]', blob);
    if (fromHistory) {
      ++snapshotRevision; ++previewTicket; clearTimeout(previewTimer);
      const image = await asset(job.id, 'source.png', server); if (!image) throw Error(t('Source indisponible.'));
      const layer = job.settings.layerImage === 2 ? await asset(job.id, 'layer.png', server) : undefined;
      view = undefined; worn = {}; snapshot = { image, layer, context: job.context, guides: {} }; setImage('[data-source]', image); if (layer) setImage('[data-layer]', layer);
      field('standing').checked = !!job.context.standingDegrees; $('.illustration-placeholder').hidden = true;
      if (job.settings.provider && job.settings.provider !== field('provider').value) switchCredentialProvider(job.settings.provider);
      for (const name of ['mode', 'fidelity', 'provider', 'model', 'cloudQuality', 'control', 'pixels', 'steps', 'instruction', 'seed', ...tuningFields]) if (job.settings[name] !== undefined) field(name).value = String(job.settings[name]);
      field('output').value = usage = job.settings.output || 'illustration'; field('style').value = job.resolvedStyle || job.settings.style; field('outputPixels').value = job.settings.outputPixels ?? 0;
      field('sdxlVariant').value = job.settings.sdxlVariant || 'lightning';
      field('fluxVariant').value = job.settings.fluxVariant || 'distilled';
      field('referenceMode').value = job.settings.referenceMode || 'source';
      if (typeof job.settings.promptOverride === 'string') promptDrafts.set(promptKey(), job.settings.promptOverride);
      // Reload only guides whose stored image matches the source, otherwise derive contours again.
      for (const kind of ['edges', 'depth']) {
        const guide = server !== PAGE && await asset(job.id, `${kind}.png`, server); if (guide) snapshot.guides[kind] = guide;
      }
    }
    metadata = job; resultBlob = blob; resultServer = server; $('[data-compare]').hidden = false; $('[data-download]').hidden = false; $('[data-recipe]').hidden = false;
    $('[data-atlas]').hidden = true; $('.illustration-preview').hidden = false;
    $('[data-explore]').hidden = !extendable(job);
    $('[data-current-neighbours]').hidden = $('[data-explore]').hidden;
    $('[data-scene-description]').textContent = job.description || '';
    renderPrompt(job.settings.mode === 'cloud' ? job.prompt : job.localPrompt || job.prompt);
    const made = { seconds: job.totalSeconds, width: job.outputSize[0], height: job.outputSize[1], nativeWidth: job.nativeOutputSize?.[0], nativeHeight: job.nativeOutputSize?.[1] };
    status(job.upscaled ? t('Illustration terminée · {seconds}s · {width} × {height} px · agrandie depuis {nativeWidth} × {nativeHeight} px', made) : t('Illustration terminée · {seconds}s · {width} × {height} px', made)); sync();
  }
  /** Shows how a generation is going: over the capture, under it and on the page's button once the window is closed. */
  function follow(job) {
    const running = !!job && !terminal.has(job.status), overlay = $('.illustration-busy');
    overlay.hidden = !running; overlay.firstChild.textContent = running ? known(job.message) : '';
    if (job) status(job.message, job.status === 'failed');
    if (running && job.progress === null) $('progress').removeAttribute('value'); else $('progress').value = job?.progress ?? 0;
    const state = running ? '…' : job && !dialog.open ? (job.status === 'succeeded' ? '✓' : '!') : '';
    if (state) button.dataset.state = state; else delete button.dataset.state;
  }
  const extendable = job => !!navigation && job.settings.output === 'battlemap' && job.settings.mode === 'cloud' && (job.settings.provider || 'openai') !== 'gemini' && job.context.projection === 'orthographic' && !job.context.standingDegrees;
  /** The picture without its grid, and the scene of the captured place, ready to move. */
  async function animatedTile(job, server) {
    const image = await clean(job.id, server);
    const scene = server === PAGE ? await page.scene(job.id) : undefined;
    return image && scene && { image, scene, map: job.map };
  }
  async function animateJobs(jobs, server) {
    try {
      const tiles = (await Promise.all(jobs.filter(job => job.animated).map(job => animatedTile(job, server)))).filter(Boolean);
      if (!tiles.length) throw Error(t('Cette battlemap n’a pas gardé de scène à animer.'));
      await animate.open(tiles, extension(jobs, server));
    } catch (error) { status(error.message, true); }
  }
  /** How the viewer of these battlemaps goes on beyond their sides: the tile there is found, or else painted. */
  function extension(shown, server) {
    const tiles = shown.filter(extendable);
    if (!tiles.length) return undefined;
    return async (direction, centre, told) => {
      const far = job => Math.hypot(job.context.camera.cx - centre.x, job.context.camera.cy - centre.y), parent = tiles.reduce((best, job) => far(job) < far(best) ? job : best);
      const beyond = neighbourView(parent, direction), [left, top, right, bottom] = bounds(parent.context), slack = .02 * Math.min(right - left, bottom - top);
      const related = (await api(`/v1/illustrations/jobs/${parent.id}/atlas`, {}, server)).jobs.filter(job => job.status === 'succeeded');
      let found = related.find(job => Math.hypot(job.context.camera.cx - beyond.cx, job.context.camera.cy - beyond.cy) < slack);
      found ??= (await neighbour(parent, direction, [...new Set([...tiles, ...related].map(job => job.id))], server, told)).job;
      if (!tiles.some(job => job.id === found.id)) tiles.push(found);
      return animatedTile(found, server);
    };
  }
  /** The same for a battlemap of the page's collection, when this window painted it. */
  async function extensionOf(frame, map) {
    const jobs = await page.history().catch(() => []), at = [frame.x0, frame.y0, frame.x0 + frame.width, frame.y0 + frame.height];
    const own = jobs.find(job => job.animated && extendable(job) && JSON.stringify(job.map) === JSON.stringify(map) && bounds(job.context).every((v, i) => Math.abs(v - at[i]) < .01 * frame.width));
    return own && extension([own], PAGE);
  }
  /** A battlemap that can move joins the page's collection. */
  async function collect(job, server) {
    if (!animate?.keep || !job.animated) return;
    try { const tile = await animatedTile(job, server), source = await asset(job.id, 'source.png', server); if (tile) await animate.keep({ ...tile, source, prompt: job.prompt }); }
    catch (error) { console.warn('Battlemap not added to the collection:', error); }
  }
  addEventListener('beforeunload', event => { if (page.busy()) event.preventDefault(); });
  async function poll() {
    if (!activeId || disposed) return;
    try {
      const job = await api(`/v1/illustrations/jobs/${activeId}`, {}, activeServer); follow(job);
      if (terminal.has(job.status)) {
        activeId = undefined; $('progress').hidden = true;
        try { if (job.status === 'succeeded') { await showResult(job, activeServer); void history().catch(() => {}); void collect(job, activeServer); } }
        finally { busy = false; sync(); }
        // A finished battlemap is shown alive at once, or when the closed window is opened again.
        if (job.status === 'succeeded' && animate && job.animated) { if (dialog.open) void animateJobs([job], activeServer); else unseen = true; }
        return;
      }
    } catch (error) { status(t('Connexion interrompue : {reason}\nLa génération continue sur le service ; reconnexion automatique…', { reason: known(error.message) }), true); }
    timer = setTimeout(poll, 1000);
  }
  async function generate() {
    dress(); await worn.done;
    if (!snapshot || busy) return;
    if (field('output').value === 'battlemap' && !battlemapAvailability(snapshot.context, +field('pixels').value, +field('cellMetres').value).eligible) return;
    busy = true; sync(); $('progress').hidden = false; $('progress').value = 0; status(t('Envoi de la capture…'));
    try {
      keepKey();
      const info = home() === PAGE ? {} : await connection();
      activeServer = home();
      if (field('mode').value !== 'cloud' && !info.localDependencies) throw Error(t('Dépendances de diffusion absentes. Depuis web/, lancez npm run illustration:setup, puis redémarrez le connecteur.'));
      const chosen = settings(), guides = {};
      for (const [kind, blob] of Object.entries(snapshot.guides || {})) guides[kind] = await dataUrl(blob);
      const job = await api('/v1/illustrations/jobs', { json: { version: 1, image: snapshot.image, layer: home() === PAGE ? snapshot.layer : undefined, guides, context: snapshot.context, battlemap: snapshot.battlemap, settings: chosen, engine: engine(), apiKey: field('apiKey').value.trim() } }, activeServer);
      const stored = { ...chosen, style: usage === 'illustration' ? field('style').value : usedStyles.illustration, service: field('service').value }; delete stored.instruction; delete stored.seed; delete stored.promptOverride; delete stored.negativePrompt; delete stored.layerImage;
      try { localStorage.setItem('magna-illustration-settings', JSON.stringify(stored)); } catch {}
      activeId = job.id; await poll();
    } catch (error) { busy = false; follow(); $('progress').hidden = true; status(error.message, true); sync(); }
  }
  const download = async (blob, name, fallbackUrl) => {
    try { const message = await saveIllustrationFile(blob, name, fallbackUrl); if (message) status(message); }
    catch (error) { status(t('Enregistrement impossible : {reason}', { reason: error.message }), true); }
  };
  // Seen from above at a battlemap's scale, a battlemap is what the window proposes until the person says otherwise.
  field('output').addEventListener('change', () => { outputChosen = true; });
  const openWindow = (output = !outputChosen && 'battlemap') => {
    delete button.dataset.state;
    if (!dialog.open) dialog.showModal();
    if (busy) return;
    if (unseen && metadata) { unseen = false; void animateJobs([metadata], resultServer); return; }
    void recapture().then(() => { if (output && snapshot && !field('output').querySelector(`[value="${output}"]`).disabled) { field('output').value = output; schedulePreview(); } });
    void offerCodex();
    if (home() === PAGE) void history().catch(() => {});
    // Without its connector a local model cannot start: the window opens on GPT Image, which needs only a key.
    else void connection().then(history).catch(() => { if (busy || field('mode').value === 'cloud') return; field('mode').value = 'cloud'; schedulePreview(); void history().catch(() => {}); });
  };
  button.onclick = () => openWindow();
  $('[data-animate]').onclick = () => metadata && void animateJobs([metadata], resultServer);
  $('[data-illustration-close]').onclick = () => dialog.close(); dialog.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); dialog.close(); } }); $('[data-recapture]').onclick = () => void recapture(); $('[data-generate]').onclick = () => void generate();
  $('[data-prompt-preview]').onclick = () => void previewPrompt();
  $('[data-prepare-battlemap]').onclick = async () => {
    if (busy || !prepareBattlemap) return;
    busy=true;sync();status(t('Cadrage de la vue 3D pour une battlemap…'));
    try {
      await prepareBattlemap({pixels:+field('pixels').value,cellMetres:+field('cellMetres').value});
      await recapture();
      if (snapshot) {
        const availability=battlemapAvailability(snapshot.context,+field('pixels').value,+field('cellMetres').value);
        if (availability.eligible) {field('output').value='battlemap';status(t('Vue 3D cadrée · Battlemap sélectionnée. Vous pouvez lancer la génération.'));}
        else status(t('Battlemap : {reason}',availability),true);
      }
    } catch(error) {status(error.message,true);}
    finally {busy=false;sync();void previewPrompt();}
  };
  async function openAtlas() {
    if (!metadata || !resultBlob) return;
    $('[data-atlas]').hidden = false; $('.illustration-preview').hidden = true; $('[data-compare]').hidden = true; $('[data-current-neighbours]').hidden = true;
    sync();
    await atlas.setRoot(metadata,await gridded(resultBlob,metadata),resultServer);
    $('[data-atlas-pane]').scrollIntoView({block:'nearest'});
  }
  $('[data-explore]').onclick = async () => {
    try {
      if ($('[data-atlas]').hidden) await openAtlas();
      else {
        const selected = atlas.current();
        if (selected && selected.job.id !== metadata?.id) {
          busy=true;sync();
          try { await showResult(selected.job,selected.server,true); } finally {busy=false;sync();}
        } else {
          $('[data-atlas]').hidden=true;$('.illustration-preview').hidden=false;$('[data-compare]').hidden=false;$('[data-current-neighbours]').hidden=false;
          sync();
        }
      }
    } catch(error) {status(error.message,true);}
  };
  for (const button of dialog.querySelectorAll('[data-current-move]')) button.onclick = async () => {
    if (busy) return;
    try { await openAtlas(); await atlas.move(button.dataset.currentMove); } catch(error) {status(error.message,true);}
  };
  $('[data-preview-guides]').onclick = async () => {
    if (!snapshot || busy) return;
    const source = snapshot, ticket = ++guideTicket;
    try {
      const guides = {};
      for (const [kind, blob] of Object.entries(source.guides || {})) guides[kind] = await dataUrl(blob);
      const result = await api('/v1/illustrations/guides', { method: 'POST', body: JSON.stringify({ version: 1, image: await dataUrl(source.image), guides, settings: settings() }) });
      if (disposed || ticket !== guideTicket || snapshot !== source) return;
      const container = $('[data-guide-previews]'); container.replaceChildren();
      for (const guide of result.guides) {
        const figure = document.createElement('figure'), img = document.createElement('img'), caption = document.createElement('figcaption');
        figure.style.cssText = 'margin:0;flex:1 1 120px'; img.src = guide.image; img.alt = known(guide.label); img.style.cssText = 'width:100%;max-height:180px;object-fit:contain;background:#111';
        caption.textContent = `${known(guide.label)} · ${guide.size.join(' × ')} px`; figure.append(img, caption); container.append(figure);
      }
      container.hidden = false;
    } catch (error) { status(error.message, true); }
  };
  $('[data-prompt-edit]').onclick = () => {
    const editor = $('[data-prompt-editor]'); editor.hidden = !editor.hidden; $('.illustration-prompt').hidden = !editor.hidden;
    sync();
    if (!editor.hidden) { editor.value = $('.illustration-prompt').textContent; editor.focus(); }
  };
  $('[data-prompt-editor]').oninput = event => {
    ++previewTicket; clearTimeout(previewTimer); promptDrafts.set(promptKey(), event.target.value);
    $('.illustration-prompt').textContent = event.target.value; sync();
  };
  $('[data-prompt-reset]').onclick = () => { promptDrafts.delete(promptKey()); sync(); void previewPrompt(); };
  for (const name of ['grid', 'cellMetres', 'gridColour', 'gridStrength']) field(name).addEventListener('input', () => { keepBattlemapChoices(gridChoices()); sync(); });
  field('style').addEventListener('input', () => { if (field('output').value === 'battlemap') keepBattlemapChoices({ style: field('style').value }); });
  for (const name of ['style', 'output', 'cellMetres', 'outputPixels', 'fidelity', 'instruction', 'mode', 'service', 'control', 'pixels', 'steps', 'standing']) field(name).addEventListener('input', schedulePreview);
  for (const name of tuningFields) field(name).addEventListener('input', () => {
    if (['edgeScale', 'edgeStart', 'edgeEnd', 'depthScale', 'depthStart', 'depthEnd'].includes(name)) field('controlPreset').value = 'custom';
    if (name === 'controlPreset' && controlPresets[field(name).value]) ['edgeScale', 'edgeStart', 'edgeEnd', 'depthScale', 'depthStart', 'depthEnd'].forEach((key, index) => field(key).value = String(controlPresets[field(name).value][index]));
    schedulePreview();
  });
  $('[data-cancel]').onclick = async () => { if (!activeId) return; try { await api(`/v1/illustrations/jobs/${activeId}/cancel`, { method: 'POST' }, activeServer); } catch (error) { status(error.message, true); } };
  /** Codex is proposed where the engine of this computer finds it; a choice kept from another day falls back on the key. */
  async function offerCodex() {
    const ready = await codexReady(engine()), option = field('provider').querySelector('[value=codex]');
    option.hidden = option.disabled = !ready;
    if (!ready && field('provider').value === 'codex' && !busy) { field('provider').value = 'openai'; field('provider').onchange(); }
    sync();
  }
  async function connection() {
    try {
      let info = await api('/status');
      if (info.service !== 'magna-illustration' || info.protocol !== 1) throw Error(t('Service incompatible : démarrez le connecteur de cette version de Magna Urbis.'));
      // A newer connector can run beside an older, still loaded local runtime.
      // Keep explicit custom addresses; only discover the adjacent default port.
      const configured = new URL(serviceUrl(field('service').value)), base = new URL(defaultService);
      if ((info.promptRevision || 0) < 6 && configured.hostname === base.hostname && ['8794','8795','8796'].includes(configured.port)) {
        for (const port of ['8796','8795']) {
          const candidate = new URL(defaultService); candidate.port = port;
          try {
            const updated = await api('/status', {}, candidate.origin);
            if (updated.service === 'magna-illustration' && updated.protocol === 1 && updated.promptRevision >= 6) {
              field('service').value = candidate.origin; info = updated; schedulePreview(); break;
            }
          } catch { /* Keep an older connector available for its existing features. */ }
        }
      }
      if (field('output').value === 'battlemap' && !info.outputs?.includes('battlemap')) throw Error(t('Mettez à jour et redémarrez le connecteur local pour générer une battlemap.'));
      if ((+field('cellMetres').value !== 1.5 || +field('outputPixels').value || +field('pixels').value > 2097152) && (info.promptRevision || 0) < 5) throw Error(t('Redémarrez le connecteur local pour charger les grilles et tailles configurables.'));
      $('[data-connection]').textContent = info.localDependencies ? t('Connecté · SDXL / FLUX.2 Klein (CUDA requis).') : t('Connecté · API disponible ; lancez npm run illustration:setup pour les modèles locaux.');
      return info;
    } catch (error) { $('[data-connection]').textContent = error.message; throw error; }
  }
  $('[data-connect]').onclick = () => void connection().then(history).catch(error => status(error.message, true));
  $('[data-source-download]').onclick = () => snapshot && download(snapshot.image, 'illustration-source.png');
  $('[data-download]').onclick = () => metadata && resultBlob && void Promise.resolve(gridded(resultBlob, metadata)).then(blob => download(blob, `illustration-${metadata.id}.png`));
  $('[data-artwork]').onclick = () => metadata && resultBlob && download(resultBlob, t('battlemap-{id}-sans-grille.png', metadata));
  $('[data-recipe]').onclick = () => metadata && download(new Blob([JSON.stringify(metadata, null, 2)], { type: 'application/json' }), `illustration-${metadata.id}.json`);
  $('[data-compare] input').oninput = event => { $('[data-result]').style.clipPath = `inset(0 0 0 ${event.target.value}%)`; };
  function keepKey() { if (home() === PAGE && field('provider').value === 'openai') saveKey(field('apiKey').value.trim(), field('rememberKey').checked); }
  const credentials = new Map(); let previousProvider = field('provider').value;
  function switchCredentialProvider(provider) {
    credentials.set(previousProvider, field('apiKey').value); previousProvider = provider;
    field('apiKey').value = credentials.get(previousProvider) || '';
  }
  field('mode').onchange = sync; field('provider').onchange = () => {
    switchCredentialProvider(field('provider').value);
    field('model').value = previousProvider === 'gemini' ? 'gemini-3.1-flash-image' : DEFAULT_MODEL;
    schedulePreview();
  };
  { const kept = savedKey(); if (previousProvider === 'openai') field('apiKey').value = kept.key; else credentials.set('openai', kept.key); field('rememberKey').checked = kept.remembered; }
  field('apiKey').onchange = field('rememberKey').onchange = keepKey;
  sync();
  /** After a change of the page's language. */
  const localise = () => { label(); texts(); atlas.localise(); sync(); };
  return { button, dialog, open: openWindow, extensionOf, localise, dispose() { disposed = true; watched.disconnect(); atlas.dispose(); clearTimeout(timer); clearTimeout(previewTimer); ++captureTicket; ++previewTicket; objectUrls.forEach(url => URL.revokeObjectURL(url)); dialog.remove(); button.remove(); } };
}
