"""Fill the specks left in the broadleaf billboards where their drawing's white background showed through the leaves.

Run with Python, Pillow and NumPy; the sheets next to this file are corrected in place. Running it again changes nothing.
Only the broadleaves of the first row are touched: the blossom and the pale bark of other specimens are meant to be light.
"""

from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).parent
CELL = 128
BROADLEAVES = 4


def clean(path):
    image = np.asarray(Image.open(path).convert('RGBA')).copy()
    filled = 0
    for cell in range(BROADLEAVES):
        tile = image[:CELL, cell * CELL:(cell + 1) * CELL]
        rgb, solid = tile[..., :3].astype(float), tile[..., 3] > 40
        # Leaves and bark are both warm, blue well under red and green. The background is neutral.
        speck = solid & (rgb[..., 2] > 0.86 * rgb[..., :2].max(axis=-1)) & (rgb.mean(axis=-1) > 75)
        grown = speck.copy()
        for y, x in np.argwhere(speck):
            # Its blurred rim: paler and greyer than the leaves around.
            area = (slice(max(0, y - 1), y + 2), slice(max(0, x - 1), x + 2))
            grown[area] |= solid[area] & (rgb[area][..., 2] > 0.74 * rgb[area][..., :2].max(axis=-1))
        for y, x in np.argwhere(grown):
            area = (slice(max(0, y - 3), y + 4), slice(max(0, x - 3), x + 4))
            good = (tile[area][..., 3] > 200) & ~grown[area]
            if good.any():
                # A gap between leaves is in the shade.
                near = rgb[area][good]
                tile[y, x, :3] = near[np.argsort(near.sum(axis=1))[len(near) // 3]]
                filled += 1
    if filled:
        Image.fromarray(image).save(path, optimize=True)
    print(path.name, filled)


for name in ('painted', 'painted-inked', 'paper'):
    clean(ROOT / f'{name}-billboards.png')
