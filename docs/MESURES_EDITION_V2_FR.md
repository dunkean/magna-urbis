# Mesurer les gestes d’édition dans V2

Le relevé couvre le toit d’une maison, une variante de maison, de nouvelles maisons sur une parcelle au contour conservé, une fusion de deux parcelles, la régénération d’un îlot et celle d’un quartier. Le script prépare la carte, puis utilise les commandes et les clics visibles. Il vérifie la portée du résultat dans les données et le numéro de la requête rendue à l’écran. [Backlog E01 et E08](BACKLOG_EDITION_CARTE_V2_FR.md)

Depuis `web`, avec une instance V2 et, pour le profil local, le service Rust déjà en fonctionnement, lancer par exemple dans PowerShell

```powershell
$env:MAGNA_V2_URL = 'http://127.0.0.1:5174'
$env:MAGNA_LOCAL_SERVER = 'http://127.0.0.1:8791'
node scripts/v2_edit_measure.mjs --out=out/edit-measure/reference --screenshots
```

Le driver vérifie la RTX 4090 avant de charger V2. Sur la machine partagée, respecter les créneaux, l’affinité et les réglages du registre. `--software` valide le parcours avec SwiftShader. `--profile=web` sélectionne le moteur Rust WASM pour une série séparée. Le script contrôle le moteur urbain effectivement utilisé. [Registre de compilation et de rendu](../BUILD_COORDINATION.md)

Le relevé de référence utilise 6 km, 18 000 habitants et une vue de dessus à 1,4 px/m. Pour comparer une petite carte ou faire une vérification courte

```powershell
node scripts/v2_edit_measure.mjs --population=1000 --extent=4000 --out=out/edit-measure/small
node scripts/v2_edit_measure.mjs --software --scenario=fresh --gesture=roof --population=1000 --extent=4000 --repeats=0 --out=out/edit-measure/smoke
```

`--scenario=fresh`, `--scenario=reopened` et `--scenario=both` choisissent les parcours. Le second passe par la sérialisation et la lecture du projet complet. `--gesture=roof,house,parcel,merge,block,quarter` filtre les gestes. `--seed` et `--repeats` permettent de reproduire le tirage et le nombre d’éditions. La première édition de chaque groupe est conservée à froid. Les caches du navigateur et du moteur peuvent déjà être peuplés. La médiane et le 95e centile portent sur les 30 modifications effectives suivantes par défaut. Le rapport sépare les refus, les actions sans effet et les séries incomplètes.

`report.json` indique le build, la graine, le moteur, le navigateur, le rendu, la caméra, le style, les cibles et les clics. Pour chaque édition, il conserve les durées, les compteurs d’objets projetés et reconstruits et, s’il est disponible, le motif de calcul élargi. Les mesures distinguent l’attente du travail en arrière-plan, le calcul du worker, la préparation du delta, le transit, son intégration à la carte, les passes, le rendu et le déblocage de l’inspecteur. Les durées urbaines du worker incluent les appels au service natif. Le détail HTTP donne les temps et octets observés par le navigateur quand ceux-ci sont disponibles. La sérialisation interne du serveur et son temps de calcul pur exigent un profilage côté serveur. Les temps de transit worker incluent la prise en charge du message par le destinataire.

`firstUsefulFrame` et `finalFrame` reprennent les jalons de la requête d’affichage de l’édition. `interactive` s’arrête quand l’interface est débloquée, et `settledObserved` quand la vérification de stabilité a terminé. Les captures optionnelles viennent après `settled()`. La présence du nouveau produit est testée dans les données publiées avec la requête affichée. Inspecter la capture pour vérifier son apparence exacte.

Pour relever un autre geste E01, ouvrir V2 avec `?test=1`, lancer `__v2Test.editTrace.enable()` dans la console, puis utiliser la carte et les commandes normalement. Lire `__v2Test.editTrace.report()` après le geste. Le journal conserve les cibles livrées par le navigateur, les changements de mode, la vue et l’état de l’inspecteur. Selon l’outil, compléter par l’état du brouillon ou la raison affichée par la commande. Refaire le relevé sur un projet rouvert. Une série en vue inclinée ou dans l’application desktop exige un relevé distinct dans ce même test hook. Le pilote ci-dessus utilise Chrome et la vue de dessus. [Interface de test V2](../web/src/v2/testHook.ts)
