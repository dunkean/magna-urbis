"""Build the static debug grid from the plan and the captured PNGs."""

import argparse
from datetime import date
from html import escape
import json
from pathlib import Path
import re

from gallery_doc_links import add_links


GRID = Path(__file__).resolve().parents[1] / "out" / "debug-grid"
REVIEW_SCRIPT = Path(__file__).resolve().parent / "sheets" / "review_page.js"
SITE = "https://magna-urbis.org/"
PUBLIC_IMAGES = SITE + "gallery/v2/img/"
# Artifact sprite sheets: one per culture, its views in plan order on a 3 x 3 grid of 7:5 cells.
SHEET_COLUMNS, SHEET_ROWS, CELL = 3, 3, (490, 350)
MONTHS = (
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
)
CSS = """
:root { color-scheme: light dark; --page: #f4f0e7; --card: #fffaf0; --text: #282821;
  --muted: #625e51; --border: #dbd3c4; --link: #315a51; }
@media (prefers-color-scheme: dark) {
  :root { --page: #201f1b; --card: #292822; --text: #eee8d8; --muted: #c2b9a7;
    --border: #49463a; --link: #a4d5c6; }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--text); font: 16px/1.5 Georgia, serif; }
header, main, footer { max-width: 1540px; margin: auto; padding-inline: clamp(16px, 3vw, 42px); }
header { padding-top: 30px; }
h1 { margin: 0; font-size: clamp(30px, 5vw, 48px); line-height: 1.15; }
header p { margin: 8px 0 20px; color: var(--muted); }
a { color: var(--link); }
.filters { background: var(--page); position: sticky; z-index: 1; top: 0; margin: 0;
  display: flex; flex-wrap: wrap; align-items: end; gap: 8px 16px; padding: 12px 0;
  border-block: 1px solid var(--border); font: 14px/1.35 system-ui, sans-serif; }
label { display: grid; gap: 4px; }
select { background: var(--card); color: var(--text); border: 1px solid var(--border);
  border-radius: 4px; padding: 6px 9px; font: inherit; max-width: 100%; }
#result { color: var(--muted); padding-block: 6px; margin: 0; }
[hidden] { display: none !important; }
section { border-bottom: 1px solid var(--border); padding-block: 20px; }
h2 { margin: 0 0 10px; font-size: 24px; }
.shots { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 12px; }
.shots + .shots:has(figure:not([hidden])) { margin-top: 12px; }
.shots:not(:has(figure:not([hidden]))) { display: none; }
@media (max-width: 1150px) { .shots { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (max-width: 720px) { .shots { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 420px) { .shots { grid-template-columns: 1fr; } }
figure { margin: 0; overflow: hidden; border: 1px solid var(--border);
  border-radius: 6px; background: var(--card); }
figure > a { display: block; cursor: zoom-in; }
img { display: block; width: 100%; height: auto; }
.missing { display: grid; place-items: center; aspect-ratio: 7/5; border-bottom: 1px solid var(--border);
  color: var(--muted); font: 14px system-ui, sans-serif; }
figcaption { padding: 9px 11px 11px; font: 13px/1.4 system-ui, sans-serif; }
figcaption p { margin: 0 0 6px; font-weight: 650; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; margin: 0; }
dt { color: var(--muted); }
dd { margin: 0; }
footer { padding-block: 24px 44px; }
"""
ARTIFACT_CSS = """
.sheet-preview { position: relative; overflow: hidden; aspect-ratio: 7/5; }
.sheet-preview img { position: absolute; width: 300%; height: auto; max-width: none;
  top: calc(-100% * var(--row)); left: calc(-100% * var(--column)); }
.status-line { display: flex; flex-wrap: wrap; gap: 4px 14px; color: var(--muted); margin: 0; padding-block: 6px; }
.badge { display: inline-block; margin-left: 6px; padding: 0 7px; border-radius: 9px; font-size: 12px;
  font-weight: 600; background: #f2d27a; color: #3b2f05; }
.badge[data-state="ok"] { background: #b9dfb0; color: #173b12; }
.badge[data-state="fix"] { background: #f0a8a0; color: #4a0f09; }
.review { display: grid; gap: 6px; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border); }
.review .marks { display: flex; gap: 14px; }
.review label { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; }
.review textarea { width: 100%; min-height: 48px; resize: vertical; background: var(--page); color: var(--text);
  border: 1px solid var(--border); border-radius: 4px; padding: 5px 7px; font: 13px/1.4 system-ui, sans-serif; }
figure[data-review="fix"] { border-color: #c9584c; }
.read-only .review label { cursor: default; opacity: .7; }
"""
FILTER_SCRIPT = """
const form = document.querySelector('.filters');
const filters = [...form.querySelectorAll('select')];
const sections = [...document.querySelectorAll('main section')].map(section => ({
  section, cards: [...section.querySelectorAll('figure')]
}));
const query = new URLSearchParams(location.search);
for (const filter of filters) {
  const value = query.get(filter.name);
  if ([...filter.options].some(option => option.value === value)) filter.value = value;
}
function apply() {
  let images = 0;
  let cultures = 0;
  for (const {section, cards} of sections) {
    for (const card of cards) {
      card.hidden = filters.some(({name, value}) =>
        value && (name === 'culture' ? section : card).dataset[name] !== value);
      if (!card.hidden) images++;
    }
    section.hidden = cards.every(card => card.hidden);
    if (!section.hidden) cultures++;
  }
  document.querySelector('#result').textContent =
    `${images} ${images === 1 ? 'view' : 'views'} · ${cultures} ${cultures === 1 ? 'culture' : 'cultures'}`;
  document.querySelector('#empty').hidden = images > 0;
  const url = new URL(location.href);
  for (const {name, value} of filters) {
    if (value) url.searchParams.set(name, value);
    else url.searchParams.delete(name);
  }
  history.replaceState(null, '', url);
}
form.addEventListener('change', apply);
form.addEventListener('submit', event => event.preventDefault());
apply();
"""


