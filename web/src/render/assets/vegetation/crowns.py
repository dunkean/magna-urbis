"""Author overhead crowns and upright billboards that the vegetation atlases lack or draw wrongly.

The runtime atlases (vegetationAtlas.ts) hold 48 brush cells per style: the overhead crown PNGs (16 x 3 cells, levels 4 to 64 px,
8 to 64 px for Parchment) and the upright billboard PNGs (8 x 6 cells of 128 px). This script rewrites only the cells it owns
and keeps every other authored cell byte for byte (a two-row atlas of 32 cells is first grown to three rows, grow_rows):

- savanna 10-12: round acacia crowns seen from above (flat layered pads of pinnate foliage), replacing the side-view drawings;
- dead 13 of the inked atlas: the Painted atlas's branched snag seen from above, inked, replacing an upright stick, and as
  billboard the inked branched snag mirrored;
- the Mediterranean families 24-29 (stone pine, olive, holm oak): overhead crowns composed here, billboards transformed
  from the authored side views of the same style (an umbrella crown on a tall trunk, a squat broad crown, a dense dome, a column).

Crowns use the neutral ImageGen foliage sheets and bark of sheets/ through pack.py (the same materials as the masks), are
composed at 4x supersampling and box-filtered down, so the 64 px level stays sharp. Each crown is scaled so its silhouette
(coverage over one half) spans its family's share of the cell: the 2D brush and the 3D billboard then match by measure.

For Painted Map 2, the acacia, albizia, leafless oak and one olive pair come from the ImageGen sheet
`sheets/inked-acacia-olive-winter.png`. Its top row is the orthographic plan and its bottom row is the matching profile.
The cypresses (30–31) in all three styles use the paired plans and columnar profiles from `sheets/mediterranean-cypresses.png`.
The biome specimens (32–47: birch, jungle, mangrove, willow, succulent, thorn, tussock, dwarf shrub) come from the four
`sheets/biome-*.png` sheets in the same plan-over-profile layout, in all three styles (BIOME_SHEETS).

Run with Python, Pillow and NumPy:  python crowns.py [--output DIR]
"""

from argparse import ArgumentParser
from math import cos, sin, tau
from pathlib import Path
from random import Random

import numpy as np
from PIL import Image, ImageFilter

import pack
from specimens import Specimen, point

ROOT = Path(__file__).parent
CELL = 64
COLUMNS = 16
SUPER = 4
SIZE = CELL * SUPER
BOARD = 128
BOARD_COLUMNS = 8
BOARD_BASE = 120
BOARD_GUTTER = 8
# Brush rows of the crown atlas (VEGETATION_CROWN_ROWS) and of the billboard atlas (VEGETATION_BILLBOARD_ROWS).
ROWS = 3
BOARD_ROWS = 6
# The biome sheets: file, brush ids left to right, plan size in the 64 px cell.
BIOME_SHEETS = (
    ('biome-cold.png', (32, 33, 46, 47), (52, 52, 40, 40)),
    ('biome-wet.png', (38, 39, 36, 37), (56, 56, 54, 54)),
    ('biome-tropical-dry.png', (34, 35, 40, 41), (58, 58, 34, 34)),
    ('biome-scrub.png', (42, 43, 44, 45), (48, 48, 36, 36)),
)

# Plan diameter of each family as a share of its 64 px cell (alpha over one half): the 2D crown's drawn size.
PLAN = {'savanna': 0.87, 'dead': 0.74, 'stonePine': 0.88, 'olive': 0.8, 'holmOak': 0.85}

# Billboards of the new families, per style: target id -> (source id, x scale, y scale) about the root, a negative x scale
# mirroring. The inked dead 13 takes the branched snag (14) mirrored: its plan is now a branched crown, not a stick.
BOARDS = {
    'painted-inked': {13: (14, -0.92, 1.05), 24: (7, 1.0, 1.0), 25: (7, 0.97, 0.86), 26: (0, 1.0, 0.72), 27: (19, 1.04, 0.78), 28: (1, 1.0, 0.92), 29: (3, 1.0, 0.95)},
    'painted': {24: (10, 1.0, 1.0), 25: (10, 0.95, 1.16), 26: (0, 1.0, 0.72), 27: (17, 1.1, 1.05), 28: (1, 1.0, 0.92), 29: (2, 1.0, 0.95)},
    'paper': {24: (10, 1.0, 1.0), 25: (10, 0.95, 1.16), 26: (0, 1.0, 0.72), 27: (17, 1.1, 1.05), 28: (1, 1.0, 0.92), 29: (2, 1.0, 0.95)},
}

