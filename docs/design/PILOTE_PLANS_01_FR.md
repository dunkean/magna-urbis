# Plans nus · itération 1

[Ouvrir le pilote local](http://127.0.0.1:5298/v2.html?atelier=1&plans=1&lang=fr) après démarrage de la prévisualisation. Le moteur habituel reste actif par défaut. Le module WASM expérimental est compilé avec la fonctionnalité Cargo `pilot`, hors des paquets du site. L’interface de comparaison demande aussi `VITE_ATELIER_PILOT=1` à la compilation et `plans=1` à l’ouverture.

## Visite de deux minutes

1. Choisir le caravansérail et rétablir la graine 2. Passer de **Témoin MU nu** à **Nouveau plan nu**. Le témoin appelle le générateur courant puis masque les meubles. Le pilote produit les pièces sans passer par l’ameublement.
2. Au RDC, suivre les portes depuis la cour. La salle de 32,2 m² communique avec la cuisine de 16,8 m², qui dessert aussi le passage de service. L’écurie de 37,1 m² donne accès à la sellerie. Les latrines sont accessibles depuis la cour.
3. Vérifier les chambres, les galeries et les deux escaliers. Les ailes du dernier étage sont disjointes. Chacune a son escalier. Les plans comptent 14, 20 puis 8 espaces, circulations comprises.
4. Relancer, puis annuler avec Ctrl+Z. Changer de cas et comparer les mêmes moteurs sur les quatre maisons et la boutique. Noter le cas, la graine, le niveau et le trajet qui pose problème.
5. Le brouillon de l’essai vit dans l’onglet. Une relance repart de l’emprise du cas, y compris après une édition manuelle. Ctrl+Z restaure l’état précédent. **Retour à l’atelier** quitte la comparaison. Le transfert vers la carte est désactivé pendant l’essai.

## Périmètre et mesures du 29 décembre

Cette étape éprouve les règles d’accès sur six cas. La cour du caravansérail est supposée libre et commune à ses portes extérieures. Les salles partagées et les boutiques admettent le passage. La sellerie peut être desservie par l’écurie. L’inspecteur reconnaît ces règles dans le pilote, ce qui empêche de comparer directement le nombre d’alertes avec le témoin. Les dimensions de test réservent six boxes de 1,50 × 3 m et une allée de 1,10 m. Le contrôle de marche de MU vérifie la desserte d’au moins 80 % du sol libre de chaque pièce. Il ne simule pas la manœuvre des montures.

Les 96 graines de chaque cas sont reproductibles et passent le contrôle de marche. Les relances de la maison de 4 × 6 m conservent les mêmes voisinages malgré les variations géométriques. Les familles de découpe sont encore limitées. Les cultures, les emprises libres, les contraintes d’occupation de la ville et la préservation des verrous lors d’un nouveau tirage restent à généraliser.

Sur le [corpus synthétique](CONCEPTION_PLANS_ETABLISSEMENT_FR.md) de 20 000 fiches rectangulaires avec cinq workers WASM chauds, les trois passages acceptent toutes les fiches en 1,705 s, 1,706 s et 1,671 s. Médiane de 11 733 plans/s, contrôles et sérialisation inclus, sans rendu ni mobilier. La latence p99 reste inférieure à 1,18 ms. Mesuré séparément sur un worker, le caravansérail prend 6,79 ms en médiane et 8,04 ms au p99 sur 256 tirages. Le débit en ville réelle reste à mesurer.

## Reproduire et revenir en arrière

Depuis la racine du dépôt principal, après coordination des compilations et de la page GPU dans `BUILD_COORDINATION.md`, lancer la première commande dans un terminal et les vérifications dans un second. Pour chronométrer, laisser la machine au repos.

```powershell
pwsh -NoProfile -File web/scripts/atelier_pilot.ps1 -Preview
node web/scripts/atelier_pilot_bench.mjs
Set-Location web
$env:MAGNA_CAPTURE_GPU='3090'
node scripts/atelier_pilot_check.mjs
```

La sortie est isolée dans `web/out/atelier/pilot-v1`. Arrêter cette prévisualisation suffit à cesser de l’utiliser. Le commit de l’itération suit `d63c5d963` et peut être annulé par `git revert` sur son seul identifiant.
