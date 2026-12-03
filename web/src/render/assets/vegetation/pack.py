"""Pack the neutral ImageGen sheets into the Painted and Parchment mask atlases.

Run this file with Python, Pillow and NumPy. The default inputs are in sheets/
and the two RGBA8 output textures are written next to this file.
"""

from argparse import ArgumentParser
from dataclasses import dataclass
from math import cos, radians, sin
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from specimens import FAMILIES, specimens


ROOT = Path(__file__).parent
WIDTH, HEIGHT = 2048, 1728
COLUMNS, ROWS = 8, 3
LEVELS = ((128, 0, 0), (64, 0, 1152), (32, 1024, 1152), (16, 1536, 1152), (8, 1792, 1152))
ANGLES = (90, 45, 0)
ANCHORS = ((64, 64), (64, 92), (64, 120))
SPAN = 96
SUPERSAMPLE = 3
CELL = LEVELS[0][0]
RESOLUTION = CELL * SUPERSAMPLE
BARK_CROPS = {'painted': (50, 150, 600, 1100), 'paper': (660, 150, 1200, 1100)}
LUMA = np.array((0.2126, 0.7152, 0.0722), dtype=np.float32) / 255


@dataclass
class Material:
    channels: tuple[Image.Image, ...]
    root_y: float


def unit(values, dark, light):
    return np.clip((values - dark) / (light - dark), 0, 1)


