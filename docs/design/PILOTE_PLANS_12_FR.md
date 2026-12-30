# Atelier 12 · volumes et accès

[Caravansérail](http://127.0.0.1:5303/v2.html?atelier=1&plans=1&lang=fr) · [Planches](http://127.0.0.1:5303/v2.html?atelier=1&plans=1&planches=1&lang=fr) · [Trois planches hors ligne](http://127.0.0.1:5303/planches12/planches-12.zip)

## Essayer

Sur le caravansérail, choisir **Étage 1** puis **Refaire les pièces**. Le tirage cherche une différence sur le niveau regardé et garde les volumes. Revenir au **RDC**, activer la superposition **Étage supérieur** et recommencer. La mention **WC** indique les niveaux qui ont des latrines. Chercher aussi dans les dépendances sur cour. Les pièces minuscules gardent un repère WC. Un plan importé ou verrouillé peut encore manquer de latrines.

**Nouveau bâtiment** remplace les volumes et recalcule les pièces. À fonction identique, la vue conserve si possible le niveau actif. Une graine saisie explicitement reste exacte. Un tirage automatique peut écarter un candidat inaccessible ou trop proche de l’existant. **Ctrl+Z** restaure le précédent.

Dans les planches, **Retirer la ligne** agit pour la culture choisie à toutes les richesses. Utiliser **Afficher → Lignes retirées** pour la rétablir. La liste est locale au navigateur et figure aussi dans l’export des avis. Les notes du pilote 11 restent dans leur base d’origine.

## Ce que les tirages couvrent

Les châteaux changent d’enceinte, de porte, de donjon et d’ailes suivant le site, la culture et la richesse. Les typologies historiques sont internes. Les tours fantastiques associent un fût à 24 côtés et des volumes en saillie reliés à la circulation centrale. L’habitat elfique emploie le tronc et les branches pour porter les pièces. Plusieurs fonctions partagent encore la même famille de formes. Les sites sans murs conservent leurs équipements MU, même en mode plan nu.

Les planches extérieures donnent des ouvertures indicatives. Cliquer sur une vignette charge le plan détaillé. La coupe du RDC calcule les accès. Les contrôles de rendu et de géométrie ne valident pas à eux seuls les plans intérieurs.

## Mesures du pilote

694 fonctions, richesse 55 %, graines 631, 1763, 3251, 4789 et 7919, parcelle conseillée. Chaque cellule du tableau indique le nombre de structures distinctes sur cinq tirages. La signature recense les niveaux, les corps, les sommets des contours, les trous et les usages annexes. Elle ignore les dimensions, positions, textures et pentes.

| Fonction | Européenne organique | Médina | Elfique |
|---|---:|---:|---:|
| Château européen | 4 | 4 | 4 |
| Palais | 4 | 3 | 5 |
| Tour d’alchimiste | 3 | 5 | 5 |
| Cathédrale | 5 | 5 | 4 |
| Arsenal | 4 | 4 | 5 |
| Bains | 4 | 4 | 4 |
| Bourse | 5 | 3 | 4 |
| Marché | 4 | 4 | 4 |
| Capitainerie | 4 | 2 | 5 |
| Chantier naval | 2 | 2 | 2 |
| Auberge | 4 | 4 | 5 |
| Caravansérail | 3 | 4 | 5 |
| Habitation | 4 | 5 | 5 |

Sur 2 082 lignes, 157 ont une seule signature, dont 55 européennes, 72 de médina et 30 elfiques. À revoir en priorité parmi les formes répétitives, les moulins, abris, pigeonniers, salles longues et sites cérémoniels. Les trois archives ont été décodées et vérifiées en navigateur, les 2 655 cas de sites ouverts ont tous un équipement. Le contrôle automatique de contraste ne juge pas la qualité architecturale.

Sur 645 plans de 43 fonctions prioritaires, 107 indiquent un programme réduit. Aucun rejet lors de cet essai. Un deuxième échantillon de 300 châteaux et caravansérails emploie les graines 1 à 10, cinq cultures (les trois précédentes, hanséatique et japonaise jōkamachi) et les richesses 20, 55 et 85 %. Les 150 caravansérails ont des latrines. Le cas hanséatique 9 vérifie qu’une trémie ne supprime pas l’accès à une aile. Les cas de plans libres ou verrouillés gardent leurs propres contraintes.

L’essai est isolé dans le clone local mu-atelier-lab. La révision précédente est `1cd192214`. Le pilote utilise les modules WASM locaux existants. Les contrôles navigateur sont dans `web/scripts/atelier_sheets_check.mjs`, `atelier_sheets_archive.mjs` et `atelier_pilot_catalogue_check.mjs`.
