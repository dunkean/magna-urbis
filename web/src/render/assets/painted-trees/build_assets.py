"""Rebuild the two PNG masters, manifest and visual proofs from individual ImageGen originals."""

import argparse
import ctypes
import hashlib
import json
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageColor, ImageDraw, ImageFilter, ImageFont
from scipy import ndimage


HERE = Path(__file__).resolve().parent
WEB = HERE.parents[3]
CELL = 256
SPAN = 218
SIZES = (256, 48, 18)
GROUND = "#767e64"
PAPER = "#eeead9"
TYPE_PANEL = "#e2decc"
DARK = "#24332b"
TEXT = "#2f4336"
REFS = (
    "forest-east", "forest-north", "forest-south", "park-square", "yard-trees",
    "scattered-trees", "orchard-rows", "orchard-north", "hedge-fields",
)


def use_asset_cores():
    if os.name == "nt":
        kernel = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel.GetCurrentProcess.restype = ctypes.c_void_p
        kernel.GetProcessAffinityMask.argtypes = (
            ctypes.c_void_p, ctypes.POINTER(ctypes.c_size_t), ctypes.POINTER(ctypes.c_size_t),
        )
        kernel.SetProcessAffinityMask.argtypes = (ctypes.c_void_p, ctypes.c_size_t)
        process = kernel.GetCurrentProcess()
        allowed, system = ctypes.c_size_t(), ctypes.c_size_t()
        if not kernel.GetProcessAffinityMask(process, ctypes.byref(allowed), ctypes.byref(system)):
            raise ctypes.WinError(ctypes.get_last_error())
        asset_cores = allowed.value & sum(1 << core for core in range(9, 24))
        if not asset_cores or not kernel.SetProcessAffinityMask(process, asset_cores):
            raise RuntimeError("CPU cores 9–23 are required for the Windows asset build")


def smoothstep(start, end, values):
    p = np.clip((values - start) / (end - start), 0.0, 1.0)
    return p * p * (3.0 - 2.0 * p)


