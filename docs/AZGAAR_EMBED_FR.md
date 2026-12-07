# Aperçu de ville en iframe

La version V2 inclut `embed.html`. La carte 2D ajustée utilise les vraies rues, les remparts et
les emprises de bâtiments du générateur Rust de V2. Le redimensionnement redessine cette géométrie
à échelle uniforme. L’aperçu propose deux vues : le **plan en couleurs** instantané (terres, eau,
îlots, bâtiments, remparts et routes, sur un fond qui suit le climat et le biome de la ville) et la
**Carte peinte** détaillée, qui affiche le sol Satellite (en qualité Légère pour la rapidité)
surmonté de la ville de la Carte peinte, avec des toits en détail complet. La Carte peinte
remplace les anciennes vues satellite rapide et satellite peint. Le plan actuel reste visible
pendant la préparation de la carte peinte. L’architecture détaillée n’est pas générée dans
l’iframe : elle reste dans l’éditeur complet. Le lien **Ouvrir dans Magna Urbis** ouvre le studio
dans l’aspect Satellite complet, en qualité d’affichage élevée.

L’aperçu est en taille large par défaut, soit 70 % de la largeur d’un import complet pour un bourg ordinaire. Le plan coloré s’affiche sans calculer l’occupation du sol. La vue détaillée ajoute les champs, les vergers, les forêts et le couvert naturel. Un cadre marque les limites de la carte. Les routes FMG sont tracées en ocre et les sentiers en pointillés.

Le point d’accès public est `https://magna-urbis.org/embed.html` après publication.
Pour une mesure de performance native interne, démarrez le moteur V2 existant et ouvrez
`http://127.0.0.1:5174/embed.html?profile=local&preview=1&name=Brackenford&population=2500&seed=12340007&walls=1`.
Le profil local explicite n’est accepté que sur la boucle locale. L’aperçu web ordinaire utilise
le WASM du navigateur. Un aperçu isolé en cross-origin peut utiliser les threads WASM. Ajoutez
`threads=off` pour tester un seul thread. Les iframes FMG ordinaires utilisent l’exécution à un
seul thread. Rouvrir le même aperçu dans le navigateur réutilise sa géométrie vectorielle
compactée lorsque le stockage est disponible : il peut ainsi se redessiner à toute taille sans
relancer le moteur.

La page de test autonome héberge une petite iframe cross-origin avec des commandes externes de
population et de tirage aléatoire. Basculez entre le plan en couleurs et la carte peinte. À partir
de 20 000 habitants, le premier plan affiche les îlots plutôt que les bâtiments. La caméra est
enregistrée automatiquement une fois la navigation stabilisée.

### Langue et aperçu flottant

Transmettez la langue du document hôte dans l’URL de l’aperçu, y compris les balises régionales
comme `pt-BR` ou `zh-TW`. Sans préférence de l’hôte, l’aperçu utilise la langue prise en charge
préférée du navigateur. Le lien vers l’éditeur complet transmet la langue choisie.

L’adaptateur d’hôte facultatif active l’icône d’agrandissement dans le cadre. Il fait flotter
l’iframe existante au-dessus de l’hôte et la réancre sur un clic extérieur, sur Échap ou sur un
second clic sur l’icône. Conservez l’adaptateur avec les scripts de l’hôte et appelez sa fonction
de nettoyage lorsque vous retirez la boîte de dialogue du bourg.

```js
import { mountCityEmbedOverlay } from './city-embed-host.js';

const url = new URL(preview);
url.searchParams.set('lang', document.documentElement.lang);
iframe.src = url.href;
const disposeOverlay = mountCityEmbedOverlay(iframe);
```

### Options du bourg

Le bouton d’options (engrenage) du bandeau ouvre un petit panneau :

- **Culture** : « Automatique (nom de la culture) », le choix propre à l’importeur à partir de la base de noms FMG, du type de culture, du biome et du relief, puis les cultures de Magna Urbis en trois groupes : Fantasy (cultures de l’Outre-noir comprises), Médiéval et antique, Moderne et futuriste. La langue des toponymes reste celle de la source.

Un changement de culture régénère l’aperçu et affiche d’abord le plan en couleurs. Le lien « Ouvrir dans Magna Urbis » garde la même ville et la même étendue. L’iframe détermine les options à partir des sources suivantes, de la plus forte à la plus faible :

