"""Pack three transparent ImageGen sheets for each style (Pillow and NumPy).

Each sheet contains eight elevation/plan pairs in reading order. Crop rectangles
follow the artwork's gutters. Outputs are the four PNGs next to this script.
"""

from argparse import ArgumentParser
from pathlib import Path

import numpy as np
from PIL import Image


COUNT = 24
CROWN_COLUMNS, CROWN_ROWS, CROWN_CELL = 16, 2, 64
BILLBOARD_COLUMNS, BILLBOARD_ROWS, BILLBOARD_CELL = 8, 4, 128
BILLBOARD_BASE, BILLBOARD_GUTTER = 120, 8
DEFAULT_GUTTERS = (0, 160, 320, 480, 640)


def open_sheet(path, style, index):
    sheet = Image.open(path).convert('RGBA')
    # The second engraving sheet's bottom three rows sit a little above the grid.
    rows = (0, 166, 297, 452, 640) if style == 'paper' and index == 1 else DEFAULT_GUTTERS
    for row in range(4):
        columns = (0, 161, 303, 480, 640) if style == 'paper' and index == 1 and row == 1 else DEFAULT_GUTTERS
        for col in range(4):
            box = (
                round(columns[col] * sheet.width / 640),
                round(rows[row] * sheet.height / 640),
                round(columns[col + 1] * sheet.width / 640),
                round(rows[row + 1] * sheet.height / 640),
            )
            sprite = sheet.crop(box)
            alpha = np.asarray(sprite.getchannel('A'), dtype=np.float32)
            # Clear low-level extraction haze in transparent gutters and branch gaps.
            floor = 24 if style == 'painted' and index == 2 else 8
            alpha = np.round(np.clip((alpha - floor) * (255 / (255 - floor)), 0, 255)).astype(np.uint8)
            sprite.putalpha(Image.fromarray(alpha))
            bounds = Image.fromarray(np.uint8(alpha >= 32)).getbbox()
            if bounds is None:
                raise ValueError(f'Empty sprite in {path}, row {row + 1}, column {col + 1}')
            yield sprite.crop(bounds)


def resized(sprite, width, height):
    # Resize the cutouts in premultiplied space, then store a standard straight-alpha PNG.
    return sprite.convert('RGBa').resize((width, height), Image.Resampling.LANCZOS).convert('RGBA')


def crown(sprite):
    cell = Image.new('RGBA', (CROWN_CELL, CROWN_CELL))
    side = CROWN_CELL - 6
    scale = side / max(sprite.size)
    width, height = (round(n * scale) for n in sprite.size)
    cell.paste(resized(sprite, width, height), ((CROWN_CELL - width) // 2, (CROWN_CELL - height) // 2))
    return cell


def billboard(sprite, index):
    cell = Image.new('RGBA', (BILLBOARD_CELL, BILLBOARD_CELL))
    alpha = np.asarray(sprite.getchannel('A'))
    # Average the foot's coverage over a thin bottom band to find the point that touches the ground.
    foot = alpha[-max(2, round(sprite.height * 0.015)):].sum(axis=0)
    centre = BILLBOARD_CELL // 2
    anchor = int(np.average(np.arange(sprite.width), weights=foot))
    if 17 <= index <= 18:
        height_limit = 70
    elif index >= 21:
        height_limit = 52
    else:
        height_limit = BILLBOARD_BASE - BILLBOARD_GUTTER
    scale = min(height_limit / sprite.height, (centre - BILLBOARD_GUTTER) / max(anchor, sprite.width - anchor))
    width, height = (round(n * scale) for n in sprite.size)
    cell.paste(resized(sprite, width, height), (centre - round(anchor * scale), BILLBOARD_BASE - height))
    return cell


def place(grid, sprite, index, columns):
    x = index % columns * sprite.width
    y = index // columns * sprite.height
    grid.paste(sprite, (x, y))


def crown_channels(grid, style):
    pixels = np.asarray(grid, dtype=np.float32)
    rgb, alpha = pixels[..., :3], pixels[..., 3] / 255
    light = rgb @ (np.array([0.2126, 0.7152, 0.0722], dtype=np.float32) / 255)
    if style == 'painted':
        shade = np.clip(0.39 + 0.92 * light, 0, 1)
        ink = np.clip((0.42 - light) * 0.85, 0, 1)
        values = (shade * alpha, ink * alpha)
    else:
        ink = np.clip((0.88 - light) * 1.08, 0, 1)
        values = (ink * alpha, alpha)
    return np.stack((*values, np.zeros_like(alpha), alpha), axis=-1)


def stack_crowns(grid, style):
    first_cell = 4 if style == 'painted' else 8
    stack = Image.new('RGBA', (grid.width, CROWN_ROWS * (2 * CROWN_CELL - first_cell)))
    level = crown_channels(grid, style)
    size = CROWN_CELL
    while size >= first_cell:
        top = CROWN_ROWS * (size - first_cell)
        stack.paste(Image.fromarray(np.uint8(np.round(level * 255))), (0, top))
        if size == first_cell:
            break
        level = level.reshape(level.shape[0] // 2, 2, level.shape[1] // 2, 2, 4).mean(axis=(1, 3))
        size //= 2
    return stack


def pack(style, paths, output):
    crowns = Image.new('RGBA', (CROWN_COLUMNS * CROWN_CELL, CROWN_ROWS * CROWN_CELL))
    billboards = Image.new('RGBA', (BILLBOARD_COLUMNS * BILLBOARD_CELL, BILLBOARD_ROWS * BILLBOARD_CELL))
    for page, path in enumerate(paths):
        for tile, sprite in enumerate(open_sheet(path, style, page)):
            index = page * 8 + tile // 2
            if tile % 2:
                place(crowns, crown(sprite), index, CROWN_COLUMNS)
            else:
                place(billboards, billboard(sprite, index), index, BILLBOARD_COLUMNS)
    assert index == COUNT - 1
    stack_crowns(crowns, style).save(output / f'{style}-crowns.png', optimize=True)
    billboards.save(output / f'{style}-billboards.png', optimize=True)


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--painted', nargs=3, type=Path, required=True)
    parser.add_argument('--paper', nargs=3, type=Path, required=True)
    args = parser.parse_args()
    for name in ('painted', 'paper'):
        pack(name, getattr(args, name), Path(__file__).parent)
