# Forêts et sols en V2 — diagnostic et proposition

29 décembre 2026 · Rendu web · Recommandations à valider

## Ce que voit le joueur

En reculant sur une pente boisée, on distingue encore des arbres de plusieurs pixels quand la silhouette du bois disparaît. La crête devient celle de la colline nue. Au retour, le bois entier semble pousser. Même au premier plan, beaucoup de feuillus ont une enveloppe ovoïde, les sapins un contour triangulaire et le sol reste très clair entre les troncs. Améliorer uniquement la texture des feuilles laisserait ces trois problèmes visibles.

### Contrôle reproductible

V2, Chrome sur RTX 3090, 1 440 × 900, rendu complet, détail Élevé, jour, saison 0,45. Région `noel-b`, culture `european-organic`, population 5 200, relief vallée, site en hauteur, étendue 4 km, un village. Orbite centrée en (3 230, 802), azimut 1,35 radian. Les deux cadrages changent le zoom et l'inclinaison. Sur Satellite, échelles 3,3 et 1,07, inclinaisons effectives 1,05 et 1,22 radian. Lecture de `layers.trees.instances` après stabilisation avec l'option Arbres 3D demandée.

| Style | Cadrage rapproché | Cadrage élargi |
| --- | ---: | ---: |
| Satellite | 12 055 | 0 |
| Satellite peint | 14 168 | 0 |
| Carte peinte | 4 208 | 0 |
| Parchemin | 8 961 | 0 |
| Gravure | 17 591 | 0 |
| Atlas et Topographique | 0 | 0 |
| Minimal, Cadastre et Plan bleu | 0 | non testé |

Ce sont des instances de la couche, qui peut aussi porter des marques de végétation. Les densités et les symboles varient selon le style. Zéro signifie que le fond de carte prend le relais. Avec Arbres 3D coupé, Satellite donne zéro aux deux cadrages. Les deux arrêts montrent une différence de représentation, sans mesurer la durée de la transition ni prouver les réglages du joueur. Sur le cadrage rapproché Satellite, 134 826 triangles et un compteur de réduction du budget à 923 invitent à répartir les ressources avant d'augmenter la portée.

## Pourquoi la proposition du joueur est bonne mais incomplète

- Dans `web/src/render/world/treesShader.ts`, les silhouettes physiques ont déjà trois maillages de 130, 36 et 6 triangles. Le dernier est orienté vers la caméra. Le shader reconstruit notamment un volume de cime sur ce support. Davantage de triangles sur la même enveloppe laisseraient une forme pleine. Extra enrichit le feuillage de près avec le même palier géométrique qu'Élevé.
- Dans `treesBlocks.ts`, un arbre type de 15 m sert à classer un bloc. Les parts de maillage intermédiaire et proche progressent sur 18–38 et 64–112 pixels CSS, avant les limites de budget. Dans `treesVisibility.ts`, la hauteur de l'œil, la distance à la cible et la portée décident aussi de la présence du peuplement entier. Une transition de 600 ms adoucit cette décision. La seule taille apparente ne suffit donc pas à conserver la forêt.
- `v2/machineView.ts` propose 600 m sur le palier capable et 200 m sinon. La préférence de base est désactivée. `v2/simple/shell.ts` peut activer les arbres à la première inclinaison sur machine capable si le choix n'est pas fixé. La qualité légère ne dessine pas les arbres modélisés. On ignore le parcours du joueur.
- La carte physique contient déjà une couleur, un relief pour l'éclairage et des masques. La normale donne du modelé à la surface. Pour découper le ciel ou masquer une partie du versant arrière, il faut du volume au-dessus du sol. Déplacer le maillage du terrain avec une hauteur d'arbre ferait monter les chemins, les maisons et l'eau là où les données débordent.

## Premier prototype proposé

1. **Une canopée distincte du terrain.** Dans les blocs visibles, conserver la hauteur du sommet, le taux de couverture, les trouées et une couleur moyenne par petit groupe. Réutiliser les racines stables, leur hauteur et les exclusions de `vegetation/rootCache.ts`, `treesBlocks.ts` et `treesLayer.ts`. Plus loin, échantillonner le champ forestier déterministe à basse résolution sans générer individuellement tous les arbres de la carte. Tester des cellules de 4 à 8 m dans les massifs denses. Conserver les plus hauts sujets lors de la réduction de résolution. Une moyenne simple aplatit les crêtes.
2. **Des bords lisibles.** Utiliser un maillage ajouré et irrégulier au cœur des massifs. Réserver les silhouettes individuelles à leur périphérie, aux clairières, crêtes, bosquets, vergers, berges et arbres isolés. Éviter la nappe continue sur les haies et les petits bouquets. Respecter les couloirs de routes, l'eau et les parcelles bâties même à basse résolution.
3. **Un passage continu.** Conserver la représentation précédente tant que la suivante charge. Répartir progressivement la couverture entre le fond, les groupes et les arbres, selon la taille apparente, avec deux seuils distincts pour l'aller et le retour. Ancrer le fondu sur le terrain. Éviter les variations de taille des troncs, les doubles cimes et les trous. Garder la vue verticale d'origine et le choix explicite de désactiver les arbres.
4. **De meilleurs arbres là où on en voit le contour.** Évaluer des silhouettes issues de plusieurs vues des mêmes modèles, avec profondeur et normales. Commencer par feuillus, conifères et arbres étalés. Près d'un chemin, donner aux sujets dominants un tronc qui se divise, des branches principales, des groupes de feuilles disjoints et des vides. Varier âge, port, largeur et couleur par groupe. Préserver la saison, la neige et la position d'une vue à l'autre. Mesurer le remplissage des pixels transparents et le poids des textures par famille avant de multiplier les angles et les essences.
5. **Ombres cohérentes.** Partager la direction solaire du terrain. Ombrer davantage la base et les creux des cimes, puis projeter l'ombre du groupe sur la pente avec la hauteur de canopée. Réserver les ombres détaillées aux arbres proches. Mélanger les contributions pour éviter de noircir deux fois le sol lors du passage des cimes peintes aux arbres debout. Tester au soleil rasant, à midi et en hiver.

