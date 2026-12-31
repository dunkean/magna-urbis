# Taille des projets urbains

Mesures du 31 décembre 2026 sur la sauvegarde binaire de Magna Urbis. La référence est le code de l’alpha 0.3.32, commit `1a4e29740`. Les tailles sont en Mo décimaux. Le format est toujours MUPROJ 1.

## Mesure sur une carte existante

Carte de 6 × 6 km, grille de 512 × 512, trois localités totalisant 56 809 habitants, 11 639 bâtiments. Le fichier d’origine est resté intact. Chaque ligne compare la même entrée avec les deux versions de l’écrivain.

| Entrée | Avant, disque | Après, disque | Gain | Avant, décompressé | Après, décompressé |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ancienne carte ouverte puis enregistrée | 66,39 | 49,39 | 25,6 % | 316,18 | 225,73 |
| Témoin avec les scènes standard déjà partagées | 54,19 | 48,17 | 11,1 % | 233,79 | 213,99 |

Le second témoin reconstruit les silhouettes et les couches urbaines de cette même carte à partir des sites, avec `siteVisualScene` et `projectRustTown`, avant de chronométrer. Il représente une carte récente sans personnalisation. La première ligne conserve notamment le catalogue de matériaux de la plus grande ville. L’ancien lecteur a rouvert le nouveau fichier. La comparaison récursive stricte de `world`, `settings` et `mods` a réussi. Le champ de version du moteur est normalement actualisé lors d’un nouvel enregistrement.

Le témoin sans `world.urban`, sans les couches `settlements[].urban` et sans `debug.v2RustCities` conserve 18,38 Mo sur disque et 54,58 Mo décompressés. Il inclut encore le relief, les réseaux régionaux, les positions des localités et les réglages. Par différence, les couches urbaines standard passent de 35,81 à 29,79 Mo sur disque. Ce chiffre inclut le parcellaire, les rues locales et les autres éléments du plan.

## Choix de conservation

- Les sites restent enregistrés avec leur géométrie et leur programme. Une graine seule ne garantit pas de retrouver un quartier après évolution du moteur, changement de voirie, déplacement ou édition manuelle.
- La reconstruction existante `$mus` est réservée aux scènes dont l’en-tête, tous les bâtiments et les espaces ouverts correspondent aux sites, dans l’ordre. Le contrôle par groupes de 512 utilise des fiches temporaires pour éviter de comparer une maison retouchée avec sa propre entrée de cache.
- Les autres scènes gardent leurs volumes et leurs matériaux. Les références `$mul` partagent les programmes et tracés identiques d’une même maison ou parcelle, y compris dans la projection 2D. Un seul sommet différent suffit à conserver les deux tracés. Les usages du cadastre restent indépendants.
- Le fichier omet quatre données que le lecteur effaçait déjà, à savoir les plans d’activité temporaires, les requêtes de sites, les poignées de consultation natives et la base de calcul des capacités. Les réglages, modifications et plans de l’atelier sont conservés.
- L’écriture groupe les petites lignes avant compression. Sous Node 24, la compression du témoin standard est passée de 48,0 à 4,5 s sur une exécution par version. Le temps de préparation du contenu était respectivement de 9,7 et 9,0 s. La gestion des fragments de Blob dépend du navigateur. Ces durées ne permettent pas de prédire une accélération dans Chrome.

## Jusqu’à quelle surface aller ?

Pour la région Levant de 80 × 80 km, le relevé Mote recense 41 559 bâtiments pour 250 000 habitants répartis dans 30 localités. Aucune sauvegarde MU de cette région n’a été mesurée. À coût urbain constant par bâtiment, le témoin standard donne **environ 106 Mo sur disque et 569 Mo décompressés pour les villes seules**. Les trois cultures du Levant et la répartition des villes diffèrent du témoin. La taille des triangles exportés dans un autre moteur ne permet pas de déduire celle du projet MU.

À densité constante de 6,49 bâtiments/km², la surface augmente avec le carré du côté. Les estimations suivantes excluent les couches régionales.

| Côté | Surface | Bâtiments | Villes sur disque | Villes décompressées |
| ---: | ---: | ---: | ---: | ---: |
| 80 km | 6 400 km² | 41 559 | 106 Mo | 569 Mo |
| 120 km | 14 400 km² | ~93 500 | 239 Mo | 1 281 Mo |
| 160 km | 25 600 km² | ~166 200 | 425 Mo | 2 277 Mo |

Pour la grille MU, les six tableaux obligatoires distincts représentent 21 octets par cellule avant compression, soit 22 Mo à 1 024² et 352 Mo à 4 096². Il faut encore compter les couches hydrologiques, les reliefs supplémentaires conservés, les routes, les noms et l’historique. La résolution du modèle physique avant conversion et celle du fond satellite ont un coût différent.

**Je recommande de vérifier d’abord 80 km de côté en conditions réelles.** Les limites de 2 Gio compressés et de 4 Gio moins un octet décompressés sont des plafonds du lecteur. En mémoire, les objets JavaScript, les copies transitoires et le rendu coexistent. La validation d’une surface exige d’enregistrer puis de rouvrir le projet complet sur la machine cible, d’éditer une ville et de parcourir la région. Aucune nouvelle limite d’interface ni promesse de fréquence d’affichage ne découle de cette estimation.
