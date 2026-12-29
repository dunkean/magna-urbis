# Cliff relief

These are the unmodified OpenGL normal maps from Poly Haven under [CC0 1.0](https://polyhaven.com/license). Vite serves them locally. Colour stays in the map's own terrain material.

| Source | Authors | Original download | SHA-256 |
| --- | --- | --- | --- |
| [Cliff Side](https://polyhaven.com/a/cliff_side) | Dario Barresi, James Ray Cock, Jenelle van Heerden | [1K JPG](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cliff_side/cliff_side_nor_gl_1k.jpg) | `28583860810a7d6d8ffddeaaff463408fc580338fd5a92c67b058207e75375a3` |
| [Marble Cliff 03](https://polyhaven.com/a/marble_cliff_03) | Amal Kumar | [1K JPG](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/marble_cliff_03/marble_cliff_03_nor_gl_1k.jpg) | `6f5e489d5a0f970b062dfd538c5d0ec4fdb0e7b3ab0872c451801ffa0f6c0232` |

The tilted Satellite shader uses the two scans at landscape scale, blending their slopes using the local ground colour before lighting. The scales are artistic choices in world metres. There is no mesh displacement. The original ground remains available during decode, on allocation failure and after a context reset.