Le prototype peut rester dans le rendu WebGL2 actuel. Les blocs et l'instanciation existent. Les vraies inconnues sont la construction du couvert en déplacement, le coût des pixels superposés et la qualité des silhouettes en rotation. Un atlas de végétation limité et chargé à la demande est préférable à une bibliothèque complète exigée au démarrage.

### Direction artistique

| Famille | Effort prioritaire |
| --- | --- |
| Satellite | Crêtes découpées, canopée ajourée, couronnes asymétriques, troncs ramifiés et ombres directionnelles. |
| Satellite peint | Partager la géométrie physique et conserver le lavis, les valeurs et la palette saisonnière du papier. |
| Carte peinte | Garder les beaux dessins existants. Séparer tronc, premier et second plans du feuillage sur quelques sujets proches. Grouper les masses colorées à distance avec une bordure de silhouettes. |
| Parchemin et Gravure | Préserver le trait et sa largeur à l'écran. Varier contours et densité de hachures, dessiner une frange de cimes sur les crêtes et une ombre à l'encre discrète. |
| Atlas, Topographique, Minimal, Cadastre et Plan bleu | Garder les conventions de carte et de plan. Améliorer les limites du bois, clairières, symboles et trames quand le thème les utilise. Protéger courbes, légendes, voies et limites de parcelle. |

## Prairies, pâtures, communs et marais

Dans `web/src/ui/forestOccupation.ts`, prairie, pâture, communs et marais correspondent aux classes 2, 3, 6 et 10. Les repères mesurés dans la région de contrôle sont (2 004, 33), (1 677, 33) et (1 017, 745) pour les trois premières classes. Ce sont des points de la grille, parfois sous des arbres. Aucun point de marais dans l'échantillon. Le diagnostic marais vient du code.

Le shader physique `ground/modules/occupation.glsl` module déjà les prairies sur 120 et 34 m, les communs sur 58 et 15 m, les marais sur 41, 13 et 2,1 m. La couche proche `world/groundCover.ts` ajoute du détail sur 24 m en Extra, avec des brins en grande partie communs, plus courts en pâture. La classe marais y force le paramètre d'humidité au maximum. La végétation de berge a son propre traitement. Entre les grandes taches et les brins, il manque une structure particulière à chaque sol.

| Sol | À lire depuis le versant | Au bord du chemin |
| --- | --- | --- |
| Prairie | Groupes d'herbes hautes ou couchées suivant humidité et vent, bandes de fauche limitées aux parcelles concernées. | Brins fins, épis, petites fleurs en plaques et feutre d'herbe sèche. |
| Pâture | Alternance de zones rases, refus plus hauts et terre usée. | Touffes basses, tiges sèches et poches de sol nu près des passages existants. |
| Communs | Remplacer le semis visible de points sur cellules de 3,8 m par des îlots irréguliers et des vides. Adapter au climat et à l'usage local. | Petits buissons ramifiés, ajoncs, bruyère ou végétation sèche, avec une ombre de contact. |
| Marais | Réutiliser les chenaux et nappes de la matière actuelle pour distinguer vase, eau et joncs. Accorder l'éclat au ciel et à l'angle de vue. | Touradons, tiges cassées, roseaux en bord de nappe et boue sombre. Garder l'eau libre. |

Produire des motifs cohérents à l'échelle de 1 à 20 m en réutilisant les masques de classe et d'humidité. La couleur, la rugosité, les normales et les petites géométries doivent suivre les mêmes îlots. Atténuer le motif sous le pixel et conserver les moyennes actuelles à grande distance. Tester d'abord dans les tuiles existantes. Pour les styles graphiques, traduire les mêmes îlots en touches, hachures ou réserves de papier. Rendre à terme le détail des sols indépendant du bouton Arbres 3D. Aucune modification des surfaces agricoles ni du calcul des populations.

## Ordre et critères de validation

- D'abord un aller-retour vallée → crête → lisière → village en Satellite Élevé, avec les ombres de groupe. Comparer les contours en mouvement et vérifier le retour à l'aplomb. Tester en parallèle les communs et une prairie dégagée, deux cas où la répétition est facile à juger.
- Ensuite les silhouettes proches des arbres isolés et des lisières, le marais sur une région humide vérifiée et les versions peintes et gravées. Réserver les détails coûteux à Extra. Le sous-bois reste secondaire.
- Mesurer sur deux classes de matériel la première image, le temps de préparation des blocs, les temps CPU et GPU médians et au 95e centile, les images au-delà de 33 ms, la mémoire et les changements de couverture. Comparer des parcours identiques à froid puis à chaud. Conserver le témoin aérien, tester la rotation, les routes et les rivières. Aucun gain de performance n'est supposé avant ce test.