def label(value):
    return value.replace("-", " ").replace("+", " + ").capitalize()


def caption_fields(row, shot, rules):
    style = rules["styles"][shot["style"]]["label"]
    variant = shot.get("composition", {}).get("ground", {}).get("variant")
    illustration_label = {"fantasy-color": "watercolour", "fantasy-ink": "ink"}
    if variant:
        style = f"{style} · {illustration_label[variant]}"
    terrain = "Plain" if row["terrain"] == "flat" else label(row["terrain"])
    return style, {
        "Style": style,
        "Season": label(shot["season"]),
        "Biome": label(row["biome"]),
        "Terrain": f'{terrain} · {row["source"]}',
        "Form": label(row["form"]),
        "Setting": " + ".join(label(form).lower() for form in row["coastForms"]) + " · river"
        if row["coastForms"] else "Inland",
    }


def figure(row, shot, rules, dimension, image, review=False):
    """One view card; `image` is the ready <a>/<img> markup or None while the capture is pending."""
    view = rules["views"][shot["view"]]
    heading = f'{view["label"]} · {row["population"]:,}'
    _, fields = caption_fields(row, shot, rules)
    caption = "".join(f"<dt>{key}</dt><dd>{escape(value)}</dd>" for key, value in fields.items())
    data = {"view": dimension, "style": shot["style"], "season": shot["season"], "biome": row["biome"]}
    extra = ""
    if review and image:
        data |= {"id": f'{row["culture"]}__{shot["view"]}', "review": "todo"}
        extra = (
            '<div class="review"><div class="marks"><label><input type="checkbox" name="ok"> OK</label>'
            '<label><input type="checkbox" name="fix"> à corriger</label></div>'
            '<textarea rows="2" placeholder="Commentaire" aria-label="Commentaire"></textarea></div>'
        )
    attrs = " ".join(f'data-{key}="{escape(value)}"' for key, value in data.items())
    badge = '<span class="badge" data-state="todo">à vérifier</span>' if extra else ""
    image = image or '<div class="missing">Capture pending</div>'
    return f'<figure {attrs}>{image}<figcaption><p>{escape(heading)}{badge}</p><dl>{caption}</dl>{extra}</figcaption></figure>'


def select(name, choices, text=None):
    options = "".join(f'<option value="{escape(id)}">{escape(text)}</option>' for id, text in choices)
    return f'<label>{text or label(name)}<select name="{name}"><option value="">All</option>{options}</select></label>'


