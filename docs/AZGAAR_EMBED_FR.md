# Aperçu de ville en iframe

`embed.html?preview=1` affiche un plan léger aux couleurs de la Carte peinte sur le fond du biome.
L’affichage s’arrête au premier aperçu, sans terrain texturé, arbres, champs, vergers ni matériaux détaillés des toits.
L’iframe ne contient ni boutons, ni options,
ni aperçu flottant, ni messages destinés à l’hôte. Le zoom à la molette et le déplacement par glisser-déposer fonctionnent dans la carte. L’hôte utilise son
comportement d’aperçu habituel et ouvre le lien de ville séparé dans le studio. La démonstration
autonome conserve ses commandes de population et de tirage aléatoire en dehors de son iframe.

La recette physique, la graine et le plan sont partagés avec l’import de bourg par script.
La taille large par défaut correspond à toute l’étendue de l’import. Les routes FMG sont retracées
sur le terrain local en conservant leurs entrées sur la carte ; les rivières gardent leurs guides
d’entrée, de sortie et de confluence. Les plaines reçoivent un microrelief physique déterministe,
avec de faibles ondulations et buttes, qui s’atténue près du littoral mesuré. Une même graine avec
les mêmes options reproduit le même résultat.

Le terrain apparaît en premier. Dès que le moteur a découpé les quartiers, il envoie les rues et
les contours des îlots sans attendre les contrôles d’accès, de capacité et de fortification.
Ce premier tracé peut évoluer si le moteur reprend un quartier ou ajuste une enceinte.
Seul le résultat terminé est mis en cache lorsque le stockage du navigateur est disponible.
Les îlots de réserve restent libres dans l’aperçu terminé.
La réouverture, le zoom et le déplacement réutilisent ces formes sans
relancer la génération ni demander une carte détaillée. À partir de 20 000 habitants, l’aperçu montre
les premiers îlots ; le studio reprend les bâtiments sur ces mêmes îlots. La résolution physique,
l’érosion et les paramètres du plan restent identiques à ceux de l’import.

La région conserve le bourg FMG et sa population, avec les destinations rurales habituelles (fermes, moulins, auberges et autres établissements isolés selon le terrain). Le planificateur utilise la même graine et les mêmes destinations dans l’aperçu et le studio, afin de garder les accès et le plan de ville identiques. Le studio ajoute les usages du sol, les fermes et leurs éventuels regroupements en petits hameaux ; l’aperçu léger ne les dessine pas. Une réouverture avec les mêmes données et la même version du moteur reproduit la même région, même sans cache.

## Intégration standard

Le fichier de réglage actif est [`fmgCultureMapping.json`](../web/src/v2/externalCity/fmgCultureMapping.json).
`profiles` définit directement les cultures principales de chaque famille, ses variantes rares et leurs conditions. `selection.rareChance` limite la probabilité totale des variantes à 10 % par défaut ; un type `Naval` ne rend pas Venetian majoritaire.
Le [guide de réglage avec exemples JSON](FMG_CULTURE_MAPPING_FR.md) décrit les poids, les profils fantasy, les conditions, les données manquantes et l’application des modifications.
`cultureNames` et `baseAliases` reconnaissent les familles ; `biomes` permet la conversion du climat ; `density` règle séparément la densité.
Un choix explicite de culture MU reste prioritaire. Reconstruire après modification du JSON : ses règles s’appliquent ensemble à l’import par script et à l’iframe.

```html
<iframe title="City map" src="https://magna-urbis.org/embed.html?preview=1&amp;name=Brackenford&amp;population=2500&amp;seed=12340007&amp;coast=0&amp;river=0&amp;walls=1" sandbox="allow-scripts allow-same-origin" style="width:440px;height:320px;border:0"></iframe>
```

La langue de l’hôte passe explicitement par `lang=fr`, `lang=pt-BR`, etc. Sinon, l’aperçu choisit
une langue prise en charge par le navigateur. Sans `preview=1`, le point d’accès redirige vers
le studio complet avec la même charge utile. La culture et les commandes d’édition restent
dans ce studio.

Les paramètres simples acceptent les champs Watabou existants : `name`, `population` (habitants),
`size`, `seed`, `river`, `coast`, `walls`, `citadel`, `urban_castle`, `plaza`, `temple`, `shantytown`,
`farms`, `hub` et `sea`. Le contexte FMG facultatif comprend `capital`, `port`, `elevation` (mètres),
`temperature` (°C), `precipitation` (mm/an), `culture`, `cultureBase`, `cultureType`, `biomeId` et
`biome`. Les booléens acceptent `0`/`1` et `false`/`true`. Pour transmettre une géographie mesurée,
utilisez plutôt la charge utile ci-dessous.

## Charge utile géographique

