# MU — Reproductibilité et persistance des réglages

Audit du 31 décembre 2026. Les observations ci-dessous décrivent la V2 avant correction.

## Correctifs locaux du 31 décembre

Les nouveaux codes gardent la taille exacte, les valeurs hydrologiques, les routes désactivées et les demandes de sorties, les listes, les centres, les populations, les préférences de site et les graines d'étape. Le code court reste utilisé pour les paramètres représentables. Un complément facultatif conserve les données que les crans des contrôles ne permettent pas de représenter. Les anciens codes restent lisibles. Une donnée absente de l'ancien code ne peut pas être reconstituée.

Sur les deux interfaces, saisir un code complet dans le champ de graine ouvre le dialogue d'import. Il faut confirmer le chargement. Six caractères seuls restent une graine. Pour ouvrir une recette de six caractères avec les valeurs par défaut, utiliser l'action d'ouverture de code. Le dialogue de copie signale les générations en attente.

Le démarrage sans restauration reprend les préférences d'affichage, de moteur et de modèles. Il conserve les notes d'un brouillon jamais affiché. La réinitialisation efface aussi les anciennes surcharges de résolution et d'érosion. Le dé change la graine en gardant les réglages régionaux explicites. La restauration volontaire et l'ouverture d'un projet reprennent leur recette.

Les tests de régression sont dans [recipeReproduction.test.ts](../../web/tests/v2/recipeReproduction.test.ts). Les contrôles effectués après correction sont conservés séparément dans `web/out/repro-fix/` hors Git. Les différences historiques relevées ci-dessous servent de cas de test.

## Ce que reproduit le code fourni

Le code `7b2c0k201gb1-002z3q0z4pv_o01na8o40` donne les mêmes résultats sur le serveur local 5331 (bundle marqué `a2e8fbb16`) et sur magna-urbis.org (`1a4e29740`) dans deux profils Chrome vierges sur la même RTX 3090. Les deux versions testées ont des identifiants de compilation différents. Elles ont utilisé le terrain neuronal WebGPU et la génération régionale et urbaine Rust/WASM sur CPU.

Les réglages décodés, les hauteurs, les pentes, les écoulements, les noms, centres et populations des cinq localités, les rues, les contours des parcelles et les 6 141 emprises de bâtiments concordent. La région mesure 14 km de côté pour 54 600 habitants, dont 43 663 à Sahrij.

Ce contrôle vérifie la génération **à partir du code**. Il manque les réglages effectifs des deux cartes vues par l'utilisateur avant partage. Plusieurs configurations distinctes peuvent produire ce code.

## Même code, régions différentes

En partant du code fourni, modifier uniquement le côté du carré avec `setMapDimensions`, valider les réglages et comparer `effectiveRegion` avant et après encodage et décodage. Les 20 côtés testés de 13,1 à 15,0 km par pas de 100 m produisent tous le code fourni. Ils rouvrent tous un carré de 14 km.

| Côté saisi | Localités prévues avant partage | Population principale prévue | Côté décodé |
| --- | ---: | ---: | ---: |
| 14 km | 5 | 43 663 | 14 km |
| 14,5 km | 6 | 43 530 | 14 km |
| 15 km | 6 | 43 395 | 14 km |

Ces nombres viennent du calcul de répartition de la population en amont du placement. Seule la ligne de 14 km a fait l'objet de la comparaison complète entre les deux serveurs.

Dans [mapDimensions.ts](../../web/src/v2/mapDimensions.ts), un carré supprime `options.mapDimensions`. [cityCode.ts](../../web/src/v2/cityCode.ts) choisit ensuite la taille prédéfinie la plus proche. [cityCodeExtras.ts](../../web/src/v2/cityCodeExtras.ts) ne reçoit plus les dimensions exactes. Le rectangle témoin de 15 × 14 km conserve bien ses dimensions. Le carré de 2,4 km rouvre à 2 km.

## Autres pertes de réglages

Les essais suivants utilisent les fonctions de validation, d'encodage et de décodage de l'application. Certains champs ont été renseignés directement dans un objet de projet valide. Le test ne suppose pas que tous ces champs soient accessibles depuis chaque interface.

| Réglage initial | Après partage | Conséquence |
| --- | --- | --- |
| Résolution vectorielle 512, tressage 0, résolution de grille 256, testés séparément | Respectivement 1 024, 1, 512 | Le code fourni reste identique. L'effet dépend du moteur hydrologique actif. |
| Routes régionales désactivées depuis la valeur implicite | Retour au réglage implicite | Le code reste identique et la vérification des étapes ne demande aucune régénération. |
| Cinq sites figés dans `region.placement.list` | Mode liste, zéro entrée | La liste de placement se perd. Les lieux personnalisés de `region.customPlaces` suivent un autre chemin. |
| Centre manuel (4 200, 6 000) dans `local.main.center` ou `options.center` | Centre absent | Le code fourni reste identique malgré un placement effectif différent. |
| Même point dans `region.placement.main.position` | (4 203, 5 963) | L'arrondi des coordonnées déplace le point. |
| Étalement global ou local de 0,5 à 2,0 par pas de 0,1 | 0,5 rejeté à la lecture, 15 autres valeurs arrondies | 0,8 et 0,9 donnent tous deux environ 0,855. |

Trois mécanismes méritent des tests de régression dédiés.