def build(grid, out, preview=False, capture_date=None, image_folder=None, round_tag=None):
    """Write the static gallery, or with `round_tag` the artifact page (sprite sheets and review marks)."""
    artifact = round_tag is not None
    plan = json.loads((grid / "debug-grid-plan.json").read_text(encoding="utf-8"))
    rules = plan["rules"]
    groups = {profile["id"]: {"2d": [], "3d": []} for profile in plan["cultures"]}
    sources = {
        shot["image"]: grid / shot["image"]
        for row in plan["contexts"]
        for shot in row["shots"]
    }
    missing = [path for path in sources.values() if not path.is_file()]
    if missing and not preview:
        raise SystemExit(f"{len(missing)} captures are missing. First missing image: {missing[0]}")

    def public_path(image):
        """img/<folder>/<culture>/<view>.jpg; the folder defaults to the capture generation tag."""
        relative = Path(image).relative_to("shots")
        folder = image_folder or relative.parts[0]
        return Path(folder, *relative.parts[1:]).with_suffix(".jpg")

    # Plan order of each culture's views gives its cell on the culture's sprite sheet.
    cells = {}
    for row in plan["contexts"]:
        for shot in row["shots"]:
            index = sum(1 for key in cells if key[0] == row["culture"])
            cells[row["culture"], shot["image"]] = divmod(index, SHEET_COLUMNS)[::-1]

    images = {}
    if len(missing) < len(sources):
        from PIL import Image

        sheets = {}
        for row in plan["contexts"]:
            for shot in row["shots"]:
                src = sources[shot["image"]]
                if not src.is_file():
                    continue
                with Image.open(src) as original:
                    picture = original.convert("RGB")
                if artifact:
                    culture = row["culture"]
                    if culture not in sheets:
                        sheets[culture] = Image.new("RGB", (CELL[0] * SHEET_COLUMNS, CELL[1] * SHEET_ROWS), (32, 31, 27))
                    column, line = cells[culture, shot["image"]]
                    sheets[culture].paste(picture.resize(CELL, Image.Resampling.LANCZOS), (column * CELL[0], line * CELL[1]))
                    images[shot["image"]] = (f"sheets/{culture}.jpg?v={round_tag}", column, line)
                    continue
                dst = out / "img" / public_path(shot["image"])
                dst.parent.mkdir(parents=True, exist_ok=True)
                picture.thumbnail((1400, 1000), Image.Resampling.LANCZOS)
                picture.save(dst, quality=86, optimize=True, progressive=True)
                images[shot["image"]] = (dst, *picture.size)
        for culture, sheet in sheets.items():
            dst = out / "sheets" / f"{culture}.jpg"
            dst.parent.mkdir(parents=True, exist_ok=True)
            sheet.save(dst, quality=82, optimize=True, progressive=True)

    views = set()
    for row in plan["contexts"]:
        for shot in row["shots"]:
            dimension = "3d" if "pairedWith" in rules["views"][shot["view"]] else "2d"
            style, _ = caption_fields(row, shot, rules)
            heading = f'{rules["views"][shot["view"]]["label"]} · {row["population"]:,}'
            alt = escape(f'{label(row["culture"])} · {heading} · {style}')
            image = None
            if artifact and shot["image"] in images:
                sheet, column, line = images[shot["image"]]
                full = escape(PUBLIC_IMAGES + public_path(shot["image"]).as_posix())
                image = (
                    f'<a class="sheet-preview" href="{full}" target="_blank" rel="noopener" style="--column:{column};--row:{line}">'
                    f'<img src="{escape(sheet)}" alt="{alt}" width="{CELL[0] * SHEET_COLUMNS}" height="{CELL[1] * SHEET_ROWS}" loading="lazy" decoding="async"></a>'
                )
                views.add(shot["view"])
            elif shot["image"] in images:
                path, width, height = images[shot["image"]]
                link = escape(path.relative_to(out).as_posix())
                image = f'<a href="{link}"><img src="{link}" alt="{alt}" width="{width}" height="{height}" loading="lazy" decoding="async"></a>'
            groups[row["culture"]][dimension].append((image is not None, figure(row, shot, rules, dimension, image, artifact)))

    def shot_group(cards):
        return f'<div class="shots">{"".join(card for _, card in cards)}</div>'

    # The artifact preview of a partial capture lists only cultures with at least one capture.
    shown = {id: shots for id, shots in groups.items() if not artifact or any(ok for ok, _ in shots["2d"] + shots["3d"])}
    sections = "\n".join(
        f'<section id="{escape(id)}" data-culture="{escape(id)}"><h2>{escape(label(id))}</h2>'
        f'{shot_group(shots["2d"])}{shot_group(shots["3d"])}</section>'
        for id, shots in shown.items()
    )
    filters = "".join((
        select("view", [("2d", "2D"), ("3d", "3D")]),
        select("style", [(id, props["label"]) for id, props in rules["styles"].items()]),
        select("season", [(id, label(id)) for id in rules["seasons"]]),
        select("biome", [(id, label(id)) for id in sorted(rules["biomes"])]),
        select("culture", [(id, label(id)) for id in sorted(shown)]),
        select("review", [("todo", "à vérifier seulement"), ("fix", "à corriger"), ("ok", "OK")], "Review") if artifact else "",
    ))
    title = "Magna Urbis — Debug grid"
    available = len(sources) - len(missing)
    intro = (
        f'Plan preview · {available} of {len(sources)} captures available.'
        if preview else f'{len(groups)} cultures · {len(sources)} views of villages, tribes and towns.'
    )
    if rules.get("display"):
        intro = f'{intro} {rules["display"]["label"]}.'
    if capture_date:
        month = MONTHS[capture_date.month - 1]
        intro = f'{month} {capture_date.day}, {capture_date.year} · {intro}'
    if artifact:
        intro = f'Review round {round_tag} · {intro}'
        status = '<p class="status-line"><span id="review-counts"></span><span id="sync" role="status"></span></p>'
        config = json.dumps({"round": round_tag, "views": sorted(views)}).replace("<", "\\u003c")
        script = f'<script type="application/json" id="review-config">{config}</script><script>{REVIEW_SCRIPT.read_text(encoding="utf-8")}</script>'
        gallery_link = f'<p><a href="{SITE}gallery/v2/" target="_blank" rel="noopener">Full-size gallery</a></p>'
        css = CSS + ARTIFACT_CSS
    else:
        status, gallery_link, css = "", "", CSS
        script = f"<script>{FILTER_SCRIPT}</script>"
    page = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title><style>{css}</style></head>