Envoyez le JSON `fmg-burg-v1` du script d’export dans le fragment de l’URL. Les coordonnées de
`network.rivers` et `network.landRoutes` sont en kilomètres à l’est et au sud du bourg. Leurs
échantillons `local` facultatifs conservent les directions proches de la ville lorsque la carte
mondiale est grossière. Les rivières acceptent `town`, `joins`, `source`, leurs largeurs et noms.
Le littoral transmet sa direction, ses échantillons, sa distance et son échelle. Le
[guide d’import](archive/studies/AZGAAR_IMPORT_FR.md) décrit le format source.

```js
function magnaUrbisLinks(data) {
  const link = new URL('https://magna-urbis.org/embed.html');
  link.searchParams.set('lang', document.documentElement.lang);
  link.hash = new URLSearchParams({ burg: JSON.stringify(data) }).toString();
  const preview = new URL(link);
  preview.searchParams.set('preview', '1');
  return { link: link.href, preview: preview.href };
}
```

L’adaptateur FMG reste dans `src/model/political/magna-urbis/`, avec une seule entrée de fournisseur
dans `Burgs.getPreview`. Ses indications Watabou viennent de `createWatabouCityLinks`, sans
récursion. L’éditeur de bourgs standard est inchangé. Les liens personnalisés restent prioritaires.
Aucune console, aucun presse-papiers, export complet, accès au DOM cross-origin ou contrôleur
d’hôte n’est nécessaire.

La charge utile décodée est limitée à 65 536 caractères. Si les mesures dépassent cette limite,
le fournisseur conserve les métadonnées du bourg et de sa cellule sans le relevé. Un objet
`magnaUrbis` facultatif peut préciser `culture`, `form` ou `size` par programme. L’iframe suit
cette charge explicite ; aucune préférence cachée du navigateur ne la remplace. Une entrée
invalide affiche une erreur.

Sous 20 000 habitants, le champ facultatif `group` choisit un plan spécialisé. `fort` génère des
cours fortifiées reliées par des voies intérieures et des casernes. Le plan dépend de la graine,
du site, de la population et de la culture. `monastery` réserve un ensemble monastique central.
`caravanserai` sélectionne un complexe isolé sous 40 habitants, puis un village caravanier à partir
de 40. `trading_post` sélectionne un hameau de débarcadère pour un port et un village de marché
dans les autres cas. Le studio permet aussi de choisir un village autour d’un relais ou d’attribuer
un rôle de garnison à un quartier de ville.

## Exécution et validation

Sur Chromium de bureau à partir de la version 137, le premier affichage peut recharger une fois
l’iframe pour activer le WASM multithread avec `Document-Isolation-Policy`. Un hôte déjà isolé
peut aussi déléguer `cross-origin-isolated` à l’iframe. Sans isolation, le WASM monothread
transmet lui aussi les premières rues pendant le calcul.
[Publication web et hébergement](WEB_PUBLICATION_FR.md)

Pour éviter le coût du démarrage à chaque sélection, conserver la même iframe. On peut
l’ouvrir avec `embed.html?preview=1` dès l’ouverture de l’éditeur de bourgs, sans données de
ville. La sélection fixe ensuite uniquement le fragment `#burg=…` de son URL. Garder la même
langue et les mêmes paramètres de recherche pour éviter une nouvelle navigation.

```js
const preview = new URL('https://magna-urbis.org/embed.html?preview=1');
iframe.src = preview.href;
function showBurg(data) {
  preview.hash = new URLSearchParams({ burg: JSON.stringify(data) }).toString();
  iframe.src = preview.href;
}
```

L’iframe compile le moteur multithread complet pendant le téléchargement et le partage avec
les workers. Pour comparer avec le découpage précédent, `engine=split` demande les deux fichiers
lorsqu’ils existent. Avec ce découpage, plusieurs workers peuvent attendre le second fichier.

Sur ordinateur, dans une iframe isolée avec au moins huit processeurs logiques, l’ouverture
à vide prépare aussi le calcul du terrain, des routes et des rues à partir d’un petit exemple
interne. Aucun dessin de cet exemple n’est affiché ni mis en cache. Une sélection immédiate
interrompt cette préparation. Un lien contenant déjà un bourg lance directement son calcul.
Les workers s’arrêtent après deux minutes d’inactivité.

Pour un aperçu compact à partir de 1 000 habitants, avec au moins six threads WASM,
le moteur peut estimer la capacité de logement des quartiers pendant le calcul du terrain.
Il simule des quartiers de référence à plusieurs densités. Le relevé du site reste obligatoire.
Si le relief change la clé de calcul d’un quartier de référence, le moteur refait la simulation
correspondante. Les liens de croissance et les reprises de plan conservent leur parcours habituel.

Pour une mesure native interne, `profile=local` utilise le moteur V2 existant, uniquement sur
la boucle locale. `threads=off` force le monothread dans un contrôle navigateur.

