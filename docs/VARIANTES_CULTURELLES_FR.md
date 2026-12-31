# Dériver une culture pour une ville

## Dans l’éditeur Web V2

1. Sélectionnez une ville et ouvrez **Dériver une culture** sous le champ **Culture**. Ce parcours utilise le moteur Rust de V2, en WebAssembly ou en natif.
2. Choisissez la culture de départ. Chaque source laissée sur **Selon la culture de départ** reprend cette culture.
3. Choisissez les **Rues** pour définir le tracé. Sous **Sol des rues**, gardez le revêtement indiqué ou imposez **Terre battue** ou **Asphalte**. Ce choix seul ne modifie pas le plan. Les règles propres aux quartiers et aux zones restent prioritaires. Les chemins gardent leur sol naturel.
4. Réglez séparément les **Parcelles**, les **Maisons** et les **Monuments et utilitaires**. La dernière source concerne notamment les lieux de culte, marchés et moulins. Leur présence dépend encore du programme de la ville.
5. Gardez la palette actuelle, reprenez les couleurs culturelles ou choisissez une palette de toits et de murs. Les réglages de couleur plus locaux restent prioritaires. Pour personnaliser les nuances, utilisez ensuite **Couleurs**.
6. Pour créer un volume, cochez **Dessiner un pavillon de toiture**. Gardez le modèle pentagonal ou cliquez sur **Effacer le contour** puis dessinez les angles dans l’ordre sur la grille. Un second clic retire un sommet. Réglez la hauteur des murs et celle du toit. Une hauteur de toit nulle donne un toit plat.
7. Cliquez sur **Mettre en attente**. Vérifiez les paramètres dans l’inspecteur, puis reconstruisez la ville jusqu’aux maisons. La variante remplace les quatre sources générales. Elle garde les règles par zone, les choix explicites d’architecture et les réglages de maisons, étages compris. Ces choix peuvent primer sur la variante. Un nouveau tracé peut déplacer ou faire disparaître des parcelles et leurs bâtiments. Vous pouvez abandonner les changements en attente avant reconstruction.

Inclinez la vue pour voir les pavillons. Sur les maisons compatibles, le toit est remplacé par une terrasse portant le volume dessiné. Son grand axe suit le mur le plus long. L’emprise au sol, les étages habitables et la population restent inchangés. Pour retrouver les toits générés, décochez l’option puis reconstruisez.

Le projet conserve les choix appliqués sous forme de paramètres locaux. Pour réutiliser la proposition dans une autre ville, copiez le texte de **Copier ou coller une variante (JSON)** avant de changer de sélection. Une recette collée remplit les champs, puis attend votre validation.

```json
{
  "base": "bastide",
  "streets": "american-grid",
  "surface": "earth",
  "houses": "copper-bastide",
  "monuments": "roman-core",
  "palette": "preset:slate",
  "pavilion": {
    "contour": [[2, 2], [7, 2], [9, 5], [7, 8], [2, 8]],
    "height": 2.8,
    "rise": 1.6
  }
}
```

Ici, la ville garde le parcellaire de la bastide. Les rues suivent la grille américaine, avec un sol en terre battue. Le champ facultatif `surface` accepte `earth` ou `asphalt`. Supprimez-le pour retrouver le sol de la culture des rues. La palette ardoise et granit remplace les couleurs ordinaires des maisons de Copper Bastide. Supprimez `palette` pour garder la palette du lieu, ou choisissez `"culture"` pour demander les couleurs propres aux bâtiments.

## Pour les contributeurs

- [La recette Web](../web/src/v2/cultureVariant.ts) exige un identifiant `base` du catalogue urbain. Les quatre sources facultatives `streets`, `plots`, `houses` et `monuments` utilisent ce même catalogue. La palette facultative accepte `culture` ou un identifiant de [palette prédéfinie](../web/src/v2/buildingPalettes.ts). Les palettes locales dépendent du projet.
- Chaque source produit une entrée de poids 100 dans `layout.styleSheet`. En l’absence de consigne explicite, le profil d’architecture reste vide pour laisser le moteur lire les facettes. Les réglages avancés **Ville hybride** permettent ensuite de pondérer les sources et de les varier par zone.
- [Le calcul du revêtement](../web/src/render/roadPavement.ts) lit la culture dominante des rues. Pour choisir explicitement une surface dans le code, ajoutez l’identifiant de la culture dans `CULTURE_PAVEMENT` avec `earth` ou `asphalt`. Les cultures contribuées reprennent par défaut l’époque et le revêtement de leur base.
- [Le pavillon](../web/src/v2/culturePavilion.ts) est facultatif. Son contour contient de 3 à 12 couples d’entiers entre 1 et 9, dans l’ordre du pourtour, sans répéter le premier point. Le polygone doit être strictement convexe et couvrir au moins six cases de la grille de dix unités. Les murs mesurent de 1 à 6 m et le toit de 0 à 4 m. La même validation protège le collage de JSON et l’ouverture du projet.
- Le réglage `urban.local[clé].pavilion` est enregistré dans le projet. La projection des maisons de [rustUrban.ts](../web/src/v2/rustUrban.ts) repart des sites natifs. Elle ajoute dans `programme.massing` un second corps dont `base_m` est l’altitude relative de la terrasse. Modifier le pavillon invalide les silhouettes, sans modifier la demande de sites. [Les tests ciblés](../web/tests/v2/culturePavilion.test.ts) vérifient la géométrie des toits, la conservation de l’emprise, les exclusions et la relecture du projet binaire.
- Pour créer une entrée permanente du catalogue, partez de [Copper Bastide](../contributions/urban-cultures.json) et suivez le [guide de contribution](FIRST_CONTRIBUTION.md). Ce chemin permet aussi de réutiliser un kit de volumes et de distinguer les palettes `homes` et `special`.

## Limites du volume dessiné

Le pavillon vise les maisons d’habitation ou mixtes à un seul corps principal convexe. Les monuments, les cours intérieures, les formes spéciales et les logements à plusieurs ailes gardent leurs toits. Les retouches individuelles de maisons et les projets d’atelier restent prioritaires. Le corps porteur doit mesurer au moins 3 m dans chaque direction. Chaque arête dessinée doit mesurer au moins 60 cm après adaptation et le pavillon doit rester à 25 cm au moins du bord. Une maison incompatible est laissée intacte. Si aucune maison ne convient, le rapport du moteur le signale.

Le dessin ajoute un volume extérieur. Il ne crée ni pièce intérieure accessible, ni nouvel identifiant de culture global. Le choix du sol concerne les rues de la ville.