# pack.py foliage sheet materials: 0 oak, 1 dense round leaves, 2 open leaves, 5 dense small leaves, 6 open leaves,
# 8 and 9 pinnate (acacia) fronds, 10 spruce sprig, 11 pine tuft.
ACACIA = (8, 9)
PINE = 11
OLIVE = (2, 6)
OAK = (1, 5)


# ---- Specimens seen from above (metres, z up). ----

def acacia(variant, rng):
    """Umbrella thorn: a flat, nearly round canopy of layered pinnate pads over radiating limbs."""
    tree, radius, height = Specimen(12), 6.0, 8.0
    trunk = height * 0.025
    fork = point(radius * 0.05, rng.uniform(0, tau), height * 0.42)
    tree.limb(point(0, 0, 0), fork, trunk, trunk * 0.7)
    limbs = (6, 7, 5)[variant]
    turn = rng.uniform(0, tau)
    for i in range(limbs):
        angle = turn + (i + rng.uniform(-0.18, 0.18)) * tau / limbs
        end = point(radius * rng.uniform(0.52, 0.68), angle, height * rng.uniform(0.78, 0.86))
        tree.limb(fork, end, trunk * 0.45, trunk * 0.12)
        for j in (-1, 1):
            twig = end + point(radius * rng.uniform(0.12, 0.2), angle + j * rng.uniform(0.5, 0.9), height * 0.03)
            tree.limb(end, twig, trunk * 0.1, trunk * 0.03)
    # The rim: overlapping pads all round, so the outline reads round from above; the open variant leaves gaps.
    rim = (10, 12, 8)[variant]
    for i in range(rim):
        angle = turn + (i + rng.uniform(-0.2, 0.2)) * tau / rim
        if variant == 2 and i % 4 == 1:
            continue
        r = radius * rng.uniform(0.66, 0.74)
        size = radius * rng.uniform(0.33, 0.4)
        tree.lobe(ACACIA[i % 2], point(r, angle, height * rng.uniform(0.84, 0.9)), (size, size * rng.uniform(0.85, 1.05), height * 0.05), angle)
    inner = (5, 4, 4)[variant]
    for i in range(inner):
        angle = turn + 0.4 + (i + rng.uniform(-0.2, 0.2)) * tau / inner
        r = radius * rng.uniform(0.28, 0.44)
        size = radius * rng.uniform(0.32, 0.38)
        tree.lobe(ACACIA[(i + 1) % 2], point(r, angle, height * rng.uniform(0.9, 0.96)), (size, size, height * 0.05), angle)
    if variant != 2:
        tree.lobe(ACACIA[0], point(radius * 0.06, turn, height * 0.97), (radius * 0.3, radius * 0.28, height * 0.05), turn)
    return tree


def stone_pine(variant, rng):
    """Pinus pinea: a broad, dense umbrella of needle tufts; the older variant breaks into a few clouds."""
    tree, radius, height = Specimen(14), 6.5, 14.0
    turn = rng.uniform(0, tau)
    trunk = height * 0.022
    fork = point(radius * 0.06, turn, height * 0.62)
    tree.limb(point(0, 0, 0), fork, trunk, trunk * 0.6)
    clouds = [(0.0, 0.0, 1.0)] if variant == 0 else [(0.42, turn + k * tau / 3 + rng.uniform(-0.3, 0.3), 0.62) for k in range(3)]
    for ring, (share, count, size) in enumerate(((0.72, 12, 0.27), (0.42, 7, 0.28), (0.12, 3, 0.26))):
        for i in range(count):
            angle = turn + (i + rng.uniform(-0.25, 0.25) + 0.5 * ring) * tau / count
            for offset, at, scale in clouds:
                centre = point(offset * radius, at, 0) + point(radius * share * scale * rng.uniform(0.92, 1.06), angle, height * (0.7 + 0.3 * (1 - share) ** 2))
                s = radius * size * (scale ** 0.5) * rng.uniform(0.9, 1.12)
                tree.lobe(PINE, centre, (s, s * rng.uniform(0.85, 1.05), height * 0.04), angle)
        if variant == 1 and ring == 0:
            for offset, at, scale in clouds:
                tree.limb(fork, point(offset * radius * 0.9, at, height * 0.84), trunk * 0.35, trunk * 0.12)
    return tree


