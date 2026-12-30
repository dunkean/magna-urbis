# Plans nus · itération 5

[Ouvrir l’éditeur](http://127.0.0.1:5302/v2.html?atelier=1&plans=1&lang=fr) · [Voir les captures et récupérer les plans](http://127.0.0.1:5302/verification/index.html) · [Revenir au pilote 04](http://127.0.0.1:5301/v2.html?atelier=1&plans=1&lang=fr)

## Rejouer les extensions

Les exemples reconstituent le signalement à partir des côtés indiqués. Partir chaque fois du **Caravansérail**, graine **2**, **Nouveau plan nu**, RDC. Dessiner avec **Rectangle** et **Ajouter**. Les coordonnées sont en mètres dans le repère du plan.

- **Arrière gauche**. Tracer de (−17, −7) à (−11,5, −2), puis de (−29, −7) à (−17, 5). Suivre les portes du couloir d’origine au nouveau couloir en passant par le salon des voyageurs. Les deux chambres ouvrent sur le nouveau couloir. Cliquer sur **Relancer le tirage** et contrôler les pièces ainsi que les contours des deux rectangles.
- **À droite**. Tracer de (11,5, −2) à (21,5, 10). Le passage longe l’écurie puis tourne vers la cour. On peut gagner les deux chambres sans traverser l’écurie ni la sellerie.
- **Grande aile**. Tracer de (−23, −8) à (−11, 12). Les sols conservent leurs matériaux, y compris au dézoom. Sur les grands plans l’atelier répète un échantillon de chaque matériau.

## Règles et limites

Une pièce de service ne peut pas donner directement sur une chambre, même avec un deuxième accès. L’escalier de cave peut partir d’une circulation commune ou d’une pièce de travail et de service. Le parcours de service vers la cave n’autorise aucun raccourci vers d’autres pièces du RDC. Les grandes salles en bout de couloir peuvent devenir des dortoirs dans une aile d’hébergement.

Les fenêtres automatiques ont un plafond par pièce, toutes façades confondues. Une chambre ordinaire a au plus une fenêtre. La chambre de l’hôte peut en avoir deux à partir de 30 m². Les seuils de `rust/crates/interiors/src/window-limits.json` sont des choix de conception pour le rendu médiéval. Les fenêtres posées à la main et le mode **Plus** restent disponibles.

Le tirage rejoue jusqu’à douze ajouts distincts dont la somme couvre exactement l’agrandissement. Une forme fusionnée qui a perdu ses séparations est étudiée en bloc. **Relancer le tirage** essaie jusqu’à six graines successives en cas de refus. **Appliquer la graine** essaie uniquement la valeur demandée. Les niveaux verrouillés restent protégés.

Un point commun ne fournit aucune largeur pour une porte. Une annexe qui touche seulement par un angle peut donc rester indépendante. Une largeur insuffisante ou un escalier protégé peuvent aussi empêcher la liaison. Dans ce cas, examiner l’aperçu avant de modifier le tracé.

## Contrôles reproductibles

Dans `web`, utiliser le module WASM du pilote et exécuter `node scripts/atelier_pilot_interfaces.mjs`, puis le même script avec `--stairs` et avec `--reroll`. Pour les deux parcours navigateur, définir `V2_BASE=http://127.0.0.1:5302` et lancer séparément `node scripts/atelier_pilot_union_check.mjs` et `node scripts/atelier_pilot_check.mjs`. Le serveur du pilote se construit depuis la racine avec `pwsh -File web/scripts/atelier_pilot.ps1 -Port 5302 -Preview`.

La série de 1 109 modifications compte 981 solutions automatiques et 128 cas manuels. Les 96 ajouts de cave et 96 ajouts d’étage sont reliés. Les 160 tirages standard passent. Avec des murs de 90 cm et des cloisons de 50 cm, 101 graines passent et 59 sont refusées. Sur quatre plans verrouillés des obstacles préexistants subsistent. Le contrôle de marche ne relève aucun obstacle supplémentaire sur les plans acceptés.
