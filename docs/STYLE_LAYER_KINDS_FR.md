# Couches des styles : types d’entrée et de sortie

Généré à partir des recettes de style résolues (`web/src/render/style/layerKinds.ts`, vue inclinée, réglages par défaut). Ne pas modifier : lancer `UPDATE_STYLE_LAYERS=1 npx vitest run tests/render.styleLayerKinds.test.ts` depuis `web/`. Le test échoue quand ce tableau s’écarte des recettes.

*Raster* : MNT, champ forestier, grille des tenures, plans de matériau. *Vecteur* : anneaux d’occupation du sol, routes, eau, plan de ville. *Multi-source* : produits qui joignent plusieurs propriétaires (occupation, régime des eaux, instantané de végétation). *Bruit* : hachages de treillis à graine. Sorties : tuiles ou drapé *raster*, remplissages, traits et texte *vecteur*, tampons et marques de *brosse*, relief, volumes et arbres instanciés *3D*. Chaque couche figure telle qu’elle dessine une fois allumée (arbres 3D, plantes de berge et grotte suivent les réglages et la carte).

| Couche | Entrée → sortie | Styles |
|---|---|---|
| Sol | raster + bruit → raster + 3D | Minimal, Atlas, Cadastre, Topographique, Illustration |
| Sol | raster + multi-source + bruit → raster + 3D | Satellite, Satellite peint, Carte peinte, Parchemin |
| Eau | multi-source → raster + vecteur | Minimal, Atlas, Cadastre, Topographique, Satellite, Satellite peint, Carte peinte, Parchemin, Illustration |
| Occupation du sol | vecteur → vecteur | Minimal, Atlas, Cadastre, Topographique, Satellite, Satellite peint, Carte peinte, Parchemin, Illustration |
| Routes et courbes | vecteur → vecteur | Minimal, Cadastre, Satellite, Satellite peint, Carte peinte, Illustration |
| Routes et courbes | raster + vecteur → vecteur | Atlas, Topographique, Parchemin |
| Tampons de brosse | raster + multi-source + bruit → brosse | Illustration |
| Plan de ville | vecteur → vecteur | Minimal, Atlas, Cadastre, Topographique, Carte peinte, Parchemin, Illustration |
| Plan de ville | vecteur → raster + vecteur | Satellite, Satellite peint |
| Bâtiments | vecteur → 3D | Minimal, Atlas, Cadastre, Topographique, Satellite, Satellite peint, Carte peinte, Parchemin, Illustration |
| Arbres debout | raster + multi-source + bruit → 3D | Minimal, Atlas, Cadastre, Topographique, Satellite, Satellite peint, Carte peinte, Parchemin, Illustration |
| Plantes de berge | multi-source + bruit → 3D | Minimal, Atlas, Cadastre, Topographique, Satellite, Satellite peint, Carte peinte, Parchemin, Illustration |
| Grotte | raster + bruit → 3D | Minimal, Atlas, Cadastre, Topographique, Satellite, Satellite peint, Carte peinte, Parchemin, Illustration |
| Texte | vecteur → vecteur | Minimal, Atlas, Cadastre, Topographique, Satellite, Satellite peint, Carte peinte, Parchemin, Illustration |
| Habillage | vecteur → vecteur | Minimal, Atlas, Cadastre, Topographique, Satellite, Satellite peint, Carte peinte, Parchemin, Illustration |