def olive(variant, rng):
    """Olea europaea: a squat, open crown of separate silvery clumps over gnarled limbs."""
    tree, radius, height = Specimen(8), 4.0, 6.0
    turn = rng.uniform(0, tau)
    trunk = height * 0.05
    knot = point(radius * 0.1, turn, height * 0.35)
    tree.limb(point(0, 0, 0), knot, trunk, trunk * 0.8)
    limbs = (4, 3)[variant]
    for i in range(limbs):
        angle = turn + (i + rng.uniform(-0.2, 0.2)) * tau / limbs
        end = point(radius * rng.uniform(0.45, 0.6), angle, height * 0.75)
        tree.limb(knot, end, trunk * 0.5, trunk * 0.2)
    clumps = (8, 7)[variant]
    for i in range(clumps):
        angle = turn + (i + rng.uniform(-0.3, 0.3)) * tau / clumps
        r = radius * rng.uniform(0.38, 0.66)
        s = radius * rng.uniform(0.28, 0.36)
        tree.lobe(OLIVE[i % 2], point(r, angle, height * rng.uniform(0.78, 0.92)), (s, s * rng.uniform(0.75, 1.0), height * 0.08), angle)
    for i in range(3):
        angle = turn + 1.1 + i * tau / 3
        s = radius * rng.uniform(0.22, 0.28)
        tree.lobe(OLIVE[0], point(radius * 0.16, angle, height * 0.95), (s, s, height * 0.08), angle)
    return tree


def holm_oak(variant, rng):
    """Quercus ilex: a dense, dark, rounded dome of small evergreen leaves."""
    tree, radius, height = Specimen(12), 5.5, 12.0
    turn = rng.uniform(0, tau)
    tree.limb(point(0, 0, 0), point(radius * 0.05, turn, height * 0.6), height * 0.025, height * 0.012)
    material = OAK[variant]
    for ring, (share, count, size) in enumerate(((0.68, 10, 0.34), (0.34, 6, 0.33), (0.05, 2, 0.32))):
        for i in range(count):
            angle = turn + (i + 0.5 * ring + rng.uniform(-0.2, 0.2)) * tau / count
            s = radius * size * rng.uniform(0.9, 1.1)
            tree.lobe(material, point(radius * share * rng.uniform(0.94, 1.06), angle, height * (0.72 + 0.1 * ring)), (s, s * rng.uniform(0.85, 1.05), height * 0.1), angle)
    return tree


# Crown id -> (family, specimen builder, styles it replaces in). Builders take a seeded Random.
CROWNS = {
    10: ('savanna', lambda rng: acacia(0, rng), ('painted', 'painted-inked', 'paper')),
    11: ('savanna', lambda rng: acacia(1, rng), ('painted', 'painted-inked', 'paper')),
    12: ('savanna', lambda rng: acacia(2, rng), ('painted', 'painted-inked', 'paper')),
    24: ('stonePine', lambda rng: stone_pine(0, rng), ('painted', 'painted-inked', 'paper')),
    25: ('stonePine', lambda rng: stone_pine(1, rng), ('painted', 'painted-inked', 'paper')),
    26: ('olive', lambda rng: olive(0, rng), ('painted', 'painted-inked', 'paper')),
    27: ('olive', lambda rng: olive(1, rng), ('painted', 'painted-inked', 'paper')),
    28: ('holmOak', lambda rng: holm_oak(0, rng), ('painted', 'painted-inked', 'paper')),
    29: ('holmOak', lambda rng: holm_oak(1, rng), ('painted', 'painted-inked', 'paper')),
}


# ---- Overhead composition. ----

def erode(alpha, steps):
    out = alpha.copy()
    for _ in range(steps):
        p = np.pad(out, 1, mode='constant')
        out = np.minimum.reduce([p[1:-1, 1:-1], p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]])
    return out


