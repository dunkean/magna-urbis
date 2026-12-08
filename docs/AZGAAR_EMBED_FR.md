# Aperçu de ville en iframe

`embed.html?preview=1` affiche une carte texturée : sol Satellite et ville de la Carte
peinte, toits complets, arbres, champs et vergers. L’iframe ne contient ni boutons, ni options,
ni aperçu flottant, ni messages destinés à l’hôte. Le zoom à la molette et le déplacement par glisser-déposer fonctionnent dans la carte. L’hôte utilise son
comportement d’aperçu habituel et ouvre le lien de ville séparé dans le studio. La démonstration
autonome conserve ses commandes de population et de tirage aléatoire en dehors de son iframe.

La recette physique, la graine et le plan sont partagés avec l’import de bourg par script.
La taille large par défaut correspond à toute l’étendue de l’import. Les routes FMG sont retracées
sur le terrain local en conservant leurs entrées sur la carte ; les rivières gardent leurs guides
d’entrée, de sortie et de confluence. Les plaines reçoivent un microrelief physique déterministe,
avec de faibles ondulations et buttes, qui s’atténue près du littoral mesuré. Une même graine avec
les mêmes options reproduit le même résultat.

Le premier affichage attend la carte texturée. Les produits de génération et l’image complète
sont mis en cache lorsque le stockage du navigateur est disponible. La réouverture peut les
réutiliser sans relancer la génération. L’ordre interne îlots puis bâtiments est conservé pour
les grandes villes, afin de garder la parité avec le studio.

## Intégration standard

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

## Exécution et validation

Une iframe FMG ordinaire utilise le WASM monothread. Magna Urbis fournit ses en-têtes d’isolation
via Cloudflare ; un autre hôte déjà isolé peut déléguer `cross-origin-isolated` pour utiliser Rayon.
L’intégration FMG standard n’ajoute ni politique d’hôte ni permission particulière à l’iframe.
Le workflow Cloudflare contrôle séparément les hôtes cross-origin isolés et ordinaires.

Pour une mesure native interne, `profile=local` utilise le moteur V2 existant, uniquement sur
la boucle locale. `threads=off` force le monothread dans un contrôle navigateur.

```sh
cd web
npm run build:v2
node scripts/v2_embed_check.mjs
```

Le contrôle sert le bundle construit sous un sous-chemin et une iframe passive sur une seconde
origine. Il vérifie la vue texturée automatique, l’absence de commandes, le cache, le
redimensionnement, l’arrêt des workers, les entrées invalides, le lien standard vers le studio
et les quatre versions du journal. Les rapports et captures vont dans `web/out/city-embed/`.
`MAGNA_TEST_GPU=0` sélectionne le rendu logiciel ; les contrôles matériels utilisent uniquement
la RTX 4090 via le pilote navigateur partagé.
