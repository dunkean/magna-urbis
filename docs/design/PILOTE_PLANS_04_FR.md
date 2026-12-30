# Plans nus · itération 4

[Ouvrir l’éditeur](http://127.0.0.1:5301/v2.html?atelier=1&plans=1&lang=fr) · [Comparer les captures et télécharger trois exemples](http://127.0.0.1:5301/verification/index.html) · [Revenir au pilote 03](http://127.0.0.1:5300/v2.html?atelier=1&plans=1&lang=fr)

## Rejouer le cas du caravansérail

1. Choisir **Caravansérail**, **Nouveau plan nu**, graine **2**. Ouvrir le RDC et cadrer le bâtiment.
2. Choisir **Rectangle**, puis **Union**. Depuis le coin en haut à droite de la salle commune, mordre de 1 m sur le mur du haut et de 1 m sur le mur de gauche. Terminer dans la cour sous les latrines. Le rectangle de référence va de (−7,5 m, −3 m) à (1,5 m, 3,5 m).
3. Ouvrir **Accès**. Choisir **Latrines** dans la liste des pièces, puis **Salle commune** dans **Depuis**. Deux portes dorées relient la salle commune aux latrines par le couloir. Le salon a sa propre porte.
4. Supprimer la porte des latrines, puis revenir à **Sélection** dans le groupe **Intérieur**. Essayer **Relier les pièces**. Annuler avec Ctrl+Z. Pour remettre la porte soi-même, choisir **Porte**. Le trait montre sa largeur réelle, en vert si les deux côtés sont libres, en rouge si le passage est bloqué.
5. Pour vérifier une autre configuration, ouvrir le fichier `deux-ailes.mub.json` avec **Importer**. Une réserve jouxte la cuisine et un meuble est épinglé dans la salle commune. Vérifier la protection du RDC et relancer les étages avec **Relancer le tirage**.
6. Sur **Maison · 8 × 10 m · R+1**, graine 2, dessiner un rectangle contre la partie gauche du palier au premier, au droit de la trémie. Si la porte est impossible, le contour rouge reste en attente. **Abandonner** conserve le document. **Garder et corriger** ajoute le tracé en une seule opération annulable.
7. Importer `murs-epais.mub.json`, puis **Appliquer la graine** 11. Avec les murs de 90 cm et les cloisons de 50 cm, le trajet vers l’étage est trop étroit. Le plan ne change pas. **Relancer le tirage** essaie alors la graine 12. La graine appliquée reste celle affichée, même après un refus.

## Ce que vérifie l’éditeur

Une union conserve les pièces et le mobilier existants. L’atelier recalcule les seuils sur les murs qui subsistent. Il tente de faire glisser la porte, de rejoindre une circulation, puis d’aménager un passage dans l’ajout. Deux vestibules peuvent être nécessaires si la même forme recouvre les entrées de deux ailes. En dernier recours, il peut prendre une bande dans une pièce automatique nue. Une pièce protégée, renommée, personnalisée ou déjà équipée est exclue de cette dernière opération. Lors d’une découpe, chaque morceau garde la référence de sa pièce d’origine.

Le graphe est construit à partir des portes, des passages ouverts entre zones contiguës, des trémies communes et des espaces extérieurs praticables. Une cour fermée n’est accessible que si un passage débouche dedans. Le sol libre de la cour doit laisser au moins 70 cm de passage. La cuisine peut desservir son garde-manger, l’écurie sa sellerie. Une chambre, une réserve ou les latrines ne servent jamais de raccourci public. Le RDC doit se suffire à lui-même.

Le contrôle de marche Rust de MU parcourt les plans nus avec un gabarit de 60 cm, sur une grille de 15 cm. Il examine les étages depuis le RDC, puis effectue une seconde descente pour les caves. Il tient compte des épaisseurs de mur, des foyers, des trémies et des cloisons inachevées. Il signale les pièces dont moins de 80 % du sol praticable est atteignable ou sans position libre. Le graphe reste nécessaire pour la nature des pièces et des accès par la cour.

## Limites

- Les portes automatiques exigent un segment réel d’au moins 1 m pour un vantail de 80 cm et ses deux marges. Un petit arrondi constitué de nombreux pans courts peut nécessiter un raccord droit.
- L’éditeur privilégie les corrections locales. Un tracé qui condamne un palier ou coupe le seul chemin vers la cour peut nécessiter une décision manuelle. Le repère vert suggère un seuil proche quand il en trouve un.
- Le contrôle de marche concerne le bâti nu. Les meubles sont contrôlés localement autour des portes. Une cloison ouverte entre plusieurs polygones d’une même zone ou une emprise hors budget de grille conserve le contrôle du graphe seul.
- Une relance sur une emprise agrandie ou des parois modifiées est vérifiée avant validation. Un défaut préexistant sur un étage verrouillé reste à corriger sur cet étage. La relance ne modifie aucun étage verrouillé.
- Les exemples de la barre de comparaison conservent leurs profils d’origine. Lorsque la forme de base a été découpée ou déplacée au point de ne plus correspondre au profil, le tirage peut être refusé. Le brouillon reste disponible.
- Le pilote utilise son propre stockage de session. Les fichiers .mub.json contiennent une indication facultative du profil et de la graine des escaliers. Les données de test et les captures restent dans le clone local. La carte et le site public ne sont pas modifiés.

## Vérification dans le clone

Le script de construction du pilote crée son paquet WASM et sa sortie Vite dans `web/out/atelier/pilot-v4`. Une reconstruction de Vite remplace uniquement son dossier `dist`. La comparaison locale des captures est un livrable de la session.

```powershell
pwsh -NoProfile -File web/scripts/atelier_pilot.ps1 -Preview
```

Dans un autre terminal du même clone, après coordination des compilations et de la carte graphique, exécuter les contrôles du pilote un par un.

```powershell
Set-Location web
node scripts/atelier_pilot_interfaces.mjs
node scripts/atelier_pilot_interfaces.mjs --reroll
node scripts/atelier_pilot_interfaces.mjs --stairs
node scripts/atelier_pilot_check.mjs
node scripts/atelier_pilot_union_check.mjs
node scripts/atelier_pilot_bench.mjs
```

Le contrôle sans navigateur accepte aussi une liste de graines. Les rapports distinguent les modifications acceptées automatiquement, celles qui restent en attente et les véritables échecs. Pour répéter le contrôle étendu des modifications, ajouter les arguments `(0..63)`, puis `(64..127)` à la commande sans option dans PowerShell. Pour les escaliers, ajouter `(0..127)` après `--stairs`. Le dernier script mesure le tirage WASM des plans nus, indépendamment des gestes de l’éditeur.

## Essais de cette itération

Ces chiffres décrivent les scénarios du pilote. Les rectangles, courbes, retraits et graines choisis ne sont pas un échantillon de villes en production. Une intervention manuelle signifie que le dessin reste en prévisualisation.

| Famille d’opérations | Essayées | Acceptées | En attente |
| --- | ---: | ---: | ---: |
| Façades recouvrant une porte | 4 956 | 4 956 | 0 |
| Cour du caravansérail | 1 280 | 1 280 | 0 |
| Ajouts à l’étage | 2 176 | 1 959 | 217 |
| Angles au rez-de-chaussée | 1 024 | 1 024 | 0 |
| Formes complexes et superpositions | 3 456 | 2 805 | 651 |
| Extensions latérales | 2 304 | 2 304 | 0 |
| Retraits | 1 152 | 925 | 227 |
| Union avant une nouvelle découpe | 128 | 128 | 0 |
| Retraits après union | 1 280 | 725 | 555 |
| **Ensemble** | **17 756** | **16 106** | **1 650** |

Le contrôle indépendant de marche n’a trouvé aucun obstacle physique supplémentaire après les opérations acceptées. Pour le caravansérail, les scénarios avec salle commune et latrines exigent un trajet public au rez-de-chaussée. Les accès par les espaces extérieurs sont qualifiés par le graphe, car le test de marche natif commence à toutes les portes extérieures.

Les 160 relances après agrandissement avec murs de 38 cm ont conservé l’emprise, les réglages et les étages verrouillés. Sur une seconde série de 160 relances avec des murs de 90 cm et des cloisons de 50 cm, 52 ont été refusées avant remplacement du plan. Parmi les 108 plans acceptés, six ont conservé un obstacle déjà présent sur un étage verrouillé. Le contrôle compare alors les pièces touchées avant et après.

Pour les trois tailles de maisons, les tests ajoutent un étage, puis une cave avec le même escalier. Les paliers disposent de 90 cm à chaque extrémité lors de la recherche dans un espace rectangulaire. La trémie privilégie la façade pour dégager le passage le long de la cloison. L’atelier cherche un seuil libre à côté de la trémie si les emplacements habituels échouent.
