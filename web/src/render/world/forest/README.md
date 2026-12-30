# Satellite forest source

The nine tree forms in `crowns.webp`, `crowns-compact.webp` and `crowns-small.webp` are generated offline. The oaks, ash and pines come from Daniel Greenheck's [EZ Tree](https://github.com/dgreenheck/ez-tree) 1.1.0, MIT, including the generator, presets and their bark and foliage textures. Its license accompanies the atlas in [`licenses/ez-tree.txt`](../../../ui/public/licenses/ez-tree.txt). The acacias and date palms are original procedural models in `scripts/bake_forest.mjs`. They use seeded branch geometry and their own leaf masks. The bake uses [Three.js](https://threejs.org/) 0.167.1. Neither package is needed at runtime.

Rebuild from the web directory using the commands in `scripts/bake_forest.mjs`. Seeds, branching, growth and camera settings are in that script. Pixel results can differ between GPU drivers and Chrome WebP encoders.

## Row layout

Rows are numbered from zero at the top. Keep the order in sync with `forestSheets.ts` and regenerate `tips.ts` with the images.

| Row | Tree | Seed | Profile |
| --- | --- | ---: | --- |
| 0 | Medium oak | 461 | Rounded deciduous crown |
| 1 | Ash | 8167 | Narrow upright crown |
| 2 | Large oak | 763 | Heavy spreading crown |
| 3 | Table acacia | 3394 | High fork at 3.3 m and a spreading umbrella |
| 4 | Medium pine | 5619 | Low branches |
| 5 | Large pine | 703 | Higher branches |
| 6 | Forked acacia | 4403 | Low fork at 2.5 m and two lower wings |
| 7 | Tall date palm | 7829 | 9.18 m stipe with 32 fronds |
| 8 | Short date palm | 17173 | 6.4 m stipe with 37 fronds |

Acacia limbs split into secondary forks and shallow irregular pads of compound foliage. Date palm fronds emerge in a spiral around one stipe. The young central spears stand upright and the older fronds arch outward and down. Two alternating rows of folded, tapered leaflets follow each midrib. The leaflets, old petiole bases, trunk scars and hanging fruit strands all project from the same geometry in every view.

## Projection and scale

The script reports each model's height and horizontal half-extent in source units. It scales horizontal axes together to a maximum half-extent of 0.965 and places the foot at −0.97 and the highest shoot at +0.97 along the vertical axis. The client scales that frame to each planted tree. The 24 shoot centres per row in `tips.ts` come from the projected model's own foliage in local east, south and up coordinates.

Each row contains 14 cells. The first 12 hold three mutually perpendicular projections, each split into three depth intervals followed by an unsplit profile. The last two hold a periodic twig texture and one isolated shoot. The closest two meshes use the split projections and a separate tapering stem. The far mesh uses the three complete profiles. All three are anchored to the root and rotate with the tree. The bake uses the complete tree's sky exposure to shade every slice. The client adds time of day, haze, seasonal colours and relief.

The GPU budget determines the cell size. Cells of 256, 128 and 64 pixels give sheets of 3584 × 2304, 1792 × 1152 and 896 × 576 pixels, costing about 42, 10.5 and 2.625 MiB respectively in RGBA8 with mipmaps.

The Satellite town map loads only `town-plans.webp` for its yard, court, square and park stamps. The bake packs the nine complete overhead projections (column 11, counted from zero) into the first three rows in model order. The fourth row repeats the first three trees with their leaves hidden for winter. Each cell measures 128 pixels. The whole sheet takes 1 MiB with mipmaps, and the renderer uses the same planting positions, rotations and frame sizes as the standing models.

## Optional Billboard Ultra

Run the same bake command with `--ultra` to produce `crowns-ultra.webp` and its downsampled `crowns-detail.webp`. The source cutouts in `web/scripts/forest-sprigs.png` were generated with GPT Image for this project. The quadrants contain oak, ash, pine and spruce sprays. The offline baker maps them onto the original branching geometry and shades each projection from the full model. Tree seeds, billboard budgets, planting positions, overhead map stamps and the regular sheets stay unchanged.

Run the bake separately with `--models` to rebuild `near.mesh` (8.88 MiB). Each of the nine rows starts at the index offset given by the cumulative counts in the nine-word little-endian header. The concatenated uint32 indices are followed by ten signed normalised int16 components per vertex. They encode east, south, height, material, normal, sky exposure and UV divided by 16. The same row's sprig in column 13 supplies the cutout. Palm leaflets use geometry.

Billboard Ultra can replace up to 48 of the nearest visible trees within 48 metres with these models, including across block boundaries. The nearest roots have priority with a small hysteresis on distance. The meshes share the existing seasonal palette, lighting and projections. If the optional geometry fails to load, its roots stay in the billboard pass.

The Ultra sheet has 512-pixel cells (7168 × 4608, about 168 MiB including mipmaps). The renderer requests it only on explicit selection and tries the 256-pixel Ultra version before using standard art if necessary. It keeps the previous texture visible until the replacement uploads. Both the close meshes and the distant profile place the horizontal projection nearer the top of each species' crown.

The Billboard 3D option selects the atlas in Satellite. Auto selects it at Extra detail. In winter, nearby Ultra broadleaves and larches retain just the wood index range from their summer model. More distant bare limbs, orchard trees and artwork for the printed styles have their own rendering paths. Nearby Satellite plans show the same projected crowns as the orbit. From afar the forest returns to the ground material. Under heavy load, a single bounding quad reconstructs each distant tree from its three complete profiles. Only the original leafy and conifer forms add twig sprites at close range.
