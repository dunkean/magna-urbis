# Satellite forest source

The six tree forms in `crowns.webp`, `crowns-compact.webp` and `crowns-small.webp` are generated offline with Daniel Greenheck's [EZ Tree](https://github.com/dgreenheck/ez-tree) 1.1.0, MIT. The generator, species presets, leaf and bark textures come from the upstream npm package. Its license accompanies the atlas in [`licenses/ez-tree.txt`](../../../ui/public/licenses/ez-tree.txt). The rendering tool uses [Three.js](https://threejs.org/) 0.167.1 at preparation time only. Neither package is needed at runtime.

Rebuild from the web directory using the commands in `scripts/bake_forest.mjs`. Seeds, branching, growth and camera settings are in that script. Pixel results can differ between GPU drivers and Chrome WebP encoders.

Each row contains one tree. The columns hold three mutually perpendicular projections, each split into three depth intervals followed by an unsplit profile. The last two columns contain interlocking branches for the close crowns and a single twig for the 24 outer shoots. Each shoot is centred on foliage sampled from the original mesh (`tips.ts`). Cells measure 256 or 128 pixels per side, depending on remaining GPU budget (28 or 7 MiB including mipmaps). If neither fits, a 64-pixel sheet uses 1.75 MiB. The bake shades the foliage by sky exposure. The client adds time of day, haze, seasonal colours and relief. The closest two meshes use the split projections and a separate tapering stem. The far mesh uses three complete profiles. All three are anchored to the root and rotate with the tree.

The Billboard 3D option selects the atlas in Satellite. Auto selects it at Extra detail. Keep bare winter limbs, orchard and palm profiles and artwork for the printed styles separate. The overhead map has its own rendering path.
