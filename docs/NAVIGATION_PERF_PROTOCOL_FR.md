# Protocole de performance de navigation V2

Ce protocole mesure le ressenti de V2 pendant la navigation : déplacement, zoom, inclinaison et changement de style. Chaque lot compare le candidat à une **référence de production enregistrée**. Il ne recharge pas https://magna-urbis.org/ à chaque fois.

## Règle : capturer la production une seule fois

- Capturer la production une seule fois dans `web/out/perf-reference/production-<date>.json` avec `--capture-reference`. La capture écrit à côté un résumé d’une page (`production-<date>.md`).
- Le fichier enregistre l’identifiant de build de la production : le SHA-256 de l’index servi, les noms hachés de ses ressources et les en-têtes `Last-Modified` et `ETag`. La capture échoue si la production change pendant son exécution.
- Les passages candidats lisent la référence la plus récente pour leur profil. La production n’est plus chargée dans un navigateur.
- Ne recapturer que lorsque la production elle-même change, ce qui arrive après un déploiement web. Un passage candidat récupère seulement l’index de production et avertit lorsque son hachage ne correspond plus à la référence. Une recapture suit aussi un changement de la fixture, des gestes ou de la définition des mesures. Dans ce cas, le hachage de fixture ou une interaction manquante fait échouer la comparaison. Une version de Chrome différente est signalée par un avertissement, pas par un échec.
- Conserver les anciens fichiers de référence. Une nouvelle capture ajoute un nouveau fichier daté.

## Configuration fixe

| Élément | Valeur |
|---|---|
| Carte | [`recipe.json`](../web/scripts/ground-compare/fixtures/recipe.json) : graine `magna-urbis-v2`, étendue de 6 km, estuaire tempéré vallonné, une ville fortifiée `european-organic` de 20 000 habitants, génération procédurale. Arbres 3D activés, distance des arbres 1 400 m |
| Caméras | [`cameras.json`](../web/scripts/ground-compare/fixtures/cameras.json) (`top-overview` cadre la ville) |
| Fenêtre | 1920×1080 pixels CSS à DPR 1,5, Chrome en mode kiosque visible (canal `chrome`), langue `en` |
| GPU | ANGLE D3D11 sur la RTX 4090 (`0x2684`). La chaîne du renderer est vérifiée avant chaque passage. Ne jamais utiliser la RTX 5090 |
| Hôte | Une seule page de navigateur à la fois, Node et Chrome épinglés sur les cœurs 9–23, aucun build Cargo ni autre capture en cours |
| Registre | Le script écrit ses lignes GPU `IN PROGRESS` et `RELEASED` dans `D:/workspace/self/magna-urbis/BUILD_COORDINATION.md` et attend la fin des builds actifs |
| Profil de stress | `--gpu-throttle` ajoute un ralentissement CPU CDP ×2. `--resolution 1440p` ou `4k` change la fenêtre. Chaque profil a son propre fichier de référence, `production-<date>[-1440p][-throttled].json` |

Ne jamais encadrer un passage navigateur par un délai d’expiration du shell. Le script ferme Chrome dans un bloc `finally` et libère son verrou.

## Séquence

Toutes les entrées sont des événements souris et molette CDP de confiance, envoyés sur une horloge fixe ([`felt_gestures.mjs`](../web/scripts/felt_gestures.mjs)).

| # | Interaction | Action |
|---|---|---|
| 1 | Generate | Clic sur Générer avec la fixture appliquée en Satellite |
| 2 | Frame town | Zoom molette de 12 crans sur la ville, puis un glisser pour la centrer |
| 3 | Zoom-out + sweep | 11 crans en arrière en 350 ms, puis un balayage en deux traits d’environ 1,5 largeur de carte |
| 4–6 | Fling west / east / diagonal | Trois lancers rapides de 300 ms, de 2,3 à 2,4 largeurs de carte chacun, souris levée entre les traits |
| 7 | Cursor zoom zigzags | Quatre rafales alternées de 9 crans à différents points d’ancrage du curseur |
| 8 | Whole map + corner dive | 13 crans en arrière jusqu’à la carte entière, puis 13 crans en avant en haut à droite |
| 9 | Return to town | Ajustement à la carte, puis nouveau cadrage de la ville |
| 10–13 | Painted map, Topographic, Parchment, Cadastre | Changement de style en vue de dessus |
| 14 | Satellite | Retour au style Satellite |
| 15 | Winter | Changement de saison |
| 16 | Tilt | 2D → 3D par le bouton 3D |
| 17–18 | 3D trees off / on | Bascule de la couche d’arbres en 3D |
| 19 | Tilt orbit + zoom | Trois orbites rapides au bouton droit entrecoupées de rafales de molette |
| 20 | Back to 2D | 3D → 2D par le même bouton |

