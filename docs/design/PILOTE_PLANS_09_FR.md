# Atelier des bâtiments · planches 09

[Planches](http://127.0.0.1:5303/v2.html?atelier=1&plans=1&lang=fr&planches=1) · [Atelier](http://127.0.0.1:5303/v2.html?atelier=1&plans=1&lang=fr)

## Relire

Choisir la culture, la richesse et éventuellement une fonction. Le premier écran montre un caravansérail, une auberge et un château européen. Les flèches avancent par trois fonctions. Le filtre **Usages locaux** suit les fonctions proposées par MU pour la culture choisie. **Toutes les fonctions** permet aussi de vérifier les associations inhabituelles.

Chaque colonne garde sa graine de bâtiment. Les cinq graines sont 631, 1763, 3251, 4789 et 7919. Elles sont communes à toutes les planches. La parcelle est celle conseillée pour la fonction et la culture. La variante est automatique. L'échelle de la caméra s'adapte à chaque enveloppe. Comparer les dimensions en mètres dans la marge.

**Coupe du RDC** retire les toits et les niveaux supérieurs. Un clic sur une vue réussie ouvre une copie dans un nouvel onglet de l'atelier avec ses plans. Les modifications restent dans cet onglet. Un plan refusé conserve sa case, son diagnostic et si possible une vue de l'extérieur. Il ne peut pas être validé. Un avertissement de programme réduit signale une fonction qui n'a pas trouvé sa place.

**✓** valide et **×** demande une correction. Cliquer à nouveau annule le choix. **Valider la ligne** conserve les refus et les avis existants. Un commentaire peut aussi être enregistré seul. Le compteur concerne la culture et la richesse affichées. **Exporter les avis** regroupe toutes les décisions et tous les commentaires de cette version dans un JSON. Ces données restent dans IndexedDB sur le navigateur et l'origine utilisés. Les exporter avant de changer de machine ou d'effacer les données du navigateur.

**Imprimer** produit la planche affichée. Copier l'adresse permet de retrouver la sélection, la page et la vue, sans partager les avis.

## Reproduire

Le tirage est celui d'une graine explicitement saisie dans l'atelier. La grille ne saute ni les doublons ni les échecs. Le générateur peut tester plusieurs distributions intérieures pour une même enveloppe. Les plans restent soumis aux contrôles de circulation du pilote. Un seul rendu WebGL sert successivement à toutes les vignettes. Le cache conserve au maximum 30 dessins en mémoire.

Les 694 fonctions et 115 cultures du catalogue donnent 399 050 cas pour une richesse. La grille les calcule à la demande. Le test `tests/atelier/sheetReview.test.ts` vérifie les tailles de parcelle et les filtres. Il ne certifie pas les plans.

Après démarrage du pilote, exécuter `node scripts/atelier_sheets_check.mjs` depuis `web` sur le créneau de capture. La variable `ATELIER_SHEET_SAMPLES=1` ajoute quatre planches PDF à la planche de départ. Le rapport du navigateur distingue les échecs du moteur des erreurs d'affichage et des erreurs d'enregistrement.