1. le choix qui vient d’être fait dans l’iframe (`muOptions=<objet JSON>` dans le fragment propre à l’iframe, `{}` pour les valeurs par défaut) ;
2. un champ facultatif `magnaUrbis` fourni par l’hôte dans la charge utile, par exemple `{ "culture": "hanseatic", "form": "spread-town", "size": "wide" }` ;
3. le stockage local de l’iframe, indexé par la graine du bourg (graine de la carte FMG et identifiant du bourg) ; un stockage partitionné ou bloqué est toléré ;
4. les valeurs par défaut.

La forme suit la population du bourg. Les choix explicites de taille ou de forme déjà enregistrés restent appliqués. L’adaptateur FMG proposé utilise les messages pour l’aperçu flottant et confie la persistance des options à Magna Urbis. Un autre hôte peut recevoir les changements après le message `magna-urbis:frame-state`.

| Direction | Message |
| --- | --- |
| iframe → hôte | `{ type: 'magna-urbis:burg-options', burg: <payload i>, options: { culture?, form?, size? } \| null }` (`null` : toutes les options reviennent à leur valeur par défaut) |
| hôte → iframe | `{ type: 'magna-urbis:burg-options-saved', burg, options }` une fois enregistré dans la carte |

L’iframe n’attend jamais l’accusé de réception et conserve sa copie locale ensuite. Un hôte qui enregistre les options les écrit dans la prochaine charge utile du bourg sous `magnaUrbis` (ou supprime le champ pour `null`), sans les modifier : l’iframe n’envoie que les valeurs non par défaut.


## Lien simple

```html
<iframe title="City map" src="https://magna-urbis.org/embed.html?preview=1&amp;name=Brackenford&amp;population=2500&amp;seed=12340007&amp;coast=0&amp;river=0&amp;walls=1" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" style="width:440px;height:320px;border:0"></iframe>
```

`preview=1` affiche la carte 2D de la ville et le lien **Ouvrir dans Magna Urbis**.
Sans `preview=1`, le même point d’accès ouvre V2 dans l’onglet courant. Le lien de l’iframe
ouvre V2 dans un nouvel onglet. Les deux transmettent les contraintes d’origine du bourg à
l’importeur de ville ordinaire. Le terrain complet peut modifier l’emplacement des rues et des
bâtiments.

Les paramètres de requête plats réutilisent l’importeur de ville Watabou existant :

- `name`, `population` (habitants), `size` (taille Watabou, utilisée seulement si la population manque), `seed`.
- `river`, `coast`, `walls`, `citadel`, `urban_castle`, `plaza`, `temple`, `shantytown`, `farms`, `hub`.
- `sea` : direction Watabou, 0 est, 0,5 nord, 1 ouest, 1,5 sud ; ramenée au côté de côte le plus proche.
- Contexte FMG supplémentaire : `capital`, `port`, `elevation` (mètres), `temperature` (moyenne
  annuelle en °C au bourg), `precipitation` (mm/an), `culture`, `cultureBase`, `cultureType`, `biomeId`, `biome`.

Les paramètres booléens acceptent `0`/`1` ou `false`/`true`. L’importeur partagé détermine les
champs qui influent sur la génération : actuellement `plaza` et `farms` sont lus mais n’imposent
aucune option de génération, `hub=1` demande quatre sorties régionales, et un angle de côte est
ramené à un côté cardinal. Les paramètres absents conservent les valeurs par défaut de
l’importeur. Ces liens décrivent des contraintes, pas un terrain, un littoral ou un cours d’eau
exacts.

## PR recommandée pour Azgaar : charge utile d’export dans le fragment

Envoyez l’objet `fmg-burg-v1` existant décrit dans [AZGAAR_IMPORT_FR.md](AZGAAR_IMPORT_FR.md),
directement à partir des données de bourg et de cellule de FMG. Aucune invite de console,
presse-papiers, export de carte complète, point d’accès POST ni accès au DOM cross-origin n’est
nécessaire. La charge utile d’une seule ville est assez petite pour un JSON ordinaire ;
l’adaptateur d’hôte n’utilise la messagerie que pour l’aperçu flottant.

```js
function magnaUrbisLinks(data) {
  // data is the fmg-burg-v1 object, with population already scaled to people.
  const link = new URL('https://magna-urbis.org/embed.html');
  link.hash = new URLSearchParams({ burg: JSON.stringify(data) }).toString();
  const preview = new URL(link);
  preview.searchParams.set('preview', '1');
  return { link: link.href, preview: preview.href };
}
```

Exemple d’objet :

