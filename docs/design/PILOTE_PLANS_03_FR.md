# Plans nus · itération 3

[Ouvrir la version 3](http://127.0.0.1:5300/v2.html?atelier=1&plans=1&lang=fr) · [Comparer avec la version 2](http://127.0.0.1:5299/v2.html?atelier=1&plans=1&lang=fr)

## Parcours de vérification

1. Sur le caravansérail, regarder au RDC le garde-manger desservi par la cuisine. Au premier, les arcs des portes doivent se trouver à l’intérieur des chambres, quelle que soit l’orientation du mur. Cette modification concerne le dessin du plan 2D.
2. Choisir **Caravansérail · cave**. Au RDC, cliquer sur **+ Étage**. Le nouveau niveau reprend le contour et génère un plan indépendant. **Répéter les niveaux** reste la commande de copie.
3. Cliquer sur **+ Cave**. Le nouveau sous-sol se place sous le plus bas existant. Les caves n’ont ni porte de rue ni fenêtre. Les galeries distribuent les réserves et les escaliers reprennent les cages du bâtiment. Pour commencer sous une seule aile, sélectionner le bloc dans **Volumes** puis **Cave sous cette aile**.
4. Relancer le tirage. Vérifier les portes, les niveaux conservés et les paliers dans les deux sens. Annuler avec Ctrl+Z. Verrouiller un niveau avant la relance pour conserver son intérieur. Le symbole ◆ repère les niveaux protégés.
5. Essayer aussi **Maison · cave et étage** et les petites maisons. Une cave exiguë peut être une seule réserve avec son escalier.

## Portée

Les profils Rust du caravansérail et des maisons à étage génèrent les niveaux supplémentaires qui reprennent leurs emprises. Les autres découpes passent par les outils de l’atelier, notamment pour relier les niveaux partiels. La relance contrôle la couverture et l’accès depuis le RDC. Le contrôle complémentaire de marche du noyau Rust porte sur ses profils natifs. Les formes arbitraires et les recalages autour d’escaliers déplacés manuellement ne sont pas tous résolus.

Les escaliers privilégient un mur latéral et une extrémité lorsque les paliers restent dégagés. La trappe compacte garde davantage de liberté. Les latrines sur cour sont dans l’aile du caravansérail. Une cabane indépendante devra disposer d’une emprise extérieure autorisée.

Le lancement depuis la racine se fait après réservation des compilations avec `pwsh -NoProfile -File web/scripts/atelier_pilot.ps1 -Preview`. La sortie locale est dans `web/out/atelier/pilot-v3`. Les scripts de test de la [première fiche](PILOTE_PLANS_01_FR.md) suivent le nouveau port. Le commit précédent est `c4c50d860`. Le pilote utilise son propre brouillon de session et ne transfère rien à la carte.
