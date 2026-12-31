# Première visite et reprise d’une carte

## Choix retenu

À la première ouverture ordinaire, conserver la recette déjà présentée dans les commandes de V2. La graine `magnas` propose 6 km de collines tempérées et une côte au sud. La personne peut modifier chaque réglage avant de lancer une étape ou la génération complète. La page n’a besoin d’aucun projet supplémentaire.

Le tirage précédent choisissait un climat parmi onze, dont l’Arctique. À relief et culture comparables, le coefficient de peuplement arctique vaut 0,025 contre 1 en climat tempéré, avant les corrections du modèle et son minimum régional. Écarter le tirage initial permet de découvrir les localités sans changer le peuplement des cartes arctiques choisies ensuite.

## Options examinées

| Option | Coût avant la première action | Conséquence |
| --- | --- | --- |
| Une recette de référence | Aucun fichier de carte ajouté | Tous les réglages sont accessibles. La première génération reste à faire. |
| Un projet déjà calculé | Téléchargement ou inclusion dans les paquets, décodage et dessin | La carte est immédiatement explorable après son chargement. Il faut maintenir le projet à chaque évolution du format. |
| Deux à quatre références | Vignettes et choix supplémentaire, puis seul le projet choisi serait chargé | À réserver à une future galerie si les utilisateurs veulent explorer des exemples avant de créer leur carte. |
| Reprise de la dernière carte | Lecture locale du projet et dessin si une carte existe | Adaptée aux retours. La préférence explicite et les cartes récentes couvrent déjà ce besoin. |

À titre d’ordre de grandeur, deux projets locaux de démonstration pèsent 2,81 Mo (`mont.muproj`) et 20,20 Mo (`carcassonne.muproj`). Ce sont des tailles de fichiers, hors compression réseau. Aucun temps de chargement sur appareil réel n’a été mesuré.

## Portée et contrôle

Le critère retenu par [startupPlan](../../web/src/v2/startup.ts) est l’absence de sauvegarde utilisable et de préférence de reprise. Il s’applique aussi après effacement des données locales. Les liens, les pages de test et les ouvertures de projets gardent leurs propres choix.

[Le démarrage de V2](../../web/src/v2/page/bootstrap.ts) peut préparer le moteur sur une machine adaptée. La génération du premier monde attend une action. Avec la reprise activée, l’application rouvre le monde sauvegardé ou reconstruit sa recette. Sur mobile sans préférence, elle propose de reprendre une carte quittée depuis moins de 30 minutes. Jusqu’à [quatre cartes récentes](../../web/src/v2/recentMaps.ts) restent accessibles selon l’espace de stockage local.

[Les tests de démarrage](../../web/tests/v2/startup.test.ts) vérifient la recette, la présence d’au moins un village prévu et les priorités de reprise. Le parcours `first` utilise le mode de test qui contourne le choix initial. Pour vérifier ce dernier visuellement, ouvrir V2 sans paramètres dans un profil vierge et contrôler que le bouton de génération reste disponible avant tout calcul de carte.
