# Affichage, navigation et édition

Contre-vérification de l’audit statique de Claude Opus 5.6 (effort élevé) sur `f9fdcbe29`, le 30 décembre 2026. Chrome, WebGL 2, ANGLE D3D11, RTX 3090. Pilote local avec l’atelier actif.

## Ce qui a changé

| Hypothèse de l’audit | Vérification et décision |
| --- | --- |
| Préparation anticipée des styles | Le premier dessin des autres styles pouvait tomber entre deux gestes. Les styles inactifs attendent maintenant trois secondes après un mouvement de caméra. Leur préparation utilise les tranches de travail du compositeur sans demander un dessin de la carte. Le style courant reste prioritaire. L’effet dépend du cache des programmes. |
| Interface de l’atelier | Les noms, la grille et l’étage en transparence ne nécessitent que le plan. Les contrôles de coupe, la sélection de pièce et les modifications de géométrie conservent le chemin 3D. |
| Fondu à l’arrêt | Un chargement en attente prolonge le mélange des images conservées. Seuls le mouvement, une animation visible ou une invalidation réelle demandent une scène neuve. La préparation continue indépendamment. |
| Niveau régional | Lorsque le niveau précédent couvre encore la carte immobile, la fin de couverture du niveau suivant déclenche le dessin groupé. Les vues inclinées, le déplacement, l’export et le manque de mémoire gardent leurs propres règles. |
| Tirage d’un bâtiment | Le moteur pouvait enchaîner des essais pour une même parcelle. Il rend la main au navigateur entre deux essais après 12 ms de travail et vérifie l’annulation. Le nombre de candidats et leur ordre sont conservés. Une génération individuelle peut encore dépasser 12 ms. |
| Hauteur à la souris | Une seule prévisualisation est programmée par image. Au relâchement, l’édition utilise la dernière hauteur demandée, même si sa prévisualisation n’a pas encore été dessinée. |

## Mesures

### Atelier Ultra

Caravansérail de 42 pièces sur trois étages. Dix bascules de « Noms » dans un profil neuf, avec deux images entre les actions. Le plan est identique avant et après les clics dans les deux essais.

| Pour dix clics | Avant | Après |
| --- | ---: | ---: |
| Envois de tampon de sommets de 473 760 octets | 10 | 0 |
| Passes à la résolution de l’ombre Ultra (3 072 × 3 072) | 10 | 0 |
| Médiane du traitement synchrone par clic | 13,85 ms | 1,95 ms |

### Carte régionale

Satellite Ultra, carte procédurale continentale de 20 km, graine `dwes75`, ville de 900 habitants, fenêtre de 1 800 × 1 080. Six crans de molette, deux secondes de pause, six crans en sens inverse, deux secondes de pause. Deux allers-retours par vue. Un parcours par version avec profil neuf.

Nombre de dessins complets du compositeur entre la première image à l’échelle finale et la fin de chaque pause, additionnés pour le zoom et son retour. Le mélange seul des images conservées ne compte pas comme un dessin complet.

| Vue | Premier aller-retour avant → après | Second aller-retour avant → après |
| --- | ---: | ---: |
| Région | 13 → 9 | 2 → 2 |
| Ville verticale | 6 → 5 | 2 → 2 |
| Ville en orbite | 45 → 40 | 30 → 30 |

Le gain porte surtout sur la première présentation. Lors de la mise en place initiale de la vue régionale, on passe de 143 à 24 dessins complets en 9,57 s et 9,81 s respectivement. Ce résultat mesure le travail évité pendant l’attente. La carte ne devient pas disponible plus vite sur cette mesure. Aucun travail de couche n’est signalé en attente à la fin des douze pauses dans les deux versions. Le second parcours en orbite garde des dessins liés aux tuiles drapées et aux transitions. Les variations du cache et de l’ordonnancement empêchent d’attribuer un gain de fréquence d’affichage à chaque correctif.

### Savane

Sur la même scène de 4 km, le calcul hors ligne remplace les deux formes d’acacia et leurs projections. Les autres espèces conservent leurs générateurs. Les résolutions des textures et les maillages de rendu sont inchangés. La limitation de l’aplatissement des houppiers utilise le rayon propre de la plante, avant l’élargissement du niveau de détail lointain. Les acacias d’autres climats utilisent aussi ces deux modèles. Le choix de buissons de berge et de haie est propre à la savane.

## Points encore ouverts

- Le survol du plan passe déjà par une animation programmée à la prochaine image. La peinture complète du canevas reste possible. Isoler les indications de survol pourrait aider les plans complexes.
- Après une modification de bâtiment, la projection relit la ville. La sélection, les adresses et les références partagées demandent une validation avant de limiter ce travail à une parcelle.
- L’index de collision de marche est construit de façon synchrone puis réutilisé pour la scène et le relief courants. Le parcours de zoom ne mesure pas ce premier coût. Un index incomplet risquerait de laisser franchir des murs.

Les trois derniers cas restent des hypothèses de coût. Les mesures ne portent ni sur les autres cartes graphiques, ni sur une édition de grande ville, ni sur la carte neuronale de 14 km.
