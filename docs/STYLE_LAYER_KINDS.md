# Style layers: input and output kinds

Generated from the resolved style recipes (`web/src/render/style/layerKinds.ts`, tilted view, default settings). Do not edit: run `UPDATE_STYLE_LAYERS=1 npx vitest run tests/render.styleLayerKinds.test.ts` from `web/`. The test fails when this table drifts from the recipes.

*Raster*: DEM, forest field, holding grid, material planes. *Vector*: land-use rings, roads, water, town plan. *Multi-source*: products that join owners (occupation, water regime, vegetation snapshot). *Noise*: seeded lattice hashes. Outputs: *raster* tiles or drape, *vector* fills, strokes and text, *brush* stamps and marks, *3D* relief, volumes and instanced trees. Each layer is listed as it draws once switched on (3D trees, bank plants and the cave follow settings and the map).

| Layer | Input → output | Styles |
|---|---|---|
| Ground | raster + noise → raster + 3D | Minimal, Atlas, Cadastre, Topographic, Illustration |
| Ground | raster + multi-source + noise → raster + 3D | Blueprint, Satellite, Painted satellite, Painted map, Parchment, Engraving |
| Water | multi-source → raster + vector | Minimal, Atlas, Cadastre, Blueprint, Topographic, Satellite, Painted satellite, Painted map, Parchment, Engraving, Illustration |
| Land use | vector → vector | Minimal, Atlas, Cadastre, Blueprint, Topographic, Satellite, Painted satellite, Painted map, Parchment, Engraving, Illustration |
| Roads and contours | vector → vector | Minimal, Cadastre, Blueprint, Satellite, Painted satellite, Painted map, Illustration |
| Roads and contours | raster + vector → vector | Atlas, Topographic, Parchment, Engraving |
| Brush stamps | raster + multi-source + noise → brush | Illustration |
| Town plan | vector → vector | Minimal, Atlas, Cadastre, Blueprint, Topographic, Painted map, Parchment, Engraving, Illustration |
| Town plan | vector → raster + vector | Satellite, Painted satellite |
| Buildings | vector → 3D | Minimal, Atlas, Cadastre, Blueprint, Topographic, Satellite, Painted satellite, Painted map, Parchment, Engraving, Illustration |
| Standing trees | raster + multi-source + noise → 3D | Minimal, Atlas, Cadastre, Blueprint, Topographic, Satellite, Painted satellite, Painted map, Parchment, Engraving, Illustration |
| Bank plants | multi-source + noise → 3D | Minimal, Atlas, Cadastre, Blueprint, Topographic, Satellite, Painted satellite, Painted map, Parchment, Engraving, Illustration |
| Cave | raster + noise → 3D | Minimal, Atlas, Cadastre, Blueprint, Topographic, Satellite, Painted satellite, Painted map, Parchment, Engraving, Illustration |
| Text | vector → vector | Minimal, Atlas, Cadastre, Blueprint, Topographic, Satellite, Painted satellite, Painted map, Parchment, Engraving, Illustration |
| Map furniture | vector → vector | Minimal, Atlas, Cadastre, Blueprint, Topographic, Satellite, Painted satellite, Painted map, Parchment, Engraving, Illustration |