def box(values, radius):
    """Mean over a (2 radius + 1) square, zero outside."""
    p = np.pad(values, radius + 1, mode='constant').cumsum(0).cumsum(1)
    k = 2 * radius + 1
    total = p[k:, k:] - p[:-k, k:] - p[k:, :-k] + p[:-k, :-k]
    return total[: values.shape[0], : values.shape[1]] / (k * k)


def envelope(alpha, radius):
    """The clump's smooth outline round its lacy leaf cutout, as coverage."""
    return np.clip((box(alpha, radius) - 0.22) / 0.2, 0, 1)


# Sun from the northwest, as the authored crowns and the painted shadow (paintedCommon.glsl PAINT_SHADE_SIDE).
SHADE_SIDE = np.array((0.6, 0.8))


def paint_organ(canvas, organ, material, scale, centre, rim, linework, span):
    """pack.paint_foliage seen from straight above. Each clump is modelled by the light (lit northwest, shaded southeast,
    lower clumps darker), keeps `linework` of the sheet's own ink and, with `rim`, is outlined round its smooth envelope with a line of `rim` texels."""
    axes = scale * organ.axes[:2, :2] if organ.axes.shape[1] == 3 else scale * organ.axes[:2]
    if organ.axes.shape[1] == 3:
        values, basis = np.linalg.eigh(axes @ axes.T)
        ellipse = (basis * np.sqrt(np.maximum(values, 0))) @ basis.T
        c, s = cos(organ.rotation), sin(organ.rotation)
        axes = ellipse @ np.array(((c, -s), (s, c)))
    if abs(np.linalg.det(axes)) < 0.5:
        return
    at = centre + scale * organ.center[:2]
    reach = np.abs(axes).sum(axis=1)
    pad = 2 * rim + 4
    x0, y0 = np.maximum(0, np.floor(at - reach - pad).astype(int))
    x1, y1 = np.minimum(SIZE, np.ceil(at + reach + pad).astype(int))
    if x0 >= x1 or y0 >= y1:
        return
    width, height = material.channels[0].size
    origin = np.array((width / 2, height / 2))
    inverse = origin[:, None] * np.linalg.inv(axes)
    bias = origin + inverse @ (np.array((x0, y0)) - at)
    affine = (*inverse[0], bias[0], *inverse[1], bias[1])
    patch = np.stack([np.asarray(ch.transform((x1 - x0, y1 - y0), Image.Transform.AFFINE, affine, Image.Resampling.BILINEAR)) for ch in material.channels], axis=-1).astype(np.float32)
    yy, xx = np.mgrid[y0:y1, x0:x1] + 0.5
    radius = max(float(np.sqrt(abs(np.linalg.det(axes)))), 1.0)
    side = ((xx - at[0]) * SHADE_SIDE[0] + (yy - at[1]) * SHADE_SIDE[1]) / radius
    z = organ.center[2] / span
    light = np.clip(1.06 - 0.2 * side + 0.35 * (z - 0.75), 0.55, 1.15)
    patch[..., 0] = np.clip(patch[..., 0] * light, 0, patch[..., 2])
    # A clump is solid inside its lacy edge, the gaps between leaves in its own shade (the authored crowns' convention).
    a = patch[..., 2]
    core = erode(envelope(a, 3), 3) * 0.96
    fill = np.clip(core - a, 0, 1)
    patch[..., 0] += fill * 0.62 * light
    patch[..., 1] += fill * patch[..., 1].max() * 0.2
    patch[..., 2] = np.maximum(a, core)
    if rim > 0:
        a = patch[..., 2]
        hull = envelope(a, max(2, rim + 1))
        line = np.clip(hull - erode(hull, rim), 0, 1)
        grown = np.maximum(a, 0.9 * line)
        patch[..., 0] *= np.where(a > 0, 1, 0)
        patch[..., 1] = np.maximum(patch[..., 1] * linework, line * 0.9)
        patch[..., 2] = grown
        patch[..., 1] = np.minimum(patch[..., 1], grown)
        # The shade where the outline adds coverage: a dark stroke.
        patch[..., 0] += 0.45 * np.clip(grown - a, 0, 1)
    region = canvas[y0:y1, x0:x1]
    region *= 1 - patch[..., 2:3]
    region += patch


