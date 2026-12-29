# Plans nus · itération 2

[Tester l’itération 2](http://127.0.0.1:5299/v2.html?atelier=1&plans=1&lang=fr) · [Comparer avec l’itération 1](http://127.0.0.1:5298/v2.html?atelier=1&plans=1&lang=fr)

## Relancer le caravansérail

Choisir **Nouveau plan nu**, rétablir la graine 2 et relancer deux fois. L’entrée est en bas du plan.

| Graine | Salle et cuisine | Atelier | Écurie et sellerie |
|---|---|---|---|
| 2 | À gauche | Au fond | À droite |
| 3 | Au fond | À droite | À gauche |
| 4 | À droite | À gauche | Au fond |

Les trois groupes changent d’aile selon la place pour les six boxes et leur allée. La salle reste reliée à la cuisine. Les accès de service, les dessertes de l’atelier et les subdivisions changent aussi. Les affectations des trois groupes suivent un cycle de six permutations sur cet exemple, dont le départ et le sens dépendent du bâtiment. Les coupes intérieures varient au-delà du cycle. Les volumes, l’accueil et les deux zones d’escalier restent imposés par la forme du cas.

## Conserver une modification

1. Au premier étage, choisir une chambre et changer son sol. L’étage est protégé automatiquement. Relancer et comparer le rez-de-chaussée. Les volées conservent leurs positions du tirage d’origine.
2. Pour rendre l’étage modifiable par le générateur, ouvrir **Intérieur → Plan du niveau → Déverrouiller**. Le plan reste en place jusqu’à la prochaine relance. Si tous les étages sont verrouillés, la relance conserve le plan.
3. Sur la maison de 6 × 8 m, choisir **Volumes**, changer la hauteur et agrandir la surface de 10 %. Relancer. Le dessin et les réglages sont repris du bâtiment ouvert. Ctrl+Z ramène à l’état précédent.
4. Changer de cas charge un autre exemple. Une relance incompatible avec la forme ou les étages protégés échoue sans remplacer le brouillon. Le moteur pilote reste limité aux profils de la première itération. Le témoin MU reprend les formes que le moteur habituel accepte.

Les modifications de pièces verrouillent l’étage entier. Le pilote ne redistribue pas encore le reste d’un étage autour d’une pièce isolée. L’essai utilise un brouillon par onglet et un port distinct. L’atelier public reste sur le moteur habituel.

## Reproduire

Depuis la racine et après réservation dans `BUILD_COORDINATION.md`, utiliser `pwsh -NoProfile -File web/scripts/atelier_pilot.ps1 -Preview`. Le serveur local écoute sur 5299. Les vérifications de la [fiche précédente](PILOTE_PLANS_01_FR.md) utilisent maintenant le répertoire `web/out/atelier/pilot-v2`. La première itération correspond au commit `dd3498488`.

Les 96 graines des six exemples passent les contrôles du pilote. Sur les cas à étages, le test WASM verrouille tour à tour chaque niveau sur 16 graines après sérialisation JSON, soit 112 relances. Sur trois séries de 20 000 maisons et boutiques synthétiques avec cinq workers chauds, la médiane mesurée est de 8 993 plans/s. Le caravansérail seul prend 6,71 ms en médiane sur 256 graines. Le rendu et le mobilier restent hors mesure.
