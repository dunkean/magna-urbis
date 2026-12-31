# Maisons procédurales dans MU

Mesures du 31 décembre 2026 sur la V2. Les temps proviennent d'une machine partagée. Les tailles en Mo utilisent un million d'octets.

## Ce qui reste en mémoire

À l'ouverture, chaque maison conserve son implantation, ses hauteurs, ses matériaux et ses fondations. La scène 3D de la carte peut ainsi calculer les limites des bâtiments et les représenter de loin sans construire les fenêtres. La création des pans de toiture et des façades ordinaires attend la demande du bloc visible.

| Distance | Travail réalisé |
| --- | --- |
| Vue générale | Extruder l'empreinte jusqu'au bas des fondations. |
| Quartier | Décoder les pans et les pignons nécessaires. Garder au plus deux séries de 256 toits récents en cache. |
| Rue | Ajouter ouvertures et détails. Conserver la géométrie compacte de la maison visitée et libérer sa recette d'affichage. |

Une façade verticale régulière peut être dessinée par le système d'instances WebGL2 existant. Les triangles sont désormais regroupés après la mise en lumière de chaque maison, avant de préparer la suivante. Les paires incompatibles restent dans le maillage. Les ombres, les coordonnées de texture et le tracé des arêtes dépendent encore de la géométrie. Les toits ne sont donc pas générés par un nouveau shader. Les ruines, pilotis, toits plats et formes spéciales gardent leur traitement spécifique.

### Pentes

Les fondations ordinaires descendent déjà 1,50 m sous le point bas échantillonné. Une maison sur une pente régulière de 4 m de dénivelé aurait son plancher 2 m sous le terrain amont avec une pose à la moyenne. Approfondir les fondations ferme le côté aval sans dégager la porte amont. MU conserve le calage sur le relief, les rues et les terrasses. Quand le dénivelé de la pièce dépasse 30 cm, les positions des ouvertures sensibles au terrain sont calculées pendant que le bon relief est disponible. La fabrication ultérieure des faces se passe du lecteur de terrain.

## Coût mesuré

Carte de 20 km, 43 649 bâtiments, 99 423 volumes dont 96 147 admissibles au calcul différé. Deux processus Node distincts utilisent le même projet déjà décodé, le même relief naturel et les mêmes blocs. Les durées de ce premier essai excluent le calcul des empreintes de contrôle. La mémoire correspond au supplément de tas JavaScript après récupération des objets inutilisés. Elle exclut le projet déjà ouvert, les buffers externes et la mémoire vidéo.

| Étape | Immédiat | Différé |
| --- | ---: | ---: |
| Préparation de la scène des bâtiments | 11,22 s | 3,93 s |
| Mémoire supplémentaire après préparation | 531,7 Mo | 298,8 Mo |
| Vue générale, 43 649 bâtiments | 4,60 s | 3,12 s |
| Mémoire supplémentaire après la vue générale | 664,5 Mo | 431,7 Mo |
| Quartier, 2 639 bâtiments | 1,28 s | 0,98 s |
| Première vue détaillée, 677 bâtiments | 805 ms | 815 ms |
| Deuxième vue détaillée, mêmes bâtiments | 625 ms | 612 ms |

Le gain principal se trouve à la préparation. Les écarts d'une dizaine de millisecondes en vue détaillée sont trop faibles pour conclure à une différence de vitesse. La mémoire croît avec le nombre de maisons déjà visitées de près. Un essai de charge de 92 312 bâtiments en répétant huit fois la même ville a donné 912 puis 679 Mo supplémentaires à la préparation. Ces copies partagent les données d'origine.

Pour refaire la comparaison depuis `web`, utiliser un projet binaire contenant des villes natives.

```sh
node scripts/v2_house_stream_check.mjs chemin/vers/carte.muproj
```

Le script vérifie les empreintes des sommets et des instances dans les deux modes et lors d'une seconde visite. Il inclut ce contrôle dans les durées de préparation des blocs. Il ne lance aucune page et ne mesure aucune fréquence d'images. Au second essai sur 20 km, les empreintes coïncident aux trois distances et au retour, y compris les 37 681 panneaux du gros plan. La préparation initiale prend 8,67 s en mode immédiat et 3,95 s en mode différé. Le supplément mémoire reste stable à moins de 0,1 Mo près.

### Parcours de la V2

Sur une carte de 6 km, les 24 599 volumes de la plus grande ville ont donné les mêmes maillages détaillés et plages de faces de toiture dans les deux modes. Dans Chrome sous D3D11 sur RTX 3090, un parcours de cinq vues a cumulé 88 326 panneaux instanciés. Après un déplacement de 460 m, le retour dans la rue a pris 754 ms sans ajouter un octet aux 90 725 328 octets de géométrie transférée pour les bâtiments.

Sur la compilation V2 locale, sans suite de tests concurrente, le premier affichage complet après lecture du projet a demandé 39 s. Le profil du fil principal situe environ 12,8 s dans `bufferSubData` et 5,7 s dans `checkFramebufferStatus`. Ces appels peuvent attendre des travaux graphiques antérieurs. On ne peut pas attribuer toute l'attente au transfert des maisons. La mesure de 76 s faite pendant les tests portait sur une autre compilation et est exclue de la comparaison. Il n'y a pas de mesure comparative des FPS.

Sur la carte de 20 km, la V2 en qualité complète a terminé les cinq vues. Le premier affichage stabilisé après lecture du projet prend 56,5 s sous profilage, dont 15,7 s observées dans `checkFramebufferStatus`. Le quartier prend ensuite 2,78 s, la rue 995 ms, le déplacement de 460 m 2,15 s et le retour 832 ms. Les compteurs du retour indiquent 1 192 visites de bâtiments et 10,94 Mo de transferts supplémentaires. Le cache ne couvre donc pas tous les retours à cette échelle.

La compilation antérieure utilisée comme témoin sur 20 km a donné 59,3 s pour la première vue, 976 ms pour la rue et les mêmes volumes de transfert à chaque étape. Un seul parcours par version ne suffit pas à isoler le gain de chargement global. Dans la zone de carte de 1 015 × 727 pixels, la comparaison des cinq captures donne respectivement 0, 11, 1, 7 et 0 pixels différents. Une ouverture triangulaire visible sur un toit de la vue de rue existe dans les deux versions. La zone de 159 × 88 pixels autour de cette ouverture est identique.

## Sauvegarde

Sur la carte de 6 km, le [premier allègement du format binaire](SAUVEGARDE_URBAINE_FR.md) avait ramené le projet de 66,39 à 49,39 Mo. Les plans de rues identiques et les fiches cadastrales strictement égales ne sont désormais inscrits qu'une fois. L'essai donne 42 675 764 octets, soit encore 13,6 % de moins. Après relecture, le monde, les réglages et les modifications sont identiques. Une réaffectation de parcelle ou un point de rue déplacé conserve sa propre valeur.

Le fichier conserve le monde éditable. Pour le réduire à des graines et des écarts, il reste à pouvoir rejouer les modifications directes des réseaux et des parcelles avec le générateur correspondant. Les bâtiments dessinés à la main doivent garder leur plan et leurs matériaux même si la génération des voisins change.
