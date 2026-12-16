# Ouvrir une ville à une étape de sa croissance

V2 · 16 décembre 2026 · [Croissance urbaine, E35](CROISSANCE_URBAINE_V2_FR.md)

## Ce qui fonctionne

Pour explorer une ville déjà travaillée, ouvrir son **projet .muproj**. Dans Cités, choisir « Parcourir la croissance ». Le plan simplifié réagit au curseur sans solliciter le moteur. « Appliquer à la ville » recalcule et installe l’étape. Enregistrer pour la retrouver à la prochaine ouverture.

Pour demander au studio une ville à une population donnée depuis FMG, conserver le même bourg, la même graine et les mêmes données physiques. Fournir les populations en habitants. Exemple pour deux dates de Brackenford avec une histoire de 200 à 20 000 habitants.

- [Ouvrir à 2 000 en local](http://127.0.0.1:5184/embed.html?lang=fr&seed=12340007&name=Brackenford&cultureBase=English&coast=0&river=0&populationFrom=200&populationTarget=20000&population=2000)
- [Ouvrir à 15 000 en local](http://127.0.0.1:5184/embed.html?lang=fr&seed=12340007&name=Brackenford&cultureBase=English&coast=0&river=0&populationFrom=200&populationTarget=20000&population=15000)

Le lien `embed.html` ouvre le studio. Ajouter `preview=1` pour l’aperçu intégré. Le même contrat est accepté dans le JSON du bourg importé depuis le bouton Azgaar FMG ou transmis dans le fragment `#burg=` encodé par URLSearchParams.

```json
{
  "format": "fmg-burg-v1",
  "i": 7,
  "name": "Brackenford",
  "mfcgSeed": "12340007",
  "culture": { "base": "English" },
  "populationFrom": 200,
  "populationTarget": 20000,
  "population": 15000
}
```

| Champ | Interprétation |
| --- | --- |
| `population` | Population à afficher, fournie par FMG. Sans les deux autres champs, l’import habituel reste inchangé. |
| `populationFrom` | Population du noyau à conserver. Avec ce seul complément, la ville est construite de l’origine à la population demandée. |
| `populationTarget` | Borne finale facultative. Pour consulter plusieurs dates d’une même ville, fixer cette valeur et ne changer que `population`. Elle dimensionne le site, le relief, les choix automatiques de culture et de forme ainsi que l’emprise d’import. |

Les bornes sont entières, distinctes et croissantes de 1 à 5 000 000. La valeur demandée peut être égale à l’une des bornes. Un hôte qui fait varier la cible en même temps que la population peut déplacer le site. Il doit aussi conserver la même version du moteur, la graine explicite, les options, le relief, les traces de côte, le réseau et la culture pour une comparaison reproductible.

### Région avec plusieurs bourgs

Le lecteur `.map` accepte les mêmes deux champs supplémentaires par entrée de `pack.burgs`. Les deux bornes sont **toujours en habitants**. Dans le format brut, `burg.population` reste en points FMG et suit la conversion du fichier (échelle × urbanisation). L’export `fmg-burg-v1` convertit cette valeur en habitants. Une intégration doit écrire les champs optionnels pour les transmettre. Les anciennes cartes ne permettent pas de deviner une population d’origine.

Garder le même cadrage et les mêmes bornes pour tous les bourgs. L’import choisit `main` d’après la cible puis l’identifiant en cas d’égalité. Les suivants sont identifiés par `fmg:<id>`. Cela stabilise les clés quand les populations actives se croisent. Une ville sans historique utilise sa population courante pour ce tri. Dans la phase urbaine, la place occupée par les voisins peut toujours modifier les extensions. Une modification du recadrage ou des bornes constitue une nouvelle implantation possible.

### Projets et recettes

La clé d’un lieu relie le projet à ses données de génération. Pour le bourg principal de l’exemple, la recette contient les champs suivants, à intégrer dans un projet complet.

```json
{
  "urban": { "local": { "main": { "growth": { "from": 200, "target": 20000, "at": 15000 } } } },
  "local": { "main": { "population": 15000 } }
}
```

- [setTownGrowth](../web/src/v2/townGrowth.ts) synchronise les deux valeurs. À l’arrivée, `at` est omis. Dans une suite de transitions, `from` représente le départ du dernier tronçon. Les plans antérieurs sont dans le projet.
- Le [plan régional](../web/src/v2/regionSettings.ts) utilise la population de placement de la liste. La [population urbaine](../web/src/v2/townNeighbours.ts) utilise l’étape demandée. Les portées du voisinage sont recalculées.
- Le [générateur](../web/src/v2/rustUrban.ts) conserve dans la ville native `growthSource`, son dessin, sa clé, son empreinte et les plans antérieurs retenus. Le [choix du plan](../web/src/v2/townTimeline.ts) reprend le dessin du palier ou celui d’amont. Le projet binaire embarque également la ville active et les modifications. Les budgets par ville sont de 8 Mio pour les anciens plans supplémentaires et 4 Mio pour le dessin simplifié de destination.
- Un lien, une recette JSON et le code court ne transportent pas le monde construit. Le code court ne représente pas les bornes. Une ouverture à froid à 15 000 dessine l’origine puis la ville de 15 000. Elle ne calcule pas aussi la destination à 20 000. Tant que le dessin final manque, l’aperçu indique le plan le plus proche au-delà du dernier état connu.
- Une ouverture depuis FMG reconstruit un projet. Pour retourner dans une ville modifiée à la main, conserver son `.muproj`. Pour une future synchronisation, associer le couple (identifiant permanent de carte FMG, identifiant du bourg) à la clé de lieu du projet. Charger ce projet puis changer les étapes sur une copie de la recette, en une seule demande groupée pour les villes concernées. Valider toutes les protections avant de publier le résultat. Cette fusion dans un projet existant reste à développer.

## Éditions datées, proposition à implémenter

### Une église fondée à 15 000 habitants

Aujourd’hui, changer le type dans [l’inspecteur](../web/src/v2/page/houseInspector.ts) écrit un usage forcé de **parcelle**. Plusieurs bâtiments peuvent être concernés. Les déplacements et protections sont des [modifications de bâtiment](../web/src/v2/edits.ts). Ces deux familles sont permanentes. Lors d’un changement de plan, le moteur refuse une correspondance incertaine avec les anciens identifiants. Protéger la maison ne date pas la fondation de l’église.

Proposition pour une ville qui passe de 200 à 20 000 habitants. Après application du palier 15 000, une conversion crée par défaut un événement « Église à partir de 15 000 ». Un repère dans le curseur donne accès à son détail et à sa suppression. L’utilisateur peut choisir « Toute l’histoire » pour une correction permanente. Les projets antérieurs conservent leur sémantique actuelle.

| Population active | Résultat |
| --- | --- |
| 14 999 | Le programme normal s’applique. Aucune réservation, protection ni maison déplacée par cette église. |
| 15 000 | La parcelle choisie reçoit l’église. La fondation est inclusive. |
| 20 000 | Le site est réservé avant densification, avec son accès. Le programme tient compte de l’édifice existant. |
| Retour à 200 puis à 15 000 | Le même événement disparaît puis revient. Il ne peut pas produire une seconde église par répétition. |

### Intégration proposée

1. **Porter l’intention dans le projet.** Ajouter une liste versionnée par lieu et par histoire, indépendante des instantanés et du cache des huit Mio. Conserver un identifiant d’événement, une référence de branche, le palier de début inclus, une fin facultative exclue et l’opération métier. Les corrections suivantes de l’église se rattachent à cet identifiant. Une simple consultation du curseur ne crée aucun événement.
2. **Ancrer l’emplacement au moment de la fondation.** Conserver la filiation de l’îlot et de la parcelle, le contour de référence, un point intérieur, la façade, la desserte et l’identité du bâtiment d’origine. Conserver l’emprise validée de l’église et sa graine si l’auteur veut garder l’édifice lui-même. Une contrainte de rôle seule autoriserait son remplacement par une autre architecture.
3. **Sélectionner avant de générer.** Déterminer les événements actifs à partir de l’étape demandée, même pour un saut direct. Partir d’un plan antérieur neutre ou d’un palier dont la liste d’événements correspond. Une ville antérieure ne doit pas hériter d’une place vide, d’une rue ou d’un édifice issus d’un futur changement. Le dessin simplifié affiche d’abord un repère de fondation.
4. **Réserver puis affecter.** Réserver le site avant découpage des lots. Résoudre d’abord la filiation, puis le recouvrement, la façade et l’accès. Accepter une subdivision seulement si le site reste intégralement disponible. Après découpage, traduire l’événement en affectation du lot courant. Vérifier place utile, accès, compatibilité du rôle et décompte des équipements. En cas d’ambiguïté, garder la carte précédente et proposer de rattacher ou de suspendre l’événement. Ne jamais choisir arbitrairement la maison la plus proche.
5. **Sauvegarder et invalider localement.** Inclure l’empreinte des seules contraintes actives dans les clés des étapes concernées. Si l’emprise change, reprendre au découpage ou au plan selon l’impact. Sinon reprendre au programme. Invalider les aperçus concernés. Conserver une base sans événements et appliquer chaque événement une seule fois, sans recalculer la ville à toutes les dates intermédiaires.
6. **Préparer le déclin.** Sur la croissance monotone, le seuil de population suffit pour naviguer. Pour le futur déclin, identifier le tronçon et le sens du parcours. Revoir la ville avant la fondation diffère de la voir retomber à 14 999 habitants après sa fondation. Dans le deuxième cas, l’église existe encore sauf abandon, destruction ou changement explicite.

### Recette de validation

Comparer les ouvertures directes, les parcours aller-retour et la sauvegarde à 14 999, 15 000 et 20 000. Vérifier une seule église sur le bon site et l’absence de trace avant sa fondation. Tester la division du lot, une route nouvelle, une parcelle indisponible, deux événements successifs sur le même site et deux villes dont les paliers diffèrent. Mesurer les appels au moteur. Aucun événement inactif ne doit déplacer la ville voisine ni provoquer une seconde génération complète.
