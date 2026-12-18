# Natural map brushes

Generated with the built-in ImageGen tool on 2026-10-05, at the user’s explicit request. The untouched transparent RGBA originals and full generation/edit prompts are stored here. No manual pixel edits. Both atlases are 1254×1254, a 6×6 grid with 209×209 cells; symbols crop whole cells and keep their original alpha.

Vegetation rows: temperate, forest, desert, steppe, tropical, tundra. Column species are specified in prompts.json. Vegetation v2 corrects the birch (0,2) and steppe acacia (3,0) to overhead views. Terrain rows: dunes, rocks, grass, reeds, garden plants, crops.

Payload: 3497089 PNG bytes; base64 adds about one third. Only the main bundle embeds the URI literals. SVG exports embed each atlas once; classic exports contain no brush image.

{
  "biome-vegetation-v2.png": {
    "bytes": 1625224,
    "sha256": "af7a51b3d7cd4549ca68c1fdf5360eeb1cfbc53261331953646fdf091b927706"
  },
  "terrain-cultivation-v1.png": {
    "bytes": 1871865,
    "sha256": "889759ad696b9ace262b73236ab114bc202c1d8f215ae959cd77dec49dbee3c4"
  }
}

# Building and road materials (textured view)

`materials/albedo.webp`, `materials/normal.webp`, `materials/materials.json`: 256×256 tiles (vertical strip, LANCZOS downscale of the 1K maps) of CC0 PBR sets from [Poly Haven](https://polyhaven.com/) and [ambientCG](https://ambientcg.com/), built by `scripts/pack_building_textures.py` from `assets/materials/buildings` (sources and per-set provenance in `catalog.json`). Cover/wall/road → layer mapping is in `materials.json`. Loaded lazily, only when "Matières texturées" is on.

# Illustration brush families (round il5, 2026-11-08)

Runtime sheets in `fantasy/families/runtime/` (manifest entries added by `fantasy/families/pack_runtime.py`, 192 px cells, tight alpha rects, ink half then colour half):

- `peaks.webp`: from the existing `fantasy/families/mountains.png` (alpine peaks; ink cells 0-7, colour cells 8-15). Top relief tier.
- `shrubs.webp`: from the existing `fantasy/families/shrubs.png` (colour only, see `shrubs.prompt.md`); the ink half is derived (grey, contrasted) by `pack_runtime.py --color-only`.
- `foothills.webp`, `heath.webp`, `woodland.webp`: new atlases `fantasy/families/{foothills,heath,woodland}.png` (1256×1256 RGBA, 4×4, ink rows 0-1, colour rows 2-3), generated with the Codex CLI built-in image generation tool from the prompt `fantasy/families/new-il5.prompt.md` (result note `new-il5.result.md`). Foothills sit between ridges and hills; heath is uncultivated ground cover; woodland clumps carry the forest mass at a distance.
- Orchard placement uses the existing `broadleaf.webp` single round trees: ink cells 0, 1, 4; colour cells 8, 9, 12 (zero-based). The `orchards.webp` cells are multi-tree scenes and are excluded from orchard brushes. No bitmap assets were changed; crowns are 5–8 m on a parcel-aligned 9 m grid.

# Illustration massifs and downs (2026-11-09)

Runtime sheets `fantasy/families/runtime/massifs.webp` (8 mountain massifs; cells 6-7 snow-capped) and `downs.webp` (4 hills): the large landforms of the Illustration style, drawn from 700 m to 4.5 km (massifs) and 400 m to 2 km (downs) wide, so they are kept at high resolution (colour cells 1536 px wide, the derived grey ink half at half that).
Source: generated on 2026-11-09 with the Codex CLI built-in image generation tool, at the user's request: one transparent RGBA image per landform in `fantasy/families/massifs-source/` (`massif-01..08.png`, `hill-01..04.png`), with the request prompt `prompt.md` and Codex's report `codex-result.md`. Codex upscaled and padded the generator's originals to 1152 px high; no manual pixel edits.
Packing: `python -I fantasy/families/pack_runtime.py --singles massifs massifs-source/massif-0{1..8}.png` and `--singles downs massifs-source/hill-0{1..4}.png` (alpha-bound crop, shelf-packed, manifest entry). The former relief sheets (`hills`, `mountains`, `snow-mountains`, `peaks`, `foothills`) are no longer drawn.

# Parchment symbols (ink and wash masks)

`parchment-symbols.json`: 16 cells of 64×64, two 8-bit masks per pixel (ink, wash), zlib + base64, 43.5 KB. Drawn by `parchmentSymbols.ts` for the parchment meadow, pasture, marsh and heath symbols; the colours come from the palette at draw time (biomes, seasons).
Source: generated on 2026-11-08 with the Codex CLI built-in image generation tool (transparent RGBA, 1254×1254, 4×4 cells), at the user's request. Original, request prompt and Codex's report with the exact image prompt: `parchment-symbols-source/` (`parchment-symbols-raw.png`, `prompt.md`, `codex-result.md`). Not shipped in the bundle.
Cells, row by row: grass tufts (0–3), reeds (4–7), heath cushion, scrub, small bushes, gorse (8–11), round crown, orchard crown, stones, boulder (12–15).
Packing: `python -I web/scripts/pack_parchment_symbols.py <raw.png> <out.json> [preview.png]`. The generator's soft alpha carries red and yellow fringes, so only masks are kept: ink = alpha × darkness, wash = remaining pale alpha; RGB is dropped. No manual pixel edits.

# Parchment trees (ink and crown masks)

`parchment-trees.json`: 36 cells of 96×96, two 8-bit masks per pixel (ink strokes, crown fill), zlib + base64, 292 KB. Drawn by `canopy.ts` (through `parchmentTrees.ts`) for the parchment woods, orchards and lone trees, in 2D and on the 3D drape; the palette tints, shades and casts the shadow at draw time.
Source: generated on 2026-11-08 with the Codex CLI built-in image generation tool (black ink on white, 1254×1254, 6×6 cells), at the user's request. Original, request prompt and Codex's report with the exact image prompt: `parchment-trees-source/` (`parchment-trees-raw.png`, `prompt.md`, `codex-result.md`). Not shipped in the bundle.
Cells, row by row: broadleaf crowns (0–17), fruit trees (18–23), plan-view conifers (24–26), side-view firs (27–29), clumps of two or three crowns (30–35). Cells 8, 14, 20 and 34 have open outlines and are not used.
Packing: `python -I web/scripts/pack_parchment_trees.py <raw.png> <out.json> [preview.png]`. Ink = darkness of the strokes; fill = holes of the closed ink mask; RGB dropped. No manual pixel edits.

# Lot Trees (painted map, 2026-12-01)

Generated on 2026-12-01 with the Codex built-in ImageGen tool at the owner's request. Each of the 156 selected crowns came from its own image generation call, using a tree crop from the owner's `Ref_illustrate.png` as a style reference. The untouched 1254×1254 transparent originals (150 MB) are kept outside the repository, in the owner's asset archive `magna-urbis-assets/painted-trees-originals/<type>/`; their SHA-256 hashes are in the manifest. Only the 256 px masters are committed. The exact selected prompts and reference crop names are recorded by type and variant. [Lot Trees prompts](painted-trees/prompts.json)

The CPU asset builder trims faint alpha noise and recentres each crown in a 256×256 cell with a 218 px longest span. It converts source colour to Rec. 709 luma, uses the 15th and 90th percentiles to scale the foliage values, and balances shade to a coverage-weighted mean of 0.60. Edge distance and the darkest supported clump pigment produce the black ink mask. Both masters share the same crop and alignment. The renderer multiplies the neutral shade by a tint, composites the ink on top, and can use shade alpha to cast a separate shadow. [Asset builder](painted-trees/build_assets.py)

The manifest records the alpha bounds in the same `[x, y, width, height]` convention as the existing family packer. It also records nominal crown radii, suggested tints, biome and culture assignments, and the original PNG hashes. The 256, 48, and 18 px tint proofs and the forest mock are under `web/out/one-backend/lot-trees/`. [Lot Trees manifest](painted-trees/manifest.json)

# Vegetation biome specimens (2026-12-18)

`vegetation/sheets/biome-cold.png`, `biome-wet.png`, `biome-tropical-dry.png` and `biome-scrub.png` (1774×887 RGBA, four columns, plan view over side view) were generated on 2026-12-18 with Codex (Sol) using the built-in GPT Image tool, at the owner's request, with transparent output. The style references were `sheets/inked-acacia-olive-winter.png` and `painted-inked-billboards.png`. Codex's `prepare_sheets.py` kept the generated alpha. It removed faint fringe pixels, cropped by alpha, centred the plans and anchored the profiles 24 px above each cell's bottom. It made no other pixel edits. The exact prompts, the takes that were used and the raw generations are in `web/out/render-tasks-2026-12-18/codex/` (`REPORT.md`, `raw/`).

Columns, left to right, and brush ids: cold = birch A and B, dwarf shrub A and B (32, 33, 46, 47); wet = willow A and B, mangrove A and B (38, 39, 36, 37); tropical-dry = rainforest tree A and B, succulent A and B (34, 35, 40, 41); scrub = thorn bush A and B, grass tussock A and B (42, 43, 44, 45).

Packing: `python crowns.py` grows the crown atlases to three brush rows (48 cells) and the billboards to six rows. Its `pack_authored_pairs` writes each plan into the crown cells of every level and each profile into the 128 px billboard cell, for the Painted, Painted map 2 (inked) and Parchment atlases. Cells 0 to 31 stay byte for byte. The six inlined atlas PNGs grow from 2.37 MB to 3.55 MB.
