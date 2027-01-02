# Forest pictures

Every picture here is drawn by the scripts of this repository. No outside model or texture is used.

| File | Made by | Holds |
| --- | --- | --- |
| `species/<name>.webp`, `-compact`, `-small` | `scripts/bake_forest_species.mjs` | the species but the fir, grown by `scripts/forest_species.mjs` and `scripts/forest_stems.mjs` from the traits in `scripts/forest_traits.mjs`, which name their sources |
| `species/species.json`, `species/sprays.bin` | `scripts/bake_forest_species.mjs` | proportions and bark; boughs and sprays of the near trees |
| `town-plans.webp` | `scripts/bake_forest_species.mjs`, last | the crowns of the flat map |
| `looks.json` | by hand | heights and sides of the pictures, and the constants the scripts share with the shaders |

The fir is modelled in the shader (`treeCrown.ts`); `scripts/forest_fir.mjs` draws its crown from above. Commands are at the top of each script. Run `bake_forest_species.mjs` last. Chrome's WebP encoder may change bytes between versions.

`web/src/render/vegetation/species.ts` numbers the species, and `stands.json` beside it says which of them stand where. Its tables named after a climate and a plant take the place of that climate on the maps of some peoples: cacti in the dry Americas, tree euphorbias in eastern and southern Africa and in Rajasthan.

## Strips

A strip has 14 cells of 256, 128 or 64 pixels; the graphics budget decides the size. A climate zone loads the strips of its own species only, one row each (nine at most: 42, 10.5 or 2.6 MiB in RGBA8 with mipmaps), and frees them when the zone changes.

For the grown species, cells 0 to 10 show the whole tree from several heights and sides, cell 11 the crown from straight above, cell 12 the same without leaves, cell 13 one spray. In the foliage of cells 0 to 11 green is the tone; the shares of red and blue say how far the leaves face the right and the top of the picture, so that the scene's sun lights each lobe. Bark keeps red above green. Trees taller on screen than a picture has pixels give way to their own boughs and sprays (`forestSprays.ts`, `treesNear.ts`), lit the same way.

Cacti and tree euphorbias are stems alone; a pad of a prickly pear and a piece of a palm frond count as sprays.

## Flat map

`town-plans.webp` has cells of 256 pixels in 8 columns: a cell per species number, then (`PLAN_CELLS`) the second fir and the crowns without leaves. The ground and the town stamps read the facing of the leaves from it, as the standing trees do, so that a crown keeps its light when the view tilts.