def normalized_crown(source):
    with Image.open(source) as image:
        if image.mode != "RGBA":
            raise ValueError(f"{source}: expected real RGBA transparency, got {image.mode}")
        pixels = np.array(image)
    alpha = pixels[:, :, 3]
    labels, _ = ndimage.label(alpha >= 24, structure=np.ones((3, 3), dtype=bool))
    areas = np.bincount(labels.ravel())
    areas[0] = 0
    largest = areas.max()
    if largest < 1000 or np.count_nonzero(alpha < 9) < alpha.size * 0.08:
        raise ValueError(f"{source}: insufficient isolated coverage or transparent background")
    # Keep meaningful disconnected leaves and tips. Only dust and faint overspray are discarded.
    keep = (areas >= max(20, largest * 0.0007))[labels]
    keep = ndimage.binary_dilation(keep, iterations=4)
    alpha[~keep | (alpha < 9)] = 0
    crown = Image.fromarray(pixels)
    box = crown.getchannel("A").getbbox()
    if box[0] < 2 or box[1] < 2 or box[2] > crown.width - 2 or box[3] > crown.height - 2:
        raise ValueError(f"{source}: generator clipped the crown at a canvas edge")
    crown = crown.crop(box)
    factor = SPAN / max(crown.size)
    crown = crown.resize(tuple(round(d * factor) for d in crown.size), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (CELL, CELL))
    offset = tuple((CELL - d) // 2 for d in crown.size)
    canvas.paste(crown, offset)
    pixels = np.array(canvas)
    pixels[:, :, 3][pixels[:, :, 3] < 5] = 0
    return pixels, largest / int(areas[areas >= max(20, largest * 0.0007)].sum())


def split_layers(source):
    pixels, connected = normalized_crown(source)
    alpha = pixels[:, :, 3]
    coverage = alpha.astype(np.float32) / 255.0
    luma = (pixels[:, :, :3] @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)) / 255.0
    low, high = np.percentile(luma[alpha >= 220], (15, 90))
    value = (luma - low) / max(high - low, 0.10)
    distance = ndimage.distance_transform_edt(alpha >= 128)

    # Dark nearby pigment must have support across several pixels to become ink inside a crown.
    weight = ndimage.gaussian_filter(coverage, 0.85)
    smoothed = ndimage.gaussian_filter(value * coverage, 0.85) / np.maximum(weight, 0.025)
    clump_strokes = 0.25 * smoothstep(0.10, -0.33, smoothed) * smoothstep(2.0, 5.0, distance)
    edge = smoothstep(5.2, 1.2, distance)
    contour = edge * (0.13 + 0.42 * smoothstep(0.48, -0.28, value))
    ink_strength = np.maximum(contour, clump_strokes)
    # Coverage squared keeps compositing the translucent ink from fattening the antialiased edge.
    ink_alpha = np.rint(255.0 * ink_strength * coverage ** 2).astype(np.uint8)
    ink_alpha[ink_alpha < 4] = 0

    shade = np.clip(0.46 + 0.32 * value, 0.31, 0.86) + 0.17 * ink_strength
    for _ in range(3):
        shade = np.clip(shade + 0.60 - np.average(shade, weights=coverage), 0.32, 0.88)
    grey = np.rint(255.0 * shade).astype(np.uint8)
    grey[alpha == 0] = 0

    assert np.all(ink_alpha <= alpha)
    assert 0.595 <= np.average(grey, weights=coverage) / 255 <= 0.605
    assert np.quantile(grey[alpha >= 220], 0.85) - np.quantile(grey[alpha >= 220], 0.15) >= 18
    black = Image.new("L", (CELL, CELL))
    ink_image = Image.merge("RGBA", (black, black, black, Image.fromarray(ink_alpha)))
    gray_image = Image.fromarray(grey)
    shade_image = Image.merge("RGBA", (gray_image, gray_image, gray_image, Image.fromarray(alpha)))
    x0, y0, x1, y1 = shade_image.getchannel("A").getbbox()
    bounds = [x0, y0, x1 - x0, y1 - y0]
    assert max(bounds[2:]) == SPAN and x0 >= 18 and y0 >= 18 and x1 <= 237 and y1 <= 237
    assert abs(x0 + x1 - CELL) <= 1 and abs(y0 + y1 - CELL) <= 1
    return ink_image, shade_image, bounds, connected


def tint(ink, shade, color):
    grey = shade.getchannel("R")
    rgb = [
        grey.point([round(value * channel / 255) for value in range(256)])
        for channel in ImageColor.getrgb(color)
    ]
    return Image.alpha_composite(Image.merge("RGBA", (*rgb, shade.getchannel("A"))), ink)


def validate_small(stamp, alpha):
    """Keep alpha and value legible at all proof sizes, including open branch and frond brushes."""
    for source_size, size in ((256, 48), (256, 18), (128, 48), (64, 18)):
        source = (source_size, source_size)
        target = (size, size)
        symbol = stamp.resize(source, Image.Resampling.LANCZOS).resize(target, Image.Resampling.LANCZOS)
        mask = alpha.resize(source, Image.Resampling.LANCZOS).resize(target, Image.Resampling.LANCZOS)
        visible = np.array(mask) >= 48
        assert visible.sum() >= (size * size) * 0.07
        assert np.array(mask).max() >= 160
        luma = np.asarray(symbol.convert("L"))[visible]
        assert np.percentile(luma, 90) - np.percentile(luma, 10) >= 12