La production peut ne pas proposer un style, comme Painted map. Sa ligne est alors `unavailable`, et le candidat est tenu au budget fixe de la porte.

## Mesures

| Mesure | Définition | Production | Candidat |
|---|---|:-:|:-:|
| Temps de trame p50 / p95 / max | Intervalles `requestAnimationFrame` de l’action jusqu’au calme visuel (`rAF.p50Ms`, `p95Ms`, `longestMs`), plus `quietWindowLongestMs` | oui | oui |
| Trames lentes | Intervalles de plus de 33 ms, pendant l’entrée plus les 2 premières secondes pour les gestes | oui | oui |
| Temps de stabilisation | Du début de l’action au dernier changement visible. Le screencast doit changer de plus de 12 niveaux RVB sur au moins 0,15 % des pixels de la carte, suivi de 1,8 s de calme | oui | oui |
| Temps jusqu’au net | Du relâchement du geste (dernière entrée envoyée) au dernier changement visible | oui | oui |
| Part de trames vides, de remplacement, floues et sans vecteurs | Part des trames présentées selon le hook d’état de trame (`?test=1`), pendant l’entrée et dans les 2 premières secondes | — | oui |
| Contenu périmé après stabilisation | Trames vides, figées ou sans vecteurs dans les 500 dernières ms, ou présentateur autre que `composed` | — | oui |
| Épisodes de vide ou de scintillement | Régions de l’écran qui changent puis reviennent en moins de 1 s, rapprochées des changements de présentateur et de couche (`--flicker`) | — | oui |
| ms GPU / CPU par couche | Requêtes de minuterie GPU par couche du compositeur pendant les lancers rapides (`?test=1&gpu=layers`) | — | oui |

La production n’expose pas le hook de test. Ses chiffres de couverture, de scintillement et par couche sont donc absents. Le candidat est tenu aux limites absolues de [la porte de ressenti](../web/scripts/felt_gate.mjs). Ces limites et les limites de temps relatives à la production sont décrites dans [Interaction performance gate](GROUND_STYLE_AUTHORING.md#interaction-performance-gate).

## Exécution

Depuis la racine du dépôt, avec un bundle V2 de production du candidat dans `web/dist-v2` (`npm run build:v2`) :

```powershell
$env:MAGNA_BUILD_REGISTER = 'D:/workspace/self/magna-urbis/BUILD_COORDINATION.md'
# Candidat contre la référence enregistrée la plus récente pour ce profil
node web/scripts/felt_check.mjs --url http://127.0.0.1:5328/ --dist web/dist-v2
# Contre une référence précise
node web/scripts/felt_check.mjs --url http://127.0.0.1:5328/ --dist web/dist-v2 --reference web/out/perf-reference/production-2026-12-03.json
# Épisodes de vide et de scintillement (sans porte de temps)
node web/scripts/felt_check.mjs --url http://127.0.0.1:5328/ --dist web/dist-v2 --flicker
# ms GPU par couche pendant les lancers rapides, notre build seulement
node web/out/fb2/gpuframe/gpuframe.mjs <label> web/dist-v2 satellite,painted-map,topographic,parchment,cadastre
```

La capture du candidat, son verdict et toute trace de scintillement vont dans `web/out/fb2/felt-fast-<dist>-<profil>-*.json`. `gpuframe.mjs` écrit `result-frame-layers.json` et des captures au repos sous `web/out/fb2/gpuframe/<label>/`. Il utilise une page sans interface avec la même fenêtre, le même DPR et le même GPU, plus un lancer de chauffe par style avant le lancer mesuré. Ne comparer les chiffres par couche qu’entre deux builds locaux.

Pour recapturer la production après un déploiement :

```powershell
node web/scripts/felt_check.mjs --capture-reference
```

Cela prend environ deux minutes sur le GPU. Vérifier le résumé `.md` écrit : chaque ligne doit être `quiet`, sauf pour les styles absents de la production. Recapturer si la production a signalé des erreurs de page.
