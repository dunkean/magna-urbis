# Satellite forest source

The six tree forms in `crowns.webp` and `crowns-compact.webp` are generated offline with Daniel Greenheck's [EZ Tree](https://github.com/dgreenheck/ez-tree) 1.1.0, MIT. The generator, species presets, leaf and bark textures come from the upstream npm package. Its license accompanies the atlas in [`licenses/ez-tree.txt`](../../../ui/public/licenses/ez-tree.txt). The rendering tool uses [Three.js](https://threejs.org/) 0.167.1 at preparation time only. Neither package is needed at runtime.

Rebuild from the web directory using the commands in `scripts/bake_forest.mjs`. Seeds, branching, growth and camera settings are in that script. Pixel results can differ between GPU drivers and Chrome WebP encoders.

Each row contains one tree. The columns hold three mutually perpendicular projections, each split into three depth intervals followed by an unsplit profile. The last column contains a periodic tile of actual branch textures for the closest views. Each cell measures 256 pixels per side, or 128 when the remaining GPU budget cannot fit the full sheet (26 MiB vs 6.5 MiB including mipmaps). Both uploads are optional. The bake shades the foliage by sky exposure. The client adds time of day, haze, seasonal colours and relief. The closest two meshes use the split projections and a separate tapering stem. The far mesh uses three complete profiles. All three are anchored to the root and rotate with the tree.

Use the forest atlas only for Extra satellite-style trees. Keep bare winter limbs, orchard and palm profiles and artwork for the printed styles separate. The overhead map has its own rendering path.
