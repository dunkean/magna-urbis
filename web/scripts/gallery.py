"""Build the static debug grid from the plan and the captured PNGs."""

import argparse
from datetime import date
from html import escape
import json
from pathlib import Path

from gallery_doc_links import add_links


GRID = Path(__file__).resolve().parents[1] / "out" / "debug-grid"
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


def figure(row, shot, rules, dimension, target, out):
    view = rules["views"][shot["view"]]
    heading = f'{view["label"]} · {row["population"]:,}'
    style = rules["styles"][shot["style"]]["label"]
    variant = shot.get("composition", {}).get("ground", {}).get("variant")
    illustration_label = {"fantasy-color": "watercolour", "fantasy-ink": "ink"}
    if variant:
        style = f"{style} · {illustration_label[variant]}"

    terrain = "Plain" if row["terrain"] == "flat" else label(row["terrain"])
    fields = {
        "Style": style,
        "Season": label(shot["season"]),
        "Biome": label(row["biome"]),
        "Terrain": f'{terrain} · {row["source"]}',
        "Form": label(row["form"]),
        "Setting": " + ".join(label(form).lower() for form in row["coastForms"]) + " · river"
        if row["coastForms"] else "Inland",
    }
    caption = "".join(f"<dt>{key}</dt><dd>{escape(value)}</dd>" for key, value in fields.items())
    attrs = ' '.join(
        f'data-{key}="{escape(value)}"'
        for key, value in {"view": dimension, "style": shot["style"], "season": shot["season"], "biome": row["biome"]}.items()
    )
    if target:
        path, width, height = target
        link = escape(path.relative_to(out).as_posix())
        alt = escape(f'{label(row["culture"])} · {heading} · {style}')
        image = f'<a href="{link}"><img src="{link}" alt="{alt}" width="{width}" height="{height}" loading="lazy" decoding="async"></a>'
    else:
        image = '<div class="missing">Capture pending</div>'
    return f'<figure {attrs}>{image}<figcaption><p>{escape(heading)}</p><dl>{caption}</dl></figcaption></figure>'


def select(name, choices):
    options = "".join(f'<option value="{escape(id)}">{escape(text)}</option>' for id, text in choices)
    return f'<label>{label(name)}<select name="{name}"><option value="">All</option>{options}</select></label>'


def build(grid, out, preview=False, capture_date=None):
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

    assets = {}
    if len(missing) < len(sources):
        from PIL import Image

        for image, src in sources.items():
            if not src.is_file():
                continue
            dst = (out / "img" / Path(image).relative_to("shots")).with_suffix(".jpg")
            dst.parent.mkdir(parents=True, exist_ok=True)
            with Image.open(src) as original:
                picture = original.convert("RGB")
                picture.thumbnail((1400, 1000), Image.Resampling.LANCZOS)
                picture.save(dst, quality=86, optimize=True, progressive=True)
                assets[image] = (dst, *picture.size)

    for row in plan["contexts"]:
        for shot in row["shots"]:
            dimension = "3d" if "pairedWith" in rules["views"][shot["view"]] else "2d"
            groups[row["culture"]][dimension].append(figure(row, shot, rules, dimension, assets.get(shot["image"]), out))

    def shot_group(cards):
        return f'<div class="shots">{"".join(cards)}</div>'

    sections = "\n".join(
        f'<section id="{escape(id)}" data-culture="{escape(id)}"><h2>{escape(label(id))}</h2>'
        f'{shot_group(shots["2d"])}{shot_group(shots["3d"])}</section>'
        for id, shots in groups.items()
    )
    filters = "".join((
        select("view", [("2d", "2D"), ("3d", "3D")]),
        select("style", [(id, props["label"]) for id, props in rules["styles"].items()]),
        select("season", [(id, label(id)) for id in rules["seasons"]]),
        select("biome", [(id, label(id)) for id in sorted(rules["biomes"])]),
        select("culture", [(id, label(id)) for id in sorted(groups)]),
    ))
    title = "Magna Urbis — Debug grid"
    intro = (
        f'Plan preview · {len(sources) - len(missing)} of {len(sources)} captures available.'
        if preview else f'{len(groups)} cultures · {len(sources)} views of villages, tribes and towns.'
    )
    if capture_date:
        month = MONTHS[capture_date.month - 1]
        intro = f'{month} {capture_date.day}, {capture_date.year} · {intro}'
    page = f"""<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title><style>{CSS}</style></head>
<body><header><h1>{title}</h1><p>{escape(intro)}</p></header>
<main><form class="filters" aria-label="Filter debug grid">{filters}
<p id="result" role="status">{len(sources)} views · {len(groups)} cultures</p></form>
<p id="empty" hidden>No views match these filters.</p>
{sections}</main>
<footer><a href="../../">Open Magna Urbis</a></footer>
<script>{FILTER_SCRIPT}</script></body></html>
"""
    out.mkdir(parents=True, exist_ok=True)
    index = out / "index.html"
    index.write_text(page, encoding="utf-8")
    add_links(index)
    print(f"{len(groups)} cultures, {len(sources)} views, {len(assets)} images in {index}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--grid", type=Path, default=GRID, help="directory with the plan and shots")
    parser.add_argument("--out", type=Path, help="directory for the gallery")
    parser.add_argument("--preview", action="store_true", help="show placeholders where captures are pending")
    parser.add_argument("--capture-date", type=date.fromisoformat, metavar="YYYY-MM-DD", help="show the capture date in English")
    args = parser.parse_args()
    build(args.grid, args.out or args.grid / ("gallery-preview" if args.preview else "gallery"), args.preview, args.capture_date)