- Les sélecteurs hydrologiques produisent des nombres. La comparaison stricte de `fieldLevel` dans [cityCode.ts](../../web/src/v2/cityCode.ts) cherche des chaînes et omet ces valeurs.
- Les clés d'étapes de [stageValidity.ts](../../web/src/v2/stageValidity.ts) sérialisent dans un tableau les routes absentes (`undefined`) et les routes coupées (`null`). Les deux deviennent `null`. Sur un monde synthétique dont les étapes étaient validées, `firstPendingGeneration` n'a rien signalé après désactivation. Une densité explicite de 0,3 a bien invalidé `settle-roads`. L'affichage réel des routes après cette manipulation reste à contrôler.
- [cityCodeParams.ts](../../web/src/v2/cityCodeParams.ts) déclare une plage de 0,25 à 4 pour l'étalement. Les 32 niveaux du format ne correspondent pas aux 16 crans de l'interface et de la validation de projet.

## Entre deux cartes

Dans Chrome local, profil isolé et rendu logiciel, ouvrir successivement les codes A, B puis A via le contrôle d'import du code.

- A est `abcdef00004-002z3q0_o0nwo40` (3 km).
- B est `1234563zzg5-000z1j0z3q0z4pqz950_o01geo40` (4 km).

Les deux générations procédurales de A concordent sur les réglages, le relief, les localités, les rues, les parcelles et les emprises. Le décodage et le chargement des réglages du code neuronal fourni sont également identiques avant et après B et la réinitialisation. Ce dernier contrôle n'a pas relancé l'inférence.

En revanche, coller le code fourni dans **Graine générale** quand B est active donne `7b2c0k3zzg5-000z1j0z3q0z4pqz950_o01geo40`. [toolbar.ts](../../web/src/v2/page/toolbar.ts) extrait les six premiers caractères alphanumériques. Les options de B restent actives. Pour comparer deux installations, utiliser l'ouverture du code complet et attendre la fin de la génération.

La pastille de partage encode les réglages courants. La carte qui reste visible après modification ou réinitialisation peut encore correspondre aux réglages précédents. L'avertissement sur les éditions manuelles ne couvre pas toutes ces situations.

## Entre deux sessions

Contrôle avec les fonctions d'autosauvegarde et de démarrage, stockage local simulé et flux aléatoire identique. Les deux relectures de sauvegarde sont égales. Ce test isole les réglages et ne couvre pas une restauration IndexedDB complète.

| Action | Résultat observé ou lu dans le code |
| --- | --- |
| Démarrer sans restaurer la carte | [startup.ts](../../web/src/v2/startup.ts) tire une graine en partant des réglages sauvegardés. Dans le test, population 54 600, mode et liste de villes, population locale 3 000, absence de murailles, forêt 1,75, routes 0,22 et résolution vectorielle 512 persistent. |
| Replacer les villes au démarrage | Le centre local et les positions de la liste sont effacés. Un lieu personnalisé conserve son point (4 900, 5 100). |
| Changer la graine | [generationEdits.ts](../../web/src/v2/generationEdits.ts) nettoie des réglages enfants. Des paramètres régionaux et les lieux personnalisés subsistent. Le nettoyage peut être différé jusqu'à la génération. |
| Ouvrir un lien explicite | Le démarrage explicite est prioritaire sur la restauration. |
| Utiliser Nouveau dans l'interface classique | Le code efface l'autosauvegarde puis recharge. Après effacement et événement de fermeture simulé, aucun ancien réglage ne revient dans le test. |
| Utiliser Autre terre dans la bêta | Le bouton déclenche un changement de graine et conserve la configuration de départ. |
| Réinitialiser les paramètres | Le bouton donne `magnas` en procédural et `magnas000001` en neuronal. [settingsReset.ts](../../web/src/v2/settingsReset.ts) conserve aussi des champs de calcul du bloc `runtime`. Une résolution de 256 et une érosion de 1,5 insérées dans un projet valide survivent et restent effectives. |

## Couverture initiale et plan de correction

Les 241 tests ciblés existants sont passés dans 29 fichiers. Le balayage complémentaire de 330 clés couvre 6 092 cas dont 2 394 locaux. Sur 58 004 contrôles internes des niveaux numériques, aucune incohérence. Le balayage détecte huit pertes hydrologiques et 24 entrées rejetées, dont des axes de coordonnées isolés et des espacements incompatibles avec la taille choisie. Ces rejets ne constituent pas tous des défauts de l'interface. La stabilité du réencodage après lecture réussie ne garantit pas la conservation de la valeur initiale.

1. Préserver les dimensions des carrés hors catalogue et les valeurs hydrologiques exactes. Distinguer routes implicites et désactivées dans le partage et la validation des étapes. Garder la lecture des anciens codes.
2. Conserver les listes, centres et valeurs d'étalement ou indiquer explicitement les pertes avant partage. Tester les réglages effectifs après lecture, y compris les dérogations locales.
3. Distinguer dans les deux interfaces la nouvelle graine, la nouvelle carte vierge et la reprise. Définir les préférences à conserver lors d'une réinitialisation et signaler les réglages en attente de génération.
4. Pour un nouvel écart, recueillir les dimensions exactes, le projet avant partage, les réglages actifs et la dernière étape générée des deux côtés. Le code seul ne permet pas de retrouver une valeur omise.

Les traces locales de cet audit sont dans `web/out/parity-5331/` (hors Git). Les fichiers `local.json` et `org.json` couvrent les générations complètes. Les fichiers `ui-results.json`, `collisions.json`, `session-results.json` et `matrix-results.json` couvrent respectivement les manipulations dans Chrome, les configurations qui partagent un code, la persistance et le balayage des paramètres.