def paint_limb(canvas, limb, grain, scale, centre, style):
    """A limb seen from above with pack.paint_wood's bark, stored as (shade, ink, coverage)."""
    wood = np.zeros((SIZE, SIZE, 3), np.float32)
    pack.RESOLUTION = SIZE
    project = np.array(((1, 0, 0), (0, 1, 0)), dtype=float)
    pack.paint_wood(wood, limb, grain, project, centre, scale, 'paper' if style == 'paper' else 'painted', 0)
    if style == 'painted-inked':
        wood[..., 1] = np.maximum(wood[..., 1], wood[..., 2] * 0.55)
    pack.over(canvas, wood)


def compose(tree, family, style, materials, grain):
    """The tree from straight above at SIZE px, its plan diameter fitted to the family's share: (shade, ink, coverage)."""
    span = max(abs(np.concatenate([o.center[:2] for o in tree.foliage] or [np.zeros(2)])).max(), 1)
    reach = max([np.linalg.norm(o.center[:2]) + np.abs(o.axes[:2]).sum(axis=1).max() for o in tree.foliage] + [max(np.linalg.norm(l.end[:2]), np.linalg.norm(l.start[:2])) for l in tree.wood])
    target = PLAN[family] * SIZE
    scale = target / (2 * reach)
    rim = {'painted': 0, 'painted-inked': 3, 'paper': 2}[style]
    linework = {'painted': 0.0, 'painted-inked': 0.25, 'paper': 1.0}[style]
    for _ in range(3):
        canvas = np.zeros((SIZE, SIZE, 3), np.float32)
        centre = np.array((SIZE / 2, SIZE / 2))
        for limb in sorted(tree.wood, key=lambda l: l.start[2] + l.end[2]):
            paint_limb(canvas, limb, grain, scale, centre, style)
        for organ in sorted(tree.foliage, key=lambda o: o.center[2]):
            paint_organ(canvas, organ, materials[organ.material], scale, centre, rim, linework, tree.span)
        mask = canvas[..., 2] > 0.5
        ys, xs = np.nonzero(mask)
        diameter = 0.5 * ((xs.max() - xs.min() + 1) + (ys.max() - ys.min() + 1))
        if abs(diameter - target) <= SUPER:
            break
        scale *= target / diameter
    return canvas


def to_cell(canvas, style):
    """Box-filter the composition to the 64 px cell, in the atlas's channel convention (premultiplied)."""
    cell = canvas.reshape(CELL, SUPER, CELL, SUPER, 3).mean(axis=(1, 3))
    shade, ink, alpha = cell[..., 0], cell[..., 1], cell[..., 2]
    out = np.zeros((CELL, CELL, 4), np.float32)
    if style == 'paper':
        # R ink, G fill (= coverage), A coverage (paperBrushes.ts). The sheet's linework darkens the shaded clumps too.
        out[..., 0] = np.minimum(alpha, 0.85 * ink + 0.35 * np.maximum(alpha - shade, 0) + 0.12 * alpha)
        out[..., 1] = alpha
    else:
        # R coverage-weighted shade, G ink, A coverage (paintedAtlas.ts).
        out[..., 0] = np.minimum(shade, alpha)
        out[..., 1] = np.minimum(ink * (0.6 if style == 'painted-inked' else 0.35), alpha)
    out[..., 3] = alpha
    return out


