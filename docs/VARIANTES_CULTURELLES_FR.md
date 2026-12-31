# Dériver une culture pour une ville

## Dans l’éditeur Web V2

1. Sélectionnez une ville et ouvrez **Dériver une culture** sous le champ **Culture**. Ce parcours utilise le moteur Rust de V2, en WebAssembly ou en natif.
2. Choisissez la culture de départ. Chaque source laissée sur **Selon la culture de départ** reprend cette culture.
3. Choisissez les **Rues** pour définir le tracé. Sous **Sol des rues**, gardez le revêtement indiqué ou imposez **Terre battue** ou **Asphalte**. Ce choix seul ne modifie pas le plan. Les règles propres aux quartiers et aux zones restent prioritaires. Les chemins gardent leur sol naturel.
4. Réglez séparément les **Parcelles**, les **Maisons** et les **Monuments et utilitaires**. La dernière source concerne notamment les lieux de culte, marchés et moulins. Leur présence dépend encore du programme de la ville.
5. Gardez la palette actuelle, reprenez les couleurs culturelles ou choisissez une palette de toits et de murs. Les réglages de couleur plus locaux restent prioritaires. Pour personnaliser les nuances, utilisez ensuite **Couleurs**.
6. Cliquez sur **Mettre en attente**. Vérifiez les paramètres dans l’inspecteur, puis reconstruisez la ville. La variante remplace les quatre sources générales. Elle garde les règles par zone, les choix explicites d’architecture et les réglages de maisons, étages compris. Ces choix peuvent primer sur la variante. Un nouveau tracé peut déplacer ou faire disparaître des parcelles et leurs bâtiments. Vous pouvez abandonner les changements en attente avant reconstruction.

Le projet conserve les choix appliqués sous forme de paramètres locaux. Pour réutiliser la proposition dans une autre ville, copiez le texte de **Copier ou coller une variante (JSON)** avant de changer de sélection. Une recette collée remplit les champs, puis attend votre validation.

```json
{
  "base": "bastide",
  "streets": "american-grid",
  "surface": "earth",
  "houses": "copper-bastide",
  "monuments": "roman-core",
  "palette": "preset:slate"
}
```

Ici, la ville garde le parcellaire de la bastide. Les rues suivent la grille américaine, avec un sol en terre battue. Le champ facultatif `surface` accepte `earth` ou `asphalt`. Supprimez-le pour retrouver le sol de la culture des rues. La palette ardoise et granit remplace les couleurs ordinaires des maisons de Copper Bastide. Supprimez `palette` pour garder la palette du lieu, ou choisissez `"culture"` pour demander les couleurs propres aux bâtiments.

## Pour les contributeurs

- [La recette Web](../web/src/v2/cultureVariant.ts) exige un identifiant `base` du catalogue urbain. Les quatre sources facultatives `streets`, `plots`, `houses` et `monuments` utilisent ce même catalogue. La palette facultative accepte `culture` ou un identifiant de [palette prédéfinie](../web/src/v2/buildingPalettes.ts). Les palettes locales dépendent du projet.
- Chaque source produit une entrée de poids 100 dans `layout.styleSheet`. En l’absence de consigne explicite, le profil d’architecture reste vide pour laisser le moteur lire les facettes. Les réglages avancés **Ville hybride** permettent ensuite de pondérer les sources et de les varier par zone.
- [Le calcul du revêtement](../web/src/render/roadPavement.ts) lit la culture dominante des rues. Pour choisir explicitement une surface dans le code, ajoutez l’identifiant de la culture dans `CULTURE_PAVEMENT` avec `earth` ou `asphalt`. Les cultures contribuées reprennent par défaut l’époque et le revêtement de leur base.
- Pour créer une entrée permanente du catalogue, partez de [Copper Bastide](../contributions/urban-cultures.json) et suivez le [guide de contribution](FIRST_CONTRIBUTION.md). Ce chemin permet aussi de réutiliser un kit de volumes et de distinguer les palettes `homes` et `special`.

Cette première version compose les formes disponibles. Elle ne crée ni identifiant de culture global ni géométrie inédite. Le sol proposé concerne les rues de la ville. Les textures de terrain, les sols des cours et la création de nouveaux volumes sont des travaux distincts.
