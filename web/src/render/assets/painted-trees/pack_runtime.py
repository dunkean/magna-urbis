"""Pack the 256 px brush masters into the runtime atlases shared by the Rust ground kernel and the web town stamps.

Each atlas cell holds one brush, in manifest order on a 16-column grid: R = neutral shade, G = ink coverage, B = 0,
A = crown coverage. Shade is stored straight (not premultiplied) and bled outward under zero coverage, so bilinear
sampling at a crown edge never pulls in black.
"""

import argparse
import importlib.util
import json
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
COLUMNS = 16
# A 128 px cell does not fit the budget: its shade plane alone takes 0.9 MB, and 2.2 MB with ink and coverage, so
# close views magnify the 64 px cell (its crown spans 54 px) instead.
CELLS = (32, 64)
# The atlas files together ship in the web bundle and in the WASM ground kernel.
BUDGET = 1_500_000
FAMILY_KEYS = ("biomes", "cultures", "landUses", "placements", "crownKinds")


def asset_cores():
    # Python -I keeps this directory off sys.path, so the shared core pinning is loaded by file.
    spec = importlib.util.spec_from_file_location("build_assets", HERE / "build_assets.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.use_asset_cores()


def channel(image, index):
    return np.asarray(image.getchannel(index), dtype=np.float32)


def downsample(plane, size):
    resized = Image.fromarray(plane).resize((size, size), Image.Resampling.LANCZOS)
    return np.asarray(resized, dtype=np.float32)


def brush(shade_path, ink_path, size):
    with Image.open(shade_path) as shade_image, Image.open(ink_path) as ink_image:
        shade = channel(shade_image, "R")
        coverage = channel(shade_image, "A")
        ink = channel(ink_image, "A")
    alpha = np.clip(downsample(coverage, size), 0.0, 255.0)
    # Resample shade weighted by coverage so the transparent black surround does not darken the rim.
    weighted = downsample(shade * coverage, size)
    straight = np.where(alpha > 0.5, weighted / np.maximum(alpha, 0.5), 0.0)
    known = alpha > 0.5
    mean = straight[known].mean() if known.any() else 153.0
    straight[~known] = mean
    ink_small = np.clip(downsample(ink, size), 0.0, 255.0)
    ink_small = np.minimum(ink_small, alpha)
    planes = [straight, ink_small, np.zeros_like(alpha), alpha]
    return np.stack([np.rint(np.clip(p, 0.0, 255.0)) for p in planes], axis=-1).astype(np.uint8)


def pack(out):
    manifest = json.loads((HERE / "manifest.json").read_text(encoding="utf-8"))
    entries, families = [], {}
    for name, family in manifest["types"].items():
        families[name] = {
            "first": len(entries),
            "count": len(family["files"]),
            "radius": family["crownRadiusFraction"],
            "tint": family["suggestedBaseColor"],
            **{key: family[key] for key in FAMILY_KEYS},
        }
        entries.extend((HERE / f["shade"], HERE / f["ink"]) for f in family["files"])
    rows = -(-len(entries) // COLUMNS)
    out.mkdir(parents=True, exist_ok=True)
    total = 0
    for cell in CELLS:
        atlas = np.zeros((rows * cell, COLUMNS * cell, 4), dtype=np.uint8)
        for index, (shade, ink) in enumerate(entries):
            y, x = divmod(index, COLUMNS)
            atlas[y * cell:(y + 1) * cell, x * cell:(x + 1) * cell] = brush(shade, ink, cell)
        path = out / f"trees-{cell}.png"
        Image.fromarray(atlas).save(path, optimize=True, compress_level=9)
        total += path.stat().st_size
        print(f"{path.name}: {atlas.shape[1]}x{atlas.shape[0]}, {path.stat().st_size:,} bytes")
    if total > BUDGET:
        raise SystemExit(f"runtime atlases take {total:,} bytes, over the {BUDGET:,} byte budget")
    atlas_json = {"cells": list(CELLS), "columns": COLUMNS, "brushes": len(entries), "families": families}
    (out / "atlas.json").write_text(json.dumps(atlas_json, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{len(families)} families, {len(entries)} brushes, {total:,} atlas bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=HERE / "runtime")
    args = parser.parse_args()
    asset_cores()
    pack(args.out)
