# Planches et bâtiments monumentaux · pilote 11

[Ouvrir les planches](http://127.0.0.1:5303/v2.html?atelier=1&plans=1&planches=1&lang=fr) · [Ouvrir l’atelier](http://127.0.0.1:5303/v2.html?atelier=1&plans=1&lang=fr)

## Comparer

La grille contient toutes les fonctions en continu. La liste en haut à droite permet de sauter à une fonction. Le champ de recherche filtre les noms et identifiants. La culture et la richesse peuvent changer sans quitter la ligne affichée. Les associations étrangères à une culture sont disponibles dans **Toutes les fonctions**. Pour voir le répertoire local de MU, choisir **Usages locaux**.

Les cinq graines restent 631, 1763, 3251, 4789 et 7919. Les tirages manuels à graine fixée gardent leur numéro, y compris si deux bâtiments se ressemblent. La parcelle est celle conseillée pour la fonction et la culture. L'échelle de la caméra varie pour contenir tout le site.

**Extérieurs** génère les volumes sans distribuer toutes les chambres. Les ouvertures sont indicatives. Les sites sans murs utilisent directement la recette MU du terrain. **Coupe du RDC** calcule les vrais plans et leurs accès. Un clic sur une vignette ouvre l'atelier dans un nouvel onglet. Si le plan est refusé, la grille indique la cause et conserve l'enveloppe. Les arbres elfiques suivent les façades et disparaissent en coupe.

Valider ou refuser avec ✓ et ×. Cliquer à nouveau annule la décision. **Valider la ligne** conserve les refus et les commentaires. **Exporter les avis** regroupe les retours du pilote courant, enregistrés dans le navigateur par culture, richesse, fonction et graine. Les avis des pilotes précédents restent dans leur base locale d'origine. Une décision concerne le bâtiment, les deux vues partagent la même décision.

## Tirages

Les grands palais organisent les corps autour d'une salle d'audience. Les mausolées réservent le centre au tambour de la coupole. Les galeries de liaison, les pavillons saillants et les hauteurs dépendent de la composition. Les hautes couronnes ne créent pas d'étage inaccessible.

Une place forte peut s'étirer en deux enceintes décalées, avec un chemin de la rue vers la cour haute. Les tours de flanquement et la porte sont de vraies pièces. Chaque passage sur cour doit ouvrir sur une zone praticable. La présence d'un rempart ne valide pas à elle seule une liaison.

Sur les petites parcelles résidentielles, les ailes et pignons sont dimensionnés autour du corps portant l'escalier. Les usages agricoles, artisanaux et d'accueil disposent de leurs propres contraintes de cour et de dépendances.

## Reproduire les planches hors ligne

Dans `web`, avec le pilote disponible sur le port 5303 et un créneau GPU réservé, exécuter `node scripts/atelier_sheets_archive.mjs`. Le script utilise le moteur et la caméra du pilote, dans une seule page de capture. Les trois HTML autonomes dans `out/atelier/pilot-v4/sheets10` contiennent les vues extérieures à 55 % de richesse avec recherche locale. Les JSON voisins recensent les éventuels échecs. Les avis et l'édition demandent la version interactive.

Le contrôle `node scripts/atelier_sheets_check.mjs` visite les premières lignes, le milieu et la fin des trois listes, puis vérifie la coupe, les votes, le téléchargement des avis et la transmission d'une copie à l'atelier.

## Comparaison des tirages à 55 % de richesse

Chaque étage est décrit par la liste triée de ses corps. Pour chaque corps on retient son nombre de sommets, de trous et son éventuel usage de dépendance. Le nombre de signatures différentes sur cinq graines donne une indication des changements de structure. La mesure ignore les couleurs, les longueurs et les pentes. Elle peut confondre deux dispositions différentes de rectangles ou distinguer deux volumes qui se ressemblent beaucoup.

| Fonction | Europe organique | Médina | Elfique |
|---|---:|---:|---:|
| Habitation de 12 × 18 m | 4 | 5 | 5 |
| Cottage de 12 × 18 m | 3 | 3 | 4 |
| Palais | 4 | 3 | 5 |
| Mausolée | 3 | 4 | 3 |
| Château européen | 5 | 5 | 5 |
| Caravansérail | 3 | 4 | 5 |

Sur les 694 fonctions, le nombre de lignes où cette signature reste identique sur les cinq graines passe de 382 à 104 en Europe organique, de 387 à 119 en Médina et de 328 à 94 en elfique. Les fonctions partagent des familles de générateurs.

Le contrôle des intérieurs a porté sur 17 fonctions, les trois cultures et les cinq graines. Sur 255 tirages, 255 passent les contrôles d'accès, dont 38 avec un programme réduit. Les quinze écuries autonomes ont toutes une salle pour les chevaux avec un accès extérieur. Huit manquent encore de sellerie séparée. Dans un caravansérail, l'écurie reste une destination de service. La validation visuelle des pièces et des styles reste à faire. Les 10 410 vues extérieures ne constituent pas une validation des intérieurs.