<body><header><h1>{title}</h1><p>{escape(intro)}</p>{gallery_link}</header>
<main><form class="filters" aria-label="Filter debug grid">{filters}
<p id="result" role="status">{len(sources)} views · {len(groups)} cultures</p>{status}</form>
<p id="empty" hidden>No views match these filters.</p>
{sections}</main>
<footer><a href="../../">Open Magna Urbis</a></footer>
{script}</body></html>
"""
    out.mkdir(parents=True, exist_ok=True)
    index = out / "index.html"
    index.write_text(page, encoding="utf-8")
    add_links(index)
    if artifact:
        # The artifact is served from claude.ai: site links must be absolute.
        index.write_text(index.read_text(encoding="utf-8").replace('href="../../', f'href="{SITE}'), encoding="utf-8")
        files = len(list(out.rglob("*")))
        print(f"Artifact: {len(shown)} cultures, {available} views on {len(list((out / 'sheets').glob('*.jpg')))} sheets, {files} files in {out}")
    else:
        print(f"{len(groups)} cultures, {len(sources)} views, {len(images)} images in {index}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--grid", type=Path, default=GRID, help="directory with the plan and shots")
    parser.add_argument("--out", type=Path, help="directory for the gallery")
    parser.add_argument("--preview", action="store_true", help="show placeholders where captures are pending")
    parser.add_argument("--capture-date", type=date.fromisoformat, metavar="YYYY-MM-DD", help="show the capture date in English")
    parser.add_argument("--image-folder", metavar="NAME", help="image folder under img/ (default: the capture generation tag; the artifact uses --round)")
    parser.add_argument("--artifact", type=Path, metavar="DIR", help="write the claude.ai artifact page (sprite sheets, review marks) to DIR")
    parser.add_argument("--round", metavar="TAG", help="review round of the artifact, e.g. v7-20261219; also its public image folder")
    args = parser.parse_args()
    if args.artifact:
        if not args.round or not re.fullmatch(r"[A-Za-z0-9.~:@+-]+", args.round):
            parser.error("--artifact needs --round TAG (letters, digits and . ~ : @ + -)")
        build(args.grid, args.artifact, args.preview, args.capture_date, args.image_folder or args.round, args.round)
    else:
        build(args.grid, args.out or args.grid / ("gallery-preview" if args.preview else "gallery"), args.preview, args.capture_date, args.image_folder)
