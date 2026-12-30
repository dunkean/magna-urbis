# Atelier 13 · Silhouettes et formes urbaines

[Atelier](http://127.0.0.1:5303/v2.html?atelier=1&plans=1&lang=fr) · [Comparatif en images](http://127.0.0.1:5303/planches13/cultures.html) · [Moulins](http://127.0.0.1:5303/v2.html?atelier=1&plans=1&planches=1&lang=fr&culture=medina&role=rural.windmill&q=rural.windmill) · [Trois planches hors ligne](http://127.0.0.1:5303/planches13/planches-13.zip)

## Comparer à parcelle constante

Choisir **Habitation**, puis une culture. Dans **Variante**, sélectionner **Ville MU · parcelle libre** si la fonction le permet. Cliquer sur **5 silhouettes**, sélectionner une vignette, puis utiliser **Ctrl+Z** pour revenir au bâtiment précédent. **5 autres** change la série et **Graines des planches** revient au tirage initial. Fermer sans choisir laisse le document intact.

La comparaison conserve les dimensions affichées. Dans les dimensions, **Taille conseillée** propose notamment 32 × 42 m pour une habitation de géants. **Nouveau bâtiment** remplace les volumes et les pièces. **Refaire les pièces** conserve l’enveloppe.

**Ville MU** interroge le générateur Rust sur une parcelle rectangulaire. La culture pilote entre autres la hauteur des maisons de géants, la couronne et le tronc des arbres elfes ou le chapeau myconide. Les maisons elfes peuvent aussi être au sol. La ville complète dispose en plus du quartier, de la rue et du polygone réel de la parcelle. L’atelier adapte les volumes en niveaux éditables et certaines fonctions passent par une forme urbaine apparentée. Les petits fûts ronds peuvent recevoir un pan droit pour ménager une porte. La variante automatique ajoute ses propres compositions.

## Planches automatiques

Richesse de 55 %, parcelle conseillée, 694 fonctions et graines 631, 1763, 3251, 4789 et 7919. Les colonnes donnent le nombre de lignes ayant de une à cinq signatures distinctes. La signature compte les niveaux, corps, sommets des contours, trous et usages annexes. Elle ignore les dimensions, positions, textures et pentes. Un sommet de plus peut distinguer deux silhouettes encore proches à l’œil.

| Culture | 1 | 2 | 3 | 4 | 5 |
|---|---:|---:|---:|---:|---:|
| Européenne organique | 0 | 129 | 268 | 238 | 59 |
| Médina | 0 | 153 | 268 | 222 | 51 |
| Elfique | 0 | 41 | 123 | 231 | 299 |

Le pilote 12 avait 157 lignes à une seule signature. Les 77 fonctions concernées ont été contrôlées dans les trois cultures sur les cinq graines. Sur 1 155 ouvertures, 75 programmes ont dû être réduits. Ces mesures concernent les trois planches et ne couvrent pas les 115 cultures du catalogue.

## Contrôles distincts des intérieurs

Sur les 30 châteaux des deux fonctions testées, les contrôles d’accès passent et tous disposent d’un dortoir hors infirmerie. Treize n’ont ni chambre privée ni chambre du maître. À traiter lors de la passe sur le programme résidentiel des forteresses.

Pour les géants, les elfes et les myconides, le contrôle porte sur les habitations, les chaumières, les auberges et les grandes salles de géants. Les 60 tirages automatiques passent. En variante Ville MU, 50 tirages sur 60 passent. Les dix cas signalés sont des auberges à étage, dont cinq elfiques. Les grandes salles géantes et myconides restent très proches dans cette variante. **Ouvrir en brouillon** permet d’examiner un tirage refusé, avec son avertissement. La génération automatique continue de contrôler les accès.

## Reproduire les mesures

Avec les artefacts WASM du pilote, depuis `web`, lancer `node scripts/atelier_pilot_catalogue.mjs` avec `--sheets` pour les enveloppes, `--city` pour les cultures fantastiques ou `--castles` pour les pièces des châteaux. Les rapports sont écrits dans `out/atelier/pilot-v4/*-review.json`. Les échecs de plan figurent dans les entrées du rapport. Le parcours visuel est dans `scripts/atelier_silhouettes_check.mjs`. La comparaison du pilote précédent reste dans [Atelier 12](PILOTE_PLANS_12_FR.md).
