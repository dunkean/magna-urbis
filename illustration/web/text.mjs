/**
 * The words of the window. The French sentences are the source: a host that brings no `translate` shows them as they are.
 * Sentences shown at once go through `t`; those shown later are marked by `msg`; the HTML of the window is read by `bindTexts`.
 */
let language = { translate: source => source, locale: () => 'fr-FR' };
export const speak = host => { language = host; };

/** Marks a sentence translated where it is shown. */
export const msg = source => source;
/** The sentence in the language of the page, its `{names}` replaced by `values`. */
export const t = (source, values = {}) => language.translate(source).replace(/\{(\w+)\}/g, (name, key) => String(values[key] ?? name));
export const number = (value, digits = 1) => value.toLocaleString(language.locale(), { maximumFractionDigits: digits });
export const dateTime = seconds => new Date(seconds * 1000).toLocaleString(language.locale());

/** Symbols and codes alone read the same everywhere; a number and its unit do not (right-to-left pages). */
const speaks = text => /\p{L}{3}|\d \p{L}{2}/u.test(text);
/** Translates the French HTML of `root` and returns the function that does it again after a change of language. */
export function bindTexts(root) {
  const writes = [], walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode, [, before, source, after] = /^(\s*)([^]*?)(\s*)$/.exec(node.data);
    if (speaks(source)) writes.push(() => { node.data = before + t(source) + after; });
  }
  for (const element of [root, ...root.querySelectorAll('*')]) for (const name of ['aria-label', 'title', 'placeholder', 'alt', 'label']) {
    const source = element.getAttribute(name);
    if (source && speaks(source)) writes.push(() => element.setAttribute(name, t(source)));
  }
  const refresh = () => writes.forEach(write => write());
  refresh();
  return refresh;
}

/** What prompt.mjs and the Python service say in French, with their own values in the sentence. */
const SPOKEN = [
  msg('Battlemap indisponible : {reason}'), msg('Le prompt personnalisé ne peut pas être vide.'), msg('Le prompt personnalisé est limité à {limit} caractères pour ce moteur.'),
  msg('En attente…'), msg('Préparation des guides…'), msg('Génération chez le fournisseur…'), msg('Réutilisation du modèle déjà en mémoire…'), msg('Chargement des modèles (première utilisation : téléchargement des poids)…'),
  msg('Encodage du prompt SDXL complet…'), msg('Encodage des prompts positif et négatif FLUX…'), msg('Génération de l’illustration…'), msg('FLUX : génération avec les références sélectionnées…'), msg('Génération {step}/{steps}'),
  msg('Illustration terminée.'), msg('Annulé. Une requête API déjà transmise peut rester facturée.'), msg('Le service a été arrêté pendant ce travail.'), msg('Mémoire GPU insuffisante. Réduisez la résolution ou libérez les modèles de terrain.'),
  msg('La file est pleine. Attendez ou annulez un travail.'), msg('Les moteurs locaux nécessitent actuellement CUDA. Utilisez le mode API sur cette machine.'),
  msg('Renseignez votre clé API personnelle ou configurez-la dans l’environnement du service.'), msg('Clé API refusée (HTTP {status}).'), msg('Accès au modèle refusé (HTTP {status}).'), msg('Quota ou limite de débit atteint (HTTP {status}).'),
  msg('Requête refusée par le fournisseur (HTTP {status}).'), msg('Erreur du fournisseur (HTTP {status}).'), msg('Le fournisseur n’a renvoyé aucune image.'), msg('Gemini n’a renvoyé aucune image (requête filtrée ou réponse sans image).'),
  msg('Le fournisseur a modifié le format de la battlemap. Relancez avec un format proche de la capture.'), msg('Recadrez la capture à un ratio inférieur ou égal à 4:1.'), msg('OpenAI accepte au maximum un ratio 3:1. Réduisez la largeur de la vue avant de la capturer.'),
  msg('Le début du contrôle doit précéder sa fin.'), msg('{name} doit être compris entre {low} et {high}.'), msg('Réglage {name} invalide.'), msg('Un mot du prompt dépasse la capacité du texte SDXL ; séparez-le par des espaces.'),
  msg('Capture'), msg('Contours'), msg('Profondeur'), msg('Capture · transformation {value}'), msg('Contours · poids {value}'), msg('Profondeur · poids {value}'),
].map(source => {
  const parts = source.split(/\{(\w+)\}/), names = parts.filter((_, index) => index % 2);
  return { source, names, pattern: new RegExp(`^${parts.map((part, index) => index % 2 ? '(.+?)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('')}$`, 's') };
});
/** One of those sentences in the language of the page; any other text unchanged. */
export function known(text) {
  for (const { source, names, pattern } of SPOKEN) {
    const found = pattern.exec(text);
    if (found) return t(source, Object.fromEntries(names.map((name, index) => [name, found[index + 1]])));
  }
  return text;
}