```json
{
  "format": "fmg-burg-v1",
  "i": 12,
  "name": "Skarholm",
  "population": 5000,
  "mfcgSeed": "12340012",
  "capital": false,
  "port": true,
  "citadel": true,
  "walls": true,
  "plaza": true,
  "temple": false,
  "shanty": false,
  "type": "Naval",
  "elevation": 40,
  "temperature": 8,
  "precipitation": 900,
  "biome": { "id": 6, "name": "Temperate deciduous forest" },
  "river": false,
  "confluence": false,
  "coast": { "sea": 0.5, "water": "ocean" },
  "culture": { "name": "Norse", "base": "Nordic", "type": "Naval" }
}
```

Conservez la graine d’origine sous forme de texte : `burg.MFCG || mapSeed + String(burg.i).padStart(4, '0')`.
Pour les bourgs intérieurs, envoyez explicitement `coast: null` et `river: false`. Un `coast`
océanique peut porter `shore: { distance, points, km, unitKm }` : un arc échantillonné du rivage
océanique le plus proche, `km` la distance du bourg à ce rivage et `unitKm` les kilomètres d'une
unité d'échantillon (échelle et unité de distance de FMG). Le rivage est tracé à cette distance
réelle sur la carte effectivement générée ; un bourg qui n'est pas un port et dont le rivage se
trouve au-delà de cette carte est généré à l'intérieur des terres. Sans `km`, seul un port
(`port: true`) est côtier. Un `network` facultatif transmet la rivière, les routes et les sentiers
FMG proches dans les unités locales de l'échantillon de rivage (`river`, `roads`, `trails`). Les
exports récents ajoutent `unitKm` (les kilomètres d'une unité locale), `reachKm` et `rivers` :
toutes les rivières FMG à moins de `reachKm` du bourg (la plus grande carte que Magna Urbis
importe pour cette population), découpées à ce carré, chacune
`{ id, name, type, widthKm, discharge, points, source, joins }` avec `points` le tracé que dessine
FMG (ses méandres, 64 points au plus) en kilomètres à l'est et au sud du bourg, de l'amont vers
l'aval, `widthKm` la largeur dessinée par FMG près du bourg (à la confluence pour un affluent), et
`joins` l'identifiant FMG de la rivière qu'elle rejoint à son dernier point, et `town: true` sur la
rivière de la cellule du bourg. Les positions FMG n'ont que la précision d'un pixel de sa carte
(`unitKm`) : Magna Urbis s'en sert pour la topologie et l'orientation. La rivière de la ville garde
le tracé de FMG près du bourg mais longe la rive de la ville, du côté donné par FMG ; une rivière
qui la rejoint à environ une cellule FMG près (ou celle où elle se jette) garde l'angle de FMG et
la rencontre à côté de la ville ; les autres rivières sont écartées. Les largeurs sont physiques,
tirées de `discharge` (la largeur dessinée par FMG est cartographique), dans les rapports de FMG.
Les rivières portent leur nom et leur type FMG. Dès que la charge utile transmet des rivières, ou indique
que le bourg n'en a pas, le moteur de terrain n'ajoute aucune rivière, aucun ruisseau ni aucun lac. `landRoutes` transmet les routes terrestres et les sentiers FMG dans les
mêmes coordonnées kilométriques, y compris ceux qui contournent le bourg. L’aperçu les découpe à la
taille choisie et conserve leurs virages et leurs extrémités. Pour les charges
utiles riches, une URL Watabou `mfcg` facultative transmet les indications existantes de
taille, de routes et de fermes. Dans un adaptateur de générateur au sein de `Burgs`, obtenez-la
auprès de `createWatabouCityLinks`, **et non** de `getPreview`, qui bouclerait une fois Magna
Urbis devenu le fournisseur sélectionné. La charge utile du fragment l’emporte sur les champs plats.

Points d’intégration FMG sur la base de l’amont `2f7c7742`.

- `src/model/political/burgs-generator.ts` sélectionne le fournisseur `magna-urbis`. L’adaptateur
  échantillonne la géographie locale dans `src/model/political/magna-urbis/` à la demande de
  l’éditeur de bourgs. Les opérations en lot, dont le CSV, utilisent le lien allégé avec les
  données du bourg et de sa cellule.
- `src/controllers/political/burgs/burg-group-editor.ts` : ajouter le fournisseur au sélecteur d’aperçu.
- `src/controllers/political/burgs/burg-editor.ts` intègre déjà `preview` et ouvre `link`
  en externe. Pour le fournisseur Magna Urbis, laissez l’iframe gérer la navigation au pointeur
  et à la molette, et ajoutez `allow-popups allow-popups-to-escape-sandbox` aux permissions
  existantes du bac à sable afin que son lien vers l’éditeur puisse ouvrir le studio complet.
  Conservez l’action d’ouverture propre à l’éditeur FMG comme autre moyen d’atteindre le studio.
  Les liens de bourg personnalisés restent prioritaires.

Le fragment accepte au plus 65 536 caractères décodés. L’adaptateur envoie la charge utile
allégée si le relevé dépasse la limite. L’iframe signale les charges utiles invalides.

## WASM multithread

L’aperçu public tourne en monothread depuis une page FMG ordinaire. La même URL peut activer
Rayon automatiquement lorsque l’origine de l’iframe et la page hôte fournissent l’isolation
interorigine.

- Côté Magna Urbis, servir `Cross-Origin-Embedder-Policy: require-corp` sur `/embed.html` et les
  scripts de workers de même origine dans `/assets/`, et
  `Cross-Origin-Resource-Policy: cross-origin` sur `/embed.html`. La configuration des en-têtes
  demande un proxy HTTPS ou un hébergement compatible. GitHub Pages sert les fichiers actuels
  sans offrir de configuration d’en-têtes personnalisés.
- Côté FMG, servir `Cross-Origin-Opener-Policy: same-origin` et
  `Cross-Origin-Embedder-Policy: require-corp` sur la page hôte isolée. L’iframe Magna Urbis
  délègue `allow="cross-origin-isolated"`. Si la page impose une politique de permissions,
  inclure `Permissions-Policy: cross-origin-isolated=(self "https://magna-urbis.org")`.
- Dans une session navigateur neuve, vérifier dans l’iframe `crossOriginIsolated === true` et,
  après génération, `document.documentElement.dataset.wasmMode === 'threads'`. Vérifier les
  fournisseurs Watabou avant de modifier la COEP de la page FMG principale. Une politique
  globale peut bloquer les fournisseurs dont les réponses ne portent pas les en-têtes requis.

[Guide de l’isolation des iframes](https://web.dev/articles/coop-coep#isolation_in_iframes)

### Règles à appliquer devant GitHub Pages

Sur un proxy HTTPS qui sert `magna-urbis.org`, ajouter les deux règles suivantes aux
**réponses**. Cloudflare les appelle *Response Header Transform Rules*. Chaque règle utilise
l’action *Set static*. Pour Cloudflare, le DNS du domaine doit passer par son proxy.

| Expression de la règle | En-tête | Valeur |
| --- | --- | --- |
| `http.host eq "magna-urbis.org" and (http.request.uri.path eq "/embed.html" or (starts_with(http.request.uri.path, "/assets/") and ends_with(http.request.uri.path, ".js")))` | `Cross-Origin-Embedder-Policy` | `require-corp` |
| `http.host eq "magna-urbis.org" and http.request.uri.path eq "/embed.html"` | `Cross-Origin-Resource-Policy` | `cross-origin` |

Après activation, contrôler les en-têtes HTTPS de `/embed.html` et du worker de l’aperçu,
puis générer une ville depuis FMG ordinaire et depuis un hôte d’essai isolé. Le premier doit
rester utilisable en monothread. Le second doit afficher `crossOriginIsolated === true` et
`data-wasm-mode="threads"` dans l’iframe.

[Configurer les règles de réponse Cloudflare](https://developers.cloudflare.com/rules/transform/response-header-modification/create-dashboard/)

## Validation

```sh
cd web
npm run build:v2
node scripts/v2_embed_check.mjs
```

Le contrôle sert une version de production compressée sous un sous-chemin, avec une iframe de
taille FMG sur une seconde origine. Il enregistre les durées et les octets du premier plan et du
détail, et vérifie l’ordre des phases, la répétabilité, le redimensionnement, l’arrêt des workers,
les entrées invalides et la navigation vers le studio depuis l’iframe. Il vérifie aussi les quatre
sections du journal des modifications intégré. Définissez MAGNA_EMBED_TEST_PROFILE=local pour tester le
moteur natif sur la boucle locale. Par défaut, il exerce le WASM du navigateur. Les rapports et
captures d’écran sont écrits dans `web/out/city-embed/`. Définissez `MAGNA_EMBED_TEST_LATENCY_MS`
pour ajouter un délai de réponse HTTP. Ce sont des mesures locales. Les profils archivés de
génération WASM sont documentés dans [le précédent document de passation](HANDOFF_AZGAAR_EMBED_2026-11-19.md).
