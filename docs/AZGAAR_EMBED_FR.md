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

Le premier affichage utilise les formes du plan généré, mises en cache lorsque le stockage du
navigateur est disponible. Les îlots de réserve restent libres dans l’aperçu léger.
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

## Ouvrir un bourg à une étape de croissance

Dans les paramètres d’URL ou à la racine d’un objet `fmg-burg-v1`, ajouter `populationFrom` pour faire croître un noyau jusqu’à `population`. Pour demander plusieurs étapes sur le même terrain, fixer aussi `populationTarget` et conserver la graine, les autres paramètres et la géographie.

```text
embed.html?seed=12340007&name=Brackenford&cultureBase=English&coast=0&river=0&populationFrom=200&populationTarget=20000&population=15000
```

Le studio ouvre la ville à 15 000 habitants. La plage du curseur est de 200 à 20 000 habitants. L’iframe accepte ces mêmes champs avec `preview=1`. Une nouvelle ouverture depuis le lien régénère la ville. Pour conserver des éditions, rouvrir le projet sauvegardé. Voir [le contrat régional et les limites](HISTORIQUE_FMG_ET_EDITIONS_FR.md).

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

Une iframe FMG ordinaire utilise le WASM monothread. Le mode multithread exige un hôte isolé
en origine croisée qui délègue `cross-origin-isolated` à l’iframe et un déploiement qui fournit les
en-têtes nécessaires. Le workflow d’aperçu statique Cloudflare vérifie les hôtes isolés et ordinaires.
[Publication web et hébergement](WEB_PUBLICATION_FR.md)

Pour une mesure native interne, `profile=local` utilise le moteur V2 existant, uniquement sur
la boucle locale. `threads=off` force le monothread dans un contrôle navigateur.

```sh
cd web
npm run build:v2
node scripts/v2_embed_check.mjs
```

Le contrôle sert le bundle construit sous un sous-chemin et une iframe passive sur une seconde
origine. Il vérifie le premier affichage du plan léger, l’absence de commandes, le cache, le
redimensionnement, l’arrêt des workers, les entrées invalides, le lien standard vers le studio
et les quatre versions du journal. Les rapports et captures vont dans `web/out/city-embed/`.
`MAGNA_TEST_GPU=0` sélectionne le rendu logiciel ; les contrôles matériels utilisent uniquement
la RTX 4090 via le pilote navigateur partagé.