def font(size, serif=False, bold=False):
    names = ("georgia.ttf", "DejaVuSerif.ttf") if serif else (
        ("segoeuib.ttf", "DejaVuSans-Bold.ttf") if bold else ("segoeui.ttf", "DejaVuSans.ttf")
    )
    for name in names:
        for path in (Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts" / name, name):
            try:
                return ImageFont.truetype(str(path), size)
            except OSError:
                pass
    return ImageFont.load_default(size=size)


def contact_sheet(groups, references, destination):
    tile = CELL
    step = tile + 8
    group_width = step * max(len(variants) for _, _, variants in groups) + 16
    group_height = 373
    group_x = (34, 34 + group_width + 16)
    rail_x = group_x[1] + group_width + 22
    rail_width = 530
    start_y = 140
    width = rail_x + rail_width + 34
    rows = (len(groups) + 1) // 2
    height = start_y + rows * group_height + 28
    sheet = Image.new("RGB", (width, height), PAPER)
    draw = ImageDraw.Draw(sheet)
    draw.rectangle((0, 0, width, 108), fill=DARK)
    draw.text((34, 14), "Magna Urbis  /  Lot trees", font=font(54, serif=True), fill=PAPER)
    draw.text((width - 35, 40), f"{len(groups)} brush families   ·   {sum(len(g[2]) for g in groups)} individual crowns",
              anchor="ra", font=font(28), fill=PAPER)
    draw.text((34, 117), "Tinted masters with 48 px and 18 px map proofs below each", font=font(18), fill=TEXT)
    for index, (_, family, variants) in enumerate(groups):
        x = group_x[index % 2]
        y = start_y + index // 2 * group_height
        draw.rounded_rectangle((x, y, x + group_width - 1, y + group_height - 13), radius=9, fill=TYPE_PANEL)
        draw.text((x + 14, y + 7), family["name"], font=font(26, bold=True), fill=TEXT)
        draw.ellipse((x + group_width - 128, y + 10, x + group_width - 108, y + 30),
                     fill=family["suggestedBaseColor"], outline=TEXT)
        draw.text((x + group_width - 14, y + 8), family["suggestedBaseColor"], anchor="ra", font=font(19), fill=TEXT)
        for column, (variant, stamp, _) in enumerate(variants):
            px = x + 12 + column * step
            py = y + 42
            draw.rectangle((px, py, px + tile - 1, py + tile - 1), fill=GROUND)
            sheet.paste(stamp, (px, py), stamp)
            draw.text((px + 9, py + 7), variant, font=font(18, bold=True), fill="#e1e4d4")
            for dx, size in zip((6, 108), SIZES[1:]):
                proof = stamp.resize((size, size), Image.Resampling.LANCZOS)
                sy = y + 305 + (48 - size) // 2
                draw.rectangle((px + dx, sy, px + dx + size - 1, sy + size - 1), fill=GROUND)
                sheet.paste(proof, (px + dx, sy), proof)
                draw.text((px + dx + size + 8, y + 319), f"{size} px", font=font(17), fill=TEXT)

    draw.rounded_rectangle((rail_x, start_y, rail_x + rail_width, height - 31), radius=9, fill=DARK)
    draw.text((rail_x + 18, start_y + 12), "Owner’s reference crops", font=font(27, bold=True), fill=PAPER)
    slot = (height - start_y - 93) // len(REFS)
    for index, key in enumerate(REFS):
        y = start_y + 61 + index * slot
        ref = references[key].copy()
        ref.thumbnail((rail_width - 36, slot - 50), Image.Resampling.LANCZOS)
        draw.text((rail_x + 18, y), key.replace("-", " ").capitalize(), font=font(20), fill=PAPER)
        sheet.paste(ref, (rail_x + (rail_width - ref.width) // 2, y + 34 + (slot - 50 - ref.height) // 2))
    sheet.save(destination, quality=94, subsampling=0, optimize=True)


def mottled_ground(size, rng):
    width, height = size
    tone = np.zeros((height, width), dtype=np.float32)
    for step, amplitude in ((182, 12.0), (71, 5.6), (19, 2.0), (6, 0.85)):
        shape = (max(2, height // step), max(2, width // step))
        pattern = Image.fromarray(rng.normal(0, amplitude, shape).astype(np.float32))
        tone += np.asarray(pattern.resize(size, Image.Resampling.BICUBIC))
    tone += rng.normal(0, 0.57, tone.shape)
    ground = np.array([113, 120, 99]) + tone[:, :, None] * np.array([0.93, 1.04, 0.82])
    panel = Image.fromarray(np.rint(np.clip(ground, 0, 255)).astype(np.uint8)).convert("RGBA")
    flecks = Image.new("RGBA", size)
    draw = ImageDraw.Draw(flecks)
    for _ in range(355):
        x, y = rng.integers((0, 0), (width, height))
        r = int(rng.integers(1, 4))
        draw.ellipse((x - r, y - r, x + r + 2, y + r), fill=(163, 146, 94, int(rng.integers(13, 57))))
    panel.alpha_composite(flecks.filter(ImageFilter.GaussianBlur(1.0)))
    return panel


def forest_mock(groups, reference, destination):
    rng = np.random.default_rng(12831)
    width, height = reference.size
    library = {key: sprites for key, _, sprites in groups}
    ground = mottled_ground((width, height), rng)
    crowns = []
    for grid_y in range(-24, height + 35, 51):
        for grid_x in range(-20, width + 35, 48):
            x = grid_x + rng.uniform(-17, 17)
            y = grid_y + rng.uniform(-17, 17)
            gap = 303 + 72 * np.sin(y / 129) + 22 * np.cos(y / 73)
            opening = 0.68 - 0.48 * np.exp(-((y - 423) / 108) ** 2)
            density = 0.89 - opening * np.exp(-((x - gap) / 61) ** 2)
            if x < 128 and y < 285:
                density -= 0.36
            if rng.random() > density:
                continue
            species = rng.choice(("broadleaf-large", "broadleaf-medium", "spruce", "birch"),
                                 p=(0.40, 0.30, 0.27, 0.03))
            _, stamp, alpha = library[species][int(rng.integers(0, len(library[species])))]
            diameters = {"broadleaf-large": (85, 117), "broadleaf-medium": (51, 91),
                         "spruce": (52, 89), "birch": (40, 66)}
            size = int(rng.integers(*diameters[species]))
            xy = (round(x - size / 2), round(y - size / 2))
            color = stamp.resize((size, size), Image.Resampling.LANCZOS)
            if rng.random() < 0.55:
                level = float(rng.uniform(0.91, 1.07))
                rgb = color.convert("RGB").point([min(255, round(i * level)) for i in range(256)] * 3)
                color = Image.merge("RGBA", (*rgb.split(), color.getchannel("A")))
            crowns.append((y, xy, size, color, alpha.resize((size, size), Image.Resampling.LANCZOS)))
    shadows = Image.new("L", (width, height))
    for _, (x, y), size, _, alpha in crowns:
        local = Image.new("L", (width, height))
        local.paste(alpha, (x + round(size * 0.13), y + round(size * 0.19)))
        shadows = ImageChops.lighter(shadows, local)
    shadows = shadows.filter(ImageFilter.GaussianBlur(0.9)).point([round(i * 0.69) for i in range(256)])
    shadow = Image.new("RGBA", ground.size, "#303a30")
    shadow.putalpha(shadows)
    ground.alpha_composite(shadow)
    for _, xy, _, crown, _ in sorted(crowns, key=lambda mark: mark[0]):
        ground.alpha_composite(crown, xy)

    pad, gutter, title = 22, 16, 94
    board = Image.new("RGB", (2 * width + 2 * pad + gutter, height + title + pad), DARK)
    draw = ImageDraw.Draw(board)
    draw.text((pad, 9), "Forest edge", font=font(41, serif=True), fill=PAPER)
    draw.text((pad, 63), "Lot trees / painted brush mock", font=font(19, bold=True), fill=PAPER)
    draw.text((pad + width + gutter, 63), "Owner reference / forest-east.png", font=font(19, bold=True), fill=PAPER)
    board.paste(ground, (pad, title))
    board.paste(reference, (pad + width + gutter, title))
    board.save(destination, optimize=True)


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def generate(references_path, originals, output):
    catalog = json.loads((HERE / "prompts.json").read_text(encoding="utf-8"))
    manifest = {
        "version": 1,
        "cell": [CELL, CELL],
        "format": "RGBA PNG",
        "compositing": "sRGB shade value times tint; black ink source-over; use shade alpha for the shadow",
        "radiusConvention": "Half the longest alpha-bound span divided by the 256 px cell width.",
        "boundsConvention": "x, y, width, height in master pixels, with an exclusive right and bottom.",
        "light": "northwest",
        "rustCrownKinds": {"broadleaf": "Broadleaf", "conifer": "Needle", "bare": "Bare", "palm": "Palm"},
        "types": {},
    }
    master_bytes = original_bytes = 0
    original_hashes, master_hashes = set(), set()
    groups = []
    for key, entry in catalog["types"].items():
        family = {
            k: entry[k] for k in (
                "name", "biomes", "cultures", "landUses", "placements", "crownKinds",
                "suggestedBaseColor", "paletteNote",
            )
        }
        family["crownRadiusFraction"] = SPAN / (2 * CELL)
        family["referenceCrops"] = sorted({item["referenceCrop"] for item in entry["prompts"].values()})
        family["files"] = files = []
        samples = []
        assert 6 <= len(entry["prompts"]) <= 8
        for variant, prompt in entry["prompts"].items():
            folder = HERE / "source" / key
            original = originals / key / f"{variant}.png"
            original_hash = digest(original)
            assert original_hash not in original_hashes, original
            original_hashes.add(original_hash)
            original_bytes += original.stat().st_size
            ink, shade, bounds, connected = split_layers(original)
            stamp = tint(ink, shade, entry["suggestedBaseColor"])
            try:
                validate_small(stamp, shade.getchannel("A"))
            except AssertionError as error:
                raise ValueError(f"{key}/{variant}: weak small-size alpha or contrast") from error
            ink_path, shade_path = (folder / f"{variant}-{layer}.png" for layer in ("ink", "shade"))
            for image, path in [(ink, ink_path), (shade, shade_path)]:
                image.save(path, optimize=True)
                master_hash = digest(path)
                assert master_hash not in master_hashes, path
                master_hashes.add(master_hash)
                master_bytes += path.stat().st_size
            files.append({
                "id": variant,
                "ink": ink_path.relative_to(HERE).as_posix(),
                "shade": shade_path.relative_to(HERE).as_posix(),
                "original": original.relative_to(originals).as_posix(),
                "originalSha256": original_hash,
                "referenceCrop": prompt["referenceCrop"],
                "alphaBounds": bounds,
            })
            if connected < 0.93:
                print(f"Review open silhouette {key}/{variant}: {connected:.1%} connected")
            samples.append((variant, stamp, shade.getchannel("A")))
        groups.append((key, family, samples))
        manifest["types"][key] = family
    manifest["masterBytes"] = master_bytes
    manifest["originalBytes"] = original_bytes
    (HERE / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    references = {}
    for key in REFS:
        with Image.open(references_path / f"{key}.png") as image:
            references[key] = image.convert("RGB")
    output.mkdir(parents=True, exist_ok=True)
    contact_sheet(groups, references, output / "contact.jpg")
    forest_mock(groups, references["forest-east"], output / "forest-mock.png")
    print(f"{len(groups)} types; {len(original_hashes)} originals; {len(master_hashes)} masters")
    print(f"{master_bytes:,} master bytes; {original_bytes:,} original bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("references", type=Path, help="directory with the owner’s tree reference crops")
    # The 1254 px ImageGen originals live in the owner's asset archive, not in the repository (see PROVENANCE.md).
    parser.add_argument("--originals", type=Path, required=True, help="archive directory with <type>/<variant>.png originals")
    parser.add_argument("--out", type=Path, default=WEB / "out" / "one-backend" / "lot-trees")
    args = parser.parse_args()
    use_asset_cores()
    generate(args.references, args.originals, args.out)
