# Atelier des bâtiments · pilote 07

[Ouvrir le pilote](http://127.0.0.1:5303/v2.html?atelier=1&plans=1&lang=fr) · [Comparer les plans et les télécharger](http://127.0.0.1:5303/verification/index.html) · [Ouvrir la V6 dans un autre onglet](http://127.0.0.1:5303/previous/v2.html?atelier=1&plans=1&lang=fr)

## Essai rapide

1. Dans **Générateur**, choisir une fonction, une architecture et la variante automatique. Cliquer sur la taille de parcelle pour régler la richesse et la graine.
2. Essayer une maison hanséatique sur 12 × 18 m avec la graine 1. Comparer 20 % et 85 %, puis une médina à 85 %. **Générer le bâtiment** refait les volumes. **Garder les volumes** applique les nouveaux paramètres aux contours actuels.
3. **Relancer le tirage** réorganise les plans libres à géométrie constante. **Autre bâtiment** renouvelle aussi la géométrie. Les deux opérations entrent dans le journal d’annulation. Les huit cas de comparaison restent disponibles comme références.
4. **Bibliothèque → Nouveau · vide** permet de dessiner directement. **Importer** ouvre également les anciens fichiers .mub.json.
5. Pour reprendre une étude, ouvrir **Générateur → Modèles → Études historiques**. Les dessins de Chambord, Édimbourg, du Mont-Saint-Michel et du Taj Mahal proviennent des essais manuels précédents. Ce sont des esquisses éditables.
6. Renommer une copie et choisir **Bibliothèque → Ajouter aux modèles de cette culture** ou **de toutes les cultures**. Pour la même fonction, la liste des variantes propose ensuite **Collection · tirage** et **Procédural + collection**. La parcelle doit contenir le modèle entier. Les modèles restent dans le stockage local de cette origine. Enregistrer un fichier pour les transporter.

## Moteur

La parcelle et la fonction sont les entrées. Le générateur utilise les formes MU, leurs variantes explicites et leurs tours. En automatique, il échantillonne aussi des bâtiments de rue et de cour, des ailes de longueur variable, des services isolés et des retraits d’étage. Les profils culturels pondèrent la mitoyenneté, la cour, la vie collective et le toit. La richesse intervient dans la taille occupée, les étages, les services et le choix des usages secondaires. Ces préférences restent des hypothèses de conception.

Le profil Rust de maison traite directement les rectangles compatibles à un ou deux niveaux. Le reste passe par les plans MU et les outils de l’atelier. Le solveur confronte les chambres, la cuisine, la réserve et les espaces communs aux portes, aux escaliers et aux surfaces disponibles. Les dépendances explicitement affectées sont comptées dans le programme avant l’allocation. L’accès extérieur tient compte des espaces réellement libres et des cours encloses. Le calcul du plan nu n’appelle pas le réameublement des pièces.

Une graine désigne une suite déterministe de candidats. Sur les formes éligibles, le moteur essaie au plus deux sous-tirages supplémentaires si le premier échoue aux contrôles. Les volumes, les plans verrouillés et le document précédent sont conservés en cas de refus. Les identifiants techniques des pièces de géométrie sont indépendants de la graine.

Le tirage mixte tente la collection dans 35 % des cas. Le poids de chaque modèle compatible varie avec la proximité de sa richesse. Aucun modèle n’est étiré pour le faire tenir. La fonction de sélection s’utilise avec un instantané par culture pour les traitements en série.

## Reproduire les contrôles

Dans `web`, avec les paquets WASM de MU et du pilote déjà préparés, lancer `node scripts/atelier_pilot_catalogue.mjs 8`. Ce test utilise les modules Rust/WASM en mémoire et remplace le transport du worker par une microtâche. Il sépare le débit de tirage simple du coût complet des bâtiments complexes. Les résultats détaillés sont dans `out/atelier/pilot-v4/catalogue-report.json`.

Pour tester le parcours réel, lancer `node scripts/atelier_pilot_catalogue_check.mjs` avec le pilote sur le port 5303 et le GPU réservé. Le contrôle utilise une seule page. Il vérifie les actions dans les menus, les fichiers téléchargés, une relance des pièces, une relance des volumes, l’annulation, la collection et la reprise de Chambord.

Le test de circulation logique s’applique aux pièces générées. Le contrôle physique de marche a des limites propres aux zones ouvertes et au budget de grille de MU. Les modèles manuels déjà aménagés gardent leurs plans à l’ouverture. Ils ne sont pas certifiés par les mesures de génération.

## Résultats du 29 décembre

- 512 tirages sur huit fonctions, quatre cultures, deux richesses et huit graines. Aucun échec des contrôles d’accès du pilote sur cette série. 83 tirages signalent toutefois un programme réduit, dont 44 églises paroissiales. Une nef et un clocher n’offrent pas toujours les locaux d’un presbytère.
- Latrines présentes dans les 64 auberges, les 64 caravansérails et 60 des 64 académies. Les 64 châteaux présentent 23 combinaisons de nombres de volumes par niveau. Cet indicateur ne mesure ni la qualité architecturale ni le nombre de typologies historiques.
- Quatre essais manuels avec quatre graines chacun ont abouti. Ils couvrent un L, une cour évidée, un polygone à douze côtés et plusieurs corps avec dépendance.
- Sur 500 maisons 8 × 10 m de plain-pied après échauffement, environ 940 plans nus par seconde validation de l’éditeur comprise. Les volumes seuls d’une maison sur une parcelle de 12 × 18 m atteignent environ 3 270 tirages par seconde. La machine compilait également le pilote. La série de 512, avec autant de châteaux que de maisons et des contrôles supplémentaires, demande environ 46 secondes. Le débit de la ville complète reste à mesurer sur sa distribution réelle.

Le commit local `e64274cd3` ouvre le catalogue et les modèles au pilote. L’itération suivante ajoute les services dans les espaces libres et traite les niveaux de tours avec les plans de fortification. Le point de retour avant ces deux changements est `0edad4fac`. Aucun transfert vers le dépôt publié.