def write_crown(atlas, first, brush, cell):
    """Write a 64 px cell and its coarser levels (2x2 means) into the stacked crown atlas."""
    level = cell
    size = CELL
    while size >= first:
        top = ROWS * (size - first)
        x0, y0 = (brush % COLUMNS) * size, top + (brush // COLUMNS) * size
        atlas[y0:y0 + size, x0:x0 + size] = np.rint(np.clip(level, 0, 1) * 255).astype(np.uint8)
        if size == first:
            break
        level = level.reshape(size // 2, 2, size // 2, 2, 4).mean(axis=(1, 3))
        size //= 2


def ink_snag(inked, painted, brush):
    """The painted atlas's overhead snag in the inked convention: the same branches, drawn in ink over a darker shade."""
    size = CELL
    while size >= 4:
        top = ROWS * (size - 4)
        x0, y0 = (brush % COLUMNS) * size, top + (brush // COLUMNS) * size
        cell = painted[y0:y0 + size, x0:x0 + size].astype(np.float32)
        out = np.zeros_like(cell)
        out[..., 0] = 0.8 * cell[..., 0]
        out[..., 1] = np.maximum(cell[..., 1], 0.3 * cell[..., 3])
        out[..., 3] = cell[..., 3]
        inked[y0:y0 + size, x0:x0 + size] = np.rint(out).astype(np.uint8)
        size //= 2


def grow_rows(atlas, first):
    """A crown atlas of fewer brush rows in the ROWS layout: each level block keeps its cells, the new rows start empty."""
    rows = atlas.shape[0] // (2 * CELL - first)
    if rows == ROWS:
        return atlas
    grown = np.zeros((ROWS * (2 * CELL - first), COLUMNS * CELL, 4), np.uint8)
    size = CELL
    while size >= first:
        old, new = rows * (size - first), ROWS * (size - first)
        grown[new:new + rows * size] = atlas[old:old + rows * size]
        size //= 2
    return grown


def grow_board(board):
    """A billboard atlas of fewer rows padded to BOARD_ROWS."""
    grown = np.zeros((BOARD_ROWS * BOARD, BOARD_COLUMNS * BOARD, 4), np.uint8)
    grown[:board.shape[0]] = board
    return grown


def fix_premultiplied(atlas):
    """Colour channels never exceed coverage (the atlas test's invariant)."""
    a = atlas[..., 3:4]
    atlas[..., :3] = np.minimum(atlas[..., :3], a)


# ---- Billboards transformed from authored side views. ----

def board_cell(board, brush):
    x, y = (brush % BOARD_COLUMNS) * BOARD, (brush // BOARD_COLUMNS) * BOARD
    return board[y:y + BOARD, x:x + BOARD]


def derive_board(board, source, sx, sy):
    """The source side view scaled about its root (cell centre, base row), premultiplied resampling, gutters cleared."""
    cell = board_cell(board, source).astype(np.float32) / 255
    premult = np.concatenate([cell[..., :3] * cell[..., 3:4], cell[..., 3:4]], axis=-1)
    root = np.array((BOARD / 2, BOARD_BASE))
    # Output pixel p samples the source at root + (p - root) / scale.
    affine = (1 / sx, 0, root[0] - root[0] / sx, 0, 1 / sy, root[1] - root[1] / sy)
    big = [Image.fromarray(premult[..., c]).transform((BOARD, BOARD), Image.Transform.AFFINE, affine, Image.Resampling.BICUBIC) for c in range(4)]
    out = np.clip(np.stack([np.asarray(b) for b in big], axis=-1), 0, 1)
    out[BOARD_BASE:] = 0
    out[:BOARD - BOARD_BASE] = 0
    out[:, :BOARD - BOARD_BASE] = 0
    out[:, BOARD_BASE:] = 0
    alpha = out[..., 3:4]
    straight = np.where(alpha > 1e-4, out[..., :3] / np.maximum(alpha, 1e-4), 0)
    rgba = np.concatenate([np.clip(straight, 0, 1), alpha], axis=-1)
    rgba = np.rint(rgba * 255).astype(np.uint8)
    rgba[rgba[..., 3] == 0] = 0
    return rgba


def check_board(rgba, brush):
    alpha = rgba[..., 3]
    if not alpha[BOARD_BASE - 1, BOARD // 2 - 6:BOARD // 2 + 7].any():
        raise ValueError(f'Billboard {brush} lost its foot')


def pack_authored_pairs(sheet, crowns, board, style, brushes, crown_sizes, split=0.5):
    """Pack matching overhead and upright art, keeping authored alpha and natural bark."""
    rows = (0, round(sheet.height * split), sheet.height)
    for column, (brush, crown_size) in enumerate(zip(brushes, crown_sizes, strict=True)):
        for row in (0, 1):
            tile = sheet.crop((sheet.width * column // len(brushes), rows[row], sheet.width * (column + 1) // len(brushes), rows[row + 1]))
            mask = tile.getchannel('A')
            tile = tile.crop(mask.point(lambda a: 255 if a > 32 else 0).getbbox())
            limit = crown_size if row == 0 else BOARD_BASE - BOARD_GUTTER
            scale = limit / max(tile.width, tile.height)
            tile = tile.resize((round(tile.width * scale), round(tile.height * scale)), Image.Resampling.LANCZOS)
            if row == 0:
                crown = Image.new('RGBA', (CELL, CELL))
                crown.paste(tile, ((CELL - tile.width) // 2, (CELL - tile.height) // 2))
                rgba = np.asarray(crown, dtype=np.float32) / 255
                alpha = rgba[..., 3]
                luminance = rgba[..., :3] @ [0.2126, 0.7152, 0.0722]
                edge = alpha - np.asarray(crown.getchannel('A').filter(ImageFilter.MinFilter(3)), dtype=np.float32) / 255
                shade = np.clip(.46 + .72 * luminance, 0, 1) * alpha
                line = np.maximum(np.clip((.37 - luminance) * 1.25, 0, .39) * alpha, edge * .33)
                if style == 'paper':
                    write_crown(crowns, 8, brush, np.stack((np.minimum(alpha, line + .28 * (alpha - shade)), alpha, np.zeros_like(alpha), alpha), axis=-1))
                else:
                    write_crown(crowns, 4, brush, np.stack((shade, line if style == 'painted-inked' else line * .45, np.zeros_like(alpha), alpha), axis=-1))
            else:
                profile = Image.new('RGBA', (BOARD, BOARD))
                profile.paste(tile, ((BOARD - tile.width) // 2, BOARD_BASE - tile.height))
                rgba = np.asarray(profile)
                check_board(rgba, brush)
                board_cell(board, brush)[:] = rgba


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('--sheets', type=Path, default=ROOT / 'sheets')
    parser.add_argument('--output', type=Path, default=ROOT)
    args = parser.parse_args()
    grain = {style: pack.bark_material(args.sheets / 'bark.png', 'paper' if style == 'paper' else 'painted') for style in ('painted', 'paper')}
    sheets = {'painted': list(pack.foliage_materials(args.sheets / 'painted-foliage.png', 'painted')), 'paper': list(pack.foliage_materials(args.sheets / 'paper-foliage.png', 'paper'))}
    cypresses = Image.open(args.sheets / 'mediterranean-cypresses.png').convert('RGBA')
    for style in ('painted', 'painted-inked', 'paper'):
        medium = 'paper' if style == 'paper' else 'painted'
        first = 8 if style == 'paper' else 4
        crowns = grow_rows(np.array(Image.open(ROOT / f'{style}-crowns.png').convert('RGBA')), first)
        if crowns.shape != (ROWS * (2 * CELL - first), COLUMNS * CELL, 4):
            raise ValueError(f'Unexpected {style} crown atlas {crowns.shape}')
        for brush, (family, build, styles) in CROWNS.items():
            if style not in styles:
                continue
            tree = build(Random(70411 + brush * 131))
            canvas = compose(tree, family, style, sheets[medium], grain[medium])
            write_crown(crowns, first, brush, to_cell(canvas, style))
        if style == 'painted-inked':
            ink_snag(crowns, grow_rows(np.array(Image.open(ROOT / 'painted-crowns.png').convert('RGBA')), 4), 13)
        board = grow_board(np.array(Image.open(ROOT / f'{style}-billboards.png').convert('RGBA')))
        for brush, (source, sx, sy) in BOARDS[style].items():
            rgba = derive_board(board, source, sx, sy)
            check_board(rgba, brush)
            x, y = (brush % BOARD_COLUMNS) * BOARD, (brush // BOARD_COLUMNS) * BOARD
            board[y:y + BOARD, x:x + BOARD] = rgba
        if style == 'painted-inked':
            warm = Image.open(args.sheets / 'inked-acacia-olive-winter.png').convert('RGBA')
            pack_authored_pairs(warm, crowns, board, style, (10, 11, 26, 15), (56,) * 4)
        pack_authored_pairs(cypresses, crowns, board, style, (30, 31), (19, 28), split=0.33)
        for name, brushes, sizes in BIOME_SHEETS:
            pack_authored_pairs(Image.open(args.sheets / name).convert('RGBA'), crowns, board, style, brushes, sizes)
        fix_premultiplied(crowns)
        Image.fromarray(crowns).save(args.output / f'{style}-crowns.png', optimize=True)
        Image.fromarray(board).save(args.output / f'{style}-billboards.png', optimize=True)


if __name__ == '__main__':
    main()
