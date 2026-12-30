# Contrôle des variantes de l’atelier

Le pilote distingue 517 lignes de bâtiments et 177 lignes de terrains ou installations. Une ligne correspond à un identifiant conservé pour l’import. Plusieurs identifiants peuvent utiliser la même famille. Les 93 sites isolés de la carte ont leur propre planche et leur propre générateur.

## Échantillon du 30 décembre 2026

Les trois cultures utilisent la même richesse de 55 %, les dimensions recommandées par fonction et les graines 631, 1763, 3251, 4789 et 7919. Les tirages refusés ne sont jamais remplacés. Chaque case donne le nombre de lignes ayant obtenu ce nombre de profils différents.

| Culture | 1 | 2 | 3 | 4 | 5 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Europe médiévale | 0 | 10 | 84 | 291 | 309 |
| Médina | 0 | 90 | 149 | 238 | 217 |
| Elfes | 0 | 1 | 29 | 166 | 498 |

Le profil compte, étage par étage, les sommets et les cours de chaque corps et le type de couverture. Il ignore les dimensions, le sens, les matériaux et les couleurs. Même en excluant les couvertures, aucune ligne ne reste identique sur les cinq essais. Pour les sites ouverts, un second contrôle compare les types et quantités d’équipements effectivement générés.

Cette mesure ignore les changements de position et peut compter deux compositions qui semblent proches à l’écran. La médina est à revoir en priorité. Les deux profils en Europe concernent les arcologies, huttes de charbonnier et de bûcheron, dharamshalas, portes, dômes habitables, ruches, habitations, mégastructures et prisons. Un changement de nombre d’étages suffit à faire varier le profil.

## Reproduire

Après réservation au registre et construction du pilote, exécuter depuis `web` sur une machine disposant des modules WASM.

```powershell
node scripts/atelier_pilot_catalogue.mjs --sheets
$env:V2_BASE='http://127.0.0.1:5306'
node scripts/atelier_atlas_check.mjs --sites
```

Le premier contrôle écrit `out/atelier/pilot-v4/sheets-review.json`. Le second ouvre une seule page, vérifie les filtres et capture des lignes entières, une coupe et les maisons elfiques. Dans les planches, « Bâtiments seuls » et « Coupe du RDC » permettent de vérifier les accès. La validité du programme, la circulation et la qualité du mobilier ne se déduisent pas du profil extérieur.