```sh
cd web
npm run build:v2
node scripts/v2_embed_check.mjs
node scripts/v2_embed_check.mjs --town
```

Le contrôle sert le bundle construit sous un sous-chemin et une iframe passive sur une seconde
origine. Il vérifie le premier affichage du plan léger, l’absence de commandes, le cache, le
redimensionnement, l’arrêt des workers, les entrées invalides, le lien standard vers le studio
et les quatre versions du journal. Les rapports et captures vont dans `web/out/city-embed/`.
`MAGNA_TEST_GPU=0` sélectionne le rendu logiciel. Le pilote partagé vérifie la RTX 3090 ou 4090.
Le champ `hostToTownMs` mesure le délai depuis l’affectation du lien par l’hôte jusqu’au premier
plan affiché, rechargement éventuel compris. `firstStep` identifie le dessin réellement présenté.
`completeMs` part de la navigation du dernier document ou du changement de bourg. Le fond de
terrain seul ne compte jamais comme un aperçu de ville.

Par défaut, le premier bourg compte 300 habitants. Avec `--town`, le contrôle ouvre directement
Brackenford, 2 500 habitants avec enceinte, dans un profil Chrome neuf. Dans le rapport,
`cold.streetsMs` mesure la phase urbaine entre le fond régional et le premier tracé.
`cold.layoutMs` comprend cette phase et la suite du calcul du plan. Ces temps se recouvrent.
`cold.capacitySubmittedMs` indique le moment où le worker lance les simulations, en millisecondes
depuis le début du traitement de la demande.

## Mesures du 1er janvier 2027

Même ville fortifiée et même protocole local que ci-dessous. Les deux versions ont été
alternées sur la machine au repos, trois profils Chrome neufs par version, huit threads WASM.
La version précédente a été remesurée pour tenir compte de la charge de la machine.

| Médiane | Avant (`947379e3e`) | Préparation en parallèle |
| --- | ---: | ---: |
| Ouverture directe jusqu’aux premières rues | 2,55 s | 2,49 s |
| Terrain, avec l’attente du moteur | 721 ms | 998 ms |
| Placement et réseau régional | 270 ms | 285 ms |
| Du fond régional au premier tracé | 980 ms | 617 ms |
| Calcul du plan urbain, premier tracé inclus | 2,23 s | 1,81 s |

L’ouverture directe prend entre 2,43 et 2,53 s avec la préparation. Le seuil de 2 s
reste à atteindre. Les simulations de capacité commencent plus tôt, ce qui allonge la phase
terrain. Le gain net médian est de 62 ms. La géométrie finale, les couches, le cadrage
et le nombre de bâtiments (573) sont identiques dans les six essais.

En fournissant deux routes dans le réseau FMG, sur six profils par version, la médiane
du premier tracé passe de 2,43 à 2,46 s. Le calcul du plan passe de 1,90 à 1,62 s.
La dispersion entre essais dépasse l’écart de 25 ms sur le premier tracé. Aucun gain
à l’ouverture n’est établi sur ce cas. Le plan final conserve les mêmes coordonnées
et 564 bâtiments.

Sur deux autres profils avec l’iframe ouverte à vide 2,8 s en avance, les premières rues
apparaissent en 1,52 et 1,67 s après sélection. Le bourg suivant prend 982 et 986 ms.
Le retour à la première ville en cache prend 53 ms dans les deux cas.

## Mesures du 31 décembre 2026

Mesure locale du premier plan de rues dans une iframe 440 × 320, sur Chrome avec une RTX 3090.
Les fichiers de production sont servis en gzip sur la boucle locale. Le chronomètre part du
changement d’URL par la page hôte. Il inclut le rechargement éventuel pour l’isolation.
Le temps de transfert sur Internet s’ajoute selon la connexion. Le moteur multithread complet
représente environ 7,8 Mo compressés sur cette version.

Pour 2 500 habitants avec enceinte, graine `12340007`, les médianes de trois profils neufs
sont les suivantes. Le bourg suivant a la graine `12340008`. La réouverture reprend le premier.

| Action | Version web 0.3.33 | Aperçu optimisé |
| --- | ---: | ---: |
| Ouvrir directement la première ville | 4,13 s | 2,91 s |
| Sélectionner une autre ville dans la même iframe | 1,42 s | 1,06 s |
| Revenir à la première ville en cache | 67 ms | 67 ms |

En ouvrant l’iframe vide 2,8 s avant la sélection, la première ville apparaît en 1,70 s
après sélection (1,66 à 1,70 s). Cette préparation prend du temps et ne réduit pas le délai
d’un lien ouvert directement. Sur un village de 300 habitants, un essai donne 1,10 s avec
préparation et 2,13 s en ouverture directe. Le seuil de 2 s reste à atteindre à froid.
Ces chiffres concernent le premier tracé. Les maisons arrivent ensuite.