def foliage_materials(path, style):
    sheet = np.asarray(Image.open(path).convert('RGBA'), dtype=np.float32)
    rows = np.round(np.linspace(0, sheet.shape[0], 5)).astype(int)
    cols = np.round(np.linspace(0, sheet.shape[1], 5)).astype(int)
    for i in range(16):
        x, y = i % 4, i // 4
        tile = sheet[rows[y]:rows[y + 1], cols[x]:cols[x + 1]]
        light = tile[..., :3] @ LUMA
        if style == 'painted':
            floor_alpha = (92, 54, 28, 12)[y] if i != 15 else 8
            alpha = unit(tile[..., 3], floor_alpha, 161 if i < 14 else 132)
            shade = 0.54 + 0.45 * unit(light, 0.24, 0.74)
            ink = np.zeros_like(shade)
        else:
            # The extraction leaves white fringes on the cutouts and a few warm pixels beyond the linework.
            neutral = 1 - unit(np.ptp(tile[..., :3], axis=-1), 18, 54)
            alpha = unit(tile[..., 3], 12, 144) * (1 - unit(light, 0.79, 0.97)) * neutral
            shade = 0.80 + 0.19 * unit(light, 0.35, 0.75)
            ink = 1 - unit(light, 0.27, 0.64)
        alpha[alpha < 0.02] = 0
        coords = np.argwhere(alpha >= 0.28)
        if not len(coords):
            raise ValueError(f'Empty material {i} in {path}')
        y0, x0 = np.maximum(0, coords.min(axis=0) - 2)
        y1, x1 = coords.max(axis=0) + 3
        alpha = alpha[y0:y1, x0:x1]
        channels = tuple(Image.fromarray(layer.astype(np.float32)) for layer in (alpha * shade[y0:y1, x0:x1], alpha * ink[y0:y1, x0:x1], alpha))
        # A frond or blade meets its stem at the left of the texture, which is usually below its centre.
        edge = alpha[:, :max(1, alpha.shape[1] // 16)].sum(axis=1)
        root_y = (np.average(np.arange(len(edge)) + 0.5, weights=edge) / len(edge)) if edge.any() else 0.5
        yield Material(channels, root_y)


def bark_material(path, style):
    image = Image.open(path).convert('RGB')
    width, height = image.size
    box = tuple(round(v * (width if i % 2 == 0 else height) / 1254) for i, v in enumerate(BARK_CROPS[style]))
    return np.asarray(image.crop(box).resize((96, 192), Image.Resampling.LANCZOS), dtype=np.float32) @ LUMA


def camera(view):
    elev = radians(ANGLES[view])
    return np.array(((1, 0, 0), (0, sin(elev), -cos(elev)))), np.array((0, cos(elev), sin(elev)))


def bounds(points, pad):
    low = np.maximum(0, np.floor(points.min(axis=0) - pad).astype(int))
    high = np.minimum(RESOLUTION, np.ceil(points.max(axis=0) + pad).astype(int))
    return tuple(low), tuple(high)


def over(canvas, patch):
    canvas *= 1 - patch[..., 2:3]
    canvas += patch


def paint_foliage(canvas, organ, material, project, anchor, scale, span):
    center = anchor + scale * (project @ organ.center)
    axes = scale * (project @ organ.axes)
    if axes.shape[1] == 3:
        # The projected axes of a volume describe an ellipse. Its positive square root
        # carries the same leaf cutout through different camera angles without a sign flip.
        values, basis = np.linalg.eigh(axes @ axes.T)
        ellipse = (basis * np.sqrt(np.maximum(values, 0))) @ basis.T
        c, s = cos(organ.rotation), sin(organ.rotation)
        axes = ellipse @ np.array(((c, -s), (s, c)))
    else:
        center -= (2 * material.root_y - 1) * axes[:, 1]
    if abs(np.linalg.det(axes)) < 0.5:
        return
    reach = np.abs(axes).sum(axis=1)
    (x0, y0), (x1, y1) = bounds(np.array((center - reach, center + reach)), 1)
    if x0 >= x1 or y0 >= y1:
        return
    width, height = material.channels[0].size
    origin = np.array((width / 2, height / 2))
    inverse = origin[:, None] * np.linalg.inv(axes)
    bias = origin + inverse @ (np.array((x0, y0)) - center)
    affine = (*inverse[0], bias[0], *inverse[1], bias[1])
    size = (x1 - x0, y1 - y0)
    patch = np.stack([np.asarray(channel.transform(size, Image.Transform.AFFINE, affine, Image.Resampling.BILINEAR)) for channel in material.channels], axis=-1)
    x, y, z = organ.center
    lighting = (z - 0.56 * span - 0.19 * x + 0.09 * y) / span * 0.26
    patch[..., 0] = np.clip(patch[..., 0] + lighting * patch[..., 2], 0, patch[..., 2])
    over(canvas[y0:y1, x0:x1], patch)


def paint_wood(canvas, limb, grain, project, anchor, scale, style, view):
    start, end = [anchor + scale * (project @ point) for point in (limb.start, limb.end)]
    radius = scale * limb.base
    (x0, y0), (x1, y1) = bounds(np.array((start, end)), radius + 1)
    if view == 2 and limb.start[2] == 0:
        y1 = min(y1, int(anchor[1]))
    if x0 >= x1 or y0 >= y1:
        return
    yy, xx = np.mgrid[y0:y1, x0:x1] + 0.5
    relative_x, relative_y = xx - start[0], yy - start[1]
    dx, dy = end - start
    length_squared = dx * dx + dy * dy
    along = np.clip((relative_x * dx + relative_y * dy) / max(length_squared, 1e-8), 0, 1)
    cross = (relative_x * dy - relative_y * dx) / max(length_squared ** 0.5, 1e-4)
    width = scale * (limb.base + (limb.tip - limb.base) * along)
    distance = np.hypot(relative_x - along * dx, relative_y - along * dy)
    across = np.clip(cross / np.maximum(width, 1e-4), -1, 1)
    bark_x = ((across + 1) * 0.5 * (grain.shape[1] - 1)).astype(int)
    bark_y = (along * (grain.shape[0] - 1)).astype(int)
    light = grain[bark_y, bark_x]
    alpha = np.clip(width - distance + 0.5, 0, 1)
    if style == 'painted':
        shade = 0.39 + 0.49 * unit(light, 0.19, 0.72) + 0.06 * across
        ink = np.zeros_like(shade)
    else:
        shade = 0.76 + 0.24 * unit(light, 0.20, 0.70)
        ink = np.maximum(1 - unit(light, 0.21, 0.70), unit(np.abs(across), 0.61, 1) * 0.72)
    over(canvas[y0:y1, x0:x1], np.stack((alpha * shade, alpha * ink, alpha), axis=-1))


def render(tree, view, materials, bark, style):
    project, depth = camera(view)
    anchor = np.array(ANCHORS[view]) * SUPERSAMPLE
    scale = SPAN * SUPERSAMPLE / tree.span
    leaf = np.zeros((RESOLUTION, RESOLUTION, 3), dtype=np.float32)
    wood = np.zeros_like(leaf)
    for organ in sorted(tree.foliage, key=lambda organ: depth @ organ.center):
        paint_foliage(leaf, organ, materials[organ.material], project, anchor, scale, tree.span)
    for limb in sorted(tree.wood, key=lambda limb: depth @ (limb.start + limb.end)):
        paint_wood(wood, limb, bark, project, anchor, scale, style, view)
    foliage, wood_coverage = leaf[..., 2], wood[..., 2]
    coverage = foliage + wood_coverage * (1 - foliage)
    main = np.stack((leaf[..., 0], wood[..., 0], foliage, coverage), axis=-1)
    detail = np.stack((wood_coverage, leaf[..., 1], wood[..., 1], np.zeros_like(foliage)), axis=-1)
    return main, detail


def average(cell, factor):
    side = cell.shape[0] // factor
    return cell.reshape(side, factor, side, factor, 4).mean(axis=(1, 3))


def pack_cells(atlas, planes, brush, view):
    for plane, source in enumerate(planes):
        cell = average(source, SUPERSAMPLE)
        for size, x, y in LEVELS:
            x += (brush % COLUMNS + plane * COLUMNS) * size
            y += (brush // COLUMNS + view * ROWS) * size
            atlas[y:y + size, x:x + size] = np.rint(cell * 255).astype(np.uint8)
            if size > LEVELS[-1][0]:
                cell = average(cell, 2)


def get_cell(atlas, brush, view, level, plane):
    size, x, y = LEVELS[level]
    x += (brush % COLUMNS + plane * COLUMNS) * size
    y += (brush // COLUMNS + view * ROWS) * size
    return atlas[y:y + size, x:x + size]


def verify(atlas, style):
    for level, _ in enumerate(LEVELS):
        for family, ids, _, _ in FAMILIES:
            for brush in ids:
                for view in range(len(ANGLES)):
                    main = get_cell(atlas, brush, view, level, 0)
                    detail = get_cell(atlas, brush, view, level, 1)
                    leaf, wood, silhouette = main[..., 2], detail[..., 0], main[..., 3]
                    if not silhouette.any() or (family != 'grass' and not wood.any()):
                        raise ValueError(f'Empty {style} mask for {brush}, view {view}, mip {level}')
                    if (family not in ('dead', 'leafless')) != leaf.any():
                        raise ValueError(f'Unexpected foliage mask for {brush}, view {view}, mip {level}')
                    if (main[..., 0] > leaf).any() or (detail[..., 1] > leaf).any() or (main[..., 1] > wood).any() or (detail[..., 2] > wood).any():
                        raise ValueError(f'Unweighted mask for {brush}, view {view}, mip {level}')
                    if (leaf > silhouette).any() or (wood > silhouette).any() or detail[..., 3].any():
                        raise ValueError(f'Invalid coverage for {brush}, view {view}, mip {level}')
                    if level == 0:
                        gutter = 4
                        if any(edge.any() for edge in (silhouette[:gutter], silhouette[-gutter:], silhouette[:, :gutter], silhouette[:, -gutter:])):
                            raise ValueError(f'Mask reaches the gutter for {brush}, view {view}')
                        if view == 2 and family != 'grass':
                            x, y = ANCHORS[view]
                            if not wood[y - 1, x - 2:x + 2].any() or wood[y:].any():
                                raise ValueError(f'Unaligned trunk base for {brush}')
                    if style == 'painted' and detail[..., 1:3].any():
                        raise ValueError(f'Ink in Painted mask for {brush}, view {view}, mip {level}')
                    if style == 'paper' and (leaf.any() != detail[..., 1].any() or wood.any() != detail[..., 2].any()):
                        raise ValueError(f'Missing Parchment ink for {brush}, view {view}, mip {level}')
    for leafy, bare in ((0, 15), (3, 16)):
        for level, _ in enumerate(LEVELS):
            for view in range(len(ANGLES)):
                a = get_cell(atlas, leafy, view, level, 1)[..., (0, 2)]
                b = get_cell(atlas, bare, view, level, 1)[..., (0, 2)]
                if not np.array_equal(a, b):
                    raise ValueError(f'Dormant wood moved for {leafy}, view {view}, mip {level}')


def preview(atlas, style, output):
    paper = style == 'paper'
    background = (242, 231, 205) if paper else (231, 230, 215)
    season_tints = ((126, 128, 79), (174, 106, 44)) if paper else ((104, 143, 78), (196, 115, 48))
    wood_tint = np.array((168, 137, 97) if paper else (128, 99, 73))
    ink_tint = np.array((65, 53, 38))
    panel_width, panel_height = 4 * CELL, CELL + 15
    sheet = Image.new('RGB', (3 * panel_width, 8 * panel_height), background)
    labels = ImageDraw.Draw(sheet)
    for family, ids, _, _ in FAMILIES:
        for brush in ids:
            x0, y0 = (brush % 3) * panel_width, (brush // 3) * panel_height
            labels.text((x0 + 8, y0 + 2), f'{brush:02} {family}  |  top  /  mid  /  side  /  winter or autumn', fill=(70, 63, 54))
            for i, view in enumerate((0, 1, 2, 2)):
                main = get_cell(atlas, brush, view, 0, 0).astype(np.float32) / 255
                detail = get_cell(atlas, brush, view, 0, 1).astype(np.float32) / 255
                leaf_a, wood_a = main[..., 2:3], detail[..., 0:1]
                leaf_ink, wood_ink = detail[..., 1:2], detail[..., 2:3]
                shedding = family in ('broadleaf', 'savanna', 'shrub', 'orchard')
                retain = (0 if brush % 2 == 0 else 0.64) if shedding and i == 3 else 1
                tint = np.array(season_tints[1 if shedding and i == 3 else 0])
                leaf = tint * main[..., 0:1]
                wood = wood_tint * main[..., 1:2]
                if paper:
                    leaf += (ink_tint - tint * main[..., 0:1] / np.maximum(leaf_a, 1e-6)) * leaf_ink
                    wood += (ink_tint - wood_tint * main[..., 1:2] / np.maximum(wood_a, 1e-6)) * wood_ink
                coverage = wood_a + retain * (main[..., 3:4] - wood_a)
                exposed_wood = np.maximum(coverage - retain * leaf_a, 0)
                color = retain * leaf + wood * exposed_wood / np.maximum(wood_a, 1e-6) + np.array(background) * (1 - coverage)
                sheet.paste(Image.fromarray(np.rint(color).astype(np.uint8)), (x0 + i * CELL, y0 + 15))
    sheet.save(output / f'ASSETS2-{style}-views.png', optimize=True)


def pack(style, sheets, output, preview_dir):
    materials = list(foliage_materials(sheets / f'{style}-foliage.png', style))
    bark = bark_material(sheets / 'bark.png', style)
    atlas = np.zeros((HEIGHT, WIDTH, 4), dtype=np.uint8)
    for brush, tree in enumerate(specimens()):
        for view in range(len(ANGLES)):
            pack_cells(atlas, render(tree, view, materials, bark, style), brush, view)
    verify(atlas, style)
    Image.fromarray(atlas).save(output / f'{style}-masks.png', optimize=True)
    if preview_dir:
        preview(atlas, style, preview_dir)


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--sheets', type=Path, default=ROOT / 'sheets')
    parser.add_argument('--output', type=Path, default=ROOT)
    parser.add_argument('--preview-dir', type=Path)
    args = parser.parse_args()
    for medium in ('painted', 'paper'):
        pack(medium, args.sheets, args.output, args.preview_dir)
