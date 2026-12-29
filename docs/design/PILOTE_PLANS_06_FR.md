# Plans nus · itération 6

[Essayer l’atelier](http://127.0.0.1:5303/v2.html?atelier=1&plans=1&lang=fr) · [Comparer les plans et les télécharger](http://127.0.0.1:5303/verification/index.html) · [Revenir au pilote 05](http://127.0.0.1:5302/v2.html?atelier=1&plans=1&lang=fr)

## Dessiner une dépendance

1. Dans **Nouveau plan nu**, cliquer sur **Dépendance**. L’outil revient au rez-de-chaussée.
2. Choisir **Prochaine dépendance** dans **Volumes**. Tracer un rectangle sur un espace libre, par exemple un atelier de 5 × 4 m puis des latrines de 2 × 2 m. La taille minimale praticable dépend de l’épaisseur des murs.
3. Sélectionner la surface dans **Volumes** pour changer son usage. Pour un bâtiment attenant, utiliser **Ajouter**. Les formes isolées ordinaires reçoivent aussi une proposition selon leur surface.
4. Activer **Accès**, choisir les latrines puis sélectionner l’atelier dans **Depuis**. Les seuils de sortie et d’entrée sont surlignés. Le parcours extérieur est indiqué dans la liste des étapes.

Le graphe relie les portes donnant sur une même zone extérieure praticable. Il distingue le terrain ouvert, les cours closes desservies et les cours sans accès. Deux seuils ne communiquent pas par une fente de moins de 70 cm. Le contrôle de marche de MU vérifie séparément les intérieurs. L’atelier ne modélise pas encore les clôtures indépendantes, le relief ou le cheminement à travers une ville complète.

## Deux tirages

**Autre bâtiment** remplace l’implantation et les plans. Un niveau verrouillé protège la composition de ce remplacement. Ctrl+Z restaure le dessin précédent. Une graine de volumes distincte permet de retrouver le noyau lors des tirages suivants. Les variantes du caravansérail conservent les cinq corps que le solveur natif sait traiter. La largeur du portail, les profondeurs, les extensions latérales, les ailes en retour et les petits bâtiments isolés varient. Les maisons et boutiques utilisent le profil de rue avec extensions et bâtiments de service. Le pilote examine au plus huit propositions par clic.

**Relancer le tirage** réorganise les pièces dans les contours actuels. Les dépendances explicitement affectées conservent leur usage. Le choix de la graine dans le bandeau concerne le plan. Le fichier .mub.json et les copies locales gardent les deux graines.

La **Bibliothèque** enregistre les modèles par nom dans le navigateur. Les options de culture reprennent le catalogue local existant. Les ports 5302 et 5303 ont des espaces de stockage différents. Utiliser **Enregistrer** puis **Importer** pour changer de port. L’atelier ne publie rien dans les villes de MU.

## Portée

Les huit cas pilotes couvrent maisons, boutique et caravansérail, avec variantes à étage ou cave. Le traitement des sites arbitraires de la bibliothèque, l’échantillonnage automatique des collections manuelles et la généralisation des familles architecturales restent à développer.

Depuis la racine, la commande `pwsh -File web/scripts/atelier_pilot.ps1 -Port 5303 -Preview` construit la version isolée. Depuis web, `node scripts/atelier_pilot_interfaces.mjs --sites` compare les graines 3 à 14 sur les huit cas, vérifie les emprises, la marche, la reproductibilité, la réouverture et le retirage. `node scripts/atelier_pilot_yard_check.mjs` rejoue les gestes dans le navigateur. Pour les autres parcours pilote, définir V2_BASE sur http://127.0.0.1:5303.
