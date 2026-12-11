"""Measure and mark the five street geometry symptoms on native replay exports."""

import argparse
from bisect import bisect_right
from collections import defaultdict
from dataclasses import dataclass, field
from itertools import pairwise
import json
from math import acos, atan2, ceil, cos, degrees, floor, hypot, pi, radians, sqrt
from pathlib import Path
from statistics import median


PARALLEL_ROLES = {"street", "lane", "approach"}
DECK_ROLES = {"bridge", "causeway"}
PARALLEL_COS = cos(radians(10))


def point(p):
    return p["x"], p["y"]


def ring(path):
    return [point(p) for p in path]


def delta(a, b):
    return b[0] - a[0], b[1] - a[1]


def dist2(a, b):
    x, y = delta(a, b)
    return x * x + y * y


def dot(a, b):
    return a[0] * b[0] + a[1] * b[1]


def cross(a, b):
    return a[0] * b[1] - a[1] * b[0]


def lerp(a, b, t):
    return a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t


def rounded(p):
    return tuple(round(x, 4) for x in p)


def angle(a, b, acute=False):
    cosine = dot(a, b) / (hypot(*a) * hypot(*b))
    return degrees(acos(max(-1.0, min(1.0, abs(cosine) if acute else cosine))))


def area(path):
    # Translate the shoelace sum to the first vertex to reduce cancellation.
    if not path:
        return 0.0
    p = [delta(path[0], q) for q in path]
    return abs(sum(cross(a, b) for a, b in pairwise(p))) / 2


class Grid:
    """Uniform spatial index for points and short segment bounding boxes."""

    def __init__(self, size):
        self.size = size
        self.bins = defaultdict(list)

    def cells(self, a, b, pad=0):
        x0, x1 = sorted((a[0], b[0]))
        y0, y1 = sorted((a[1], b[1]))
        for x in range(floor((x0 - pad) / self.size), floor((x1 + pad) / self.size) + 1):
            for y in range(floor((y0 - pad) / self.size), floor((y1 + pad) / self.size) + 1):
                yield x, y

    def add(self, item, a, b):
        # Split long diagonal envelopes so sparse long legs do not fill a rectangle.
        steps = max(1, ceil(max(map(abs, delta(a, b))) / self.size))
        cells = set(self.cells(a, b)) if steps == 1 else {
            cell for i in range(steps)
            for cell in self.cells(lerp(a, b, i / steps), lerp(a, b, (i + 1) / steps))
        }
        for cell in cells:
            self.bins[cell].append(item)

    def near(self, p, reach):
        return {item for cell in self.cells(p, p, reach) for item in self.bins.get(cell, ())}


@dataclass(frozen=True)
class Segment:
    a: tuple
    b: tuple
    d: tuple
    length: float
    unit: tuple
    record: int
    index: int

    @classmethod
    def make(cls, a, b, record=0, index=0):
        d = delta(a, b)
        length = hypot(*d)
        return cls(a, b, d, length, (d[0] / length, d[1] / length), record, index)

    def projection(self, p):
        return max(0.0, min(self.length, dot(delta(self.a, p), self.unit)))

    def distance2(self, p):
        t = self.projection(p)
        q = self.a[0] + t * self.unit[0], self.a[1] + t * self.unit[1]
        return dist2(p, q)


@dataclass
class Street:
    role: str
    rank: int
    width: float
    path: list
    segments: list
    stations: list

    @classmethod
    def make(cls, record, street):
        path = []
        for p in ring(street["path"]):
            if not path or rounded(path[-1]) != rounded(p):
                path.append(p)
        segments = [Segment.make(a, b, record, i) for i, (a, b) in enumerate(pairwise(path))]
        stations = [0.0]
        for s in segments:
            stations.append(stations[-1] + s.length)
        return cls(street["role"], street.get("rank", 3), max(street.get("widths") or [1.0]), path, segments, stations)

    def samples(self):
        i = 0
        for m in range(0, int(self.stations[-1]) + 1, 2):
            while i + 1 < len(self.segments) and m >= self.stations[i + 1]:
                i += 1
            s = self.segments[i]
            yield lerp(s.a, s.b, (m - self.stations[i]) / s.length), s.unit

    def sharp_bends(self, station, direction=0):
        lo = station - 20 if direction <= 0 else station
        hi = station + 20 if direction >= 0 else station
        start = max(1, bisect_right(self.stations, lo - 1e-9))
        bends = []
        for i in range(start, len(self.segments)):
            if self.stations[i] > hi:
                break
            if direction and abs(self.stations[i] - station) < 1e-9:
                continue
            if dot(self.segments[i - 1].unit, self.segments[i].unit) < cos(pi / 4):
                bends.append(self.path[i])
        return bends


def parallel_pairs(streets, segments, index, in_core):
    # Search both directions. A pair can be witnessed from either record's sampler.
    witnesses = {}
    core_witnesses = set()
    for record, street in enumerate(streets):
        if street.role not in PARALLEL_ROLES or street.stations[-1] < 16:
            continue
        streaks = {}
        samples = []
        for p, tangent in street.samples():
            samples.append(p)
            nearest = {}
            for k in index.near(p, 5):
                s = segments[k]
                if s.record == record:
                    continue
                candidate = (s.distance2(p), k)
                if candidate < nearest.get(s.record, (25.0, len(segments))):
                    nearest[s.record] = candidate
            nearby = [other for other, (offset2, k) in nearest.items()
                      if offset2 >= 0.25 and abs(dot(tangent, segments[k].unit)) >= PARALLEL_COS]
            streaks = {other: streaks.get(other, 0) + 1 for other in nearby}
            for other, streak in streaks.items():
                if streak < 9:
                    continue
                pair = (min(record, other), max(record, other))
                in_core_window = in_core(samples[-5])
                if pair not in witnesses or (in_core_window and pair not in core_witnesses):
                    witnesses[pair] = samples[-9:]
                if in_core_window:
                    core_witnesses.add(pair)
    return witnesses, core_witnesses


def wall_data(layout):
    walls = [e for e in layout.get("enclosures", []) if e.get("purpose") != "castle" and e.get("kind") != "castle"]
    circuits = [ring(e["path"]) for e in walls]
    segments = [[Segment.make(a, b, i, j) for j, (a, b) in enumerate(pairwise(path + path[:1])) if a != b]
                for i, path in enumerate(circuits)]
    return walls, segments


def intersection(road, wall):
    axis = cross(road.d, wall.d)
    if abs(axis) <= 1e-12:
        return None
    between = delta(road.a, wall.a)
    road_t = cross(between, wall.d) / axis
    wall_t = cross(between, road.d) / axis
    # Endpoint contact is eligible. Collinear runs have no discrete crossing.
    if -1e-9 <= road_t <= 1 + 1e-9 and -1e-9 <= wall_t <= 1 + 1e-9:
        t = min(1.0, max(0.0, road_t))
        return t, lerp(road.a, road.b, t)
    return None


@dataclass
class Findings:
    counts: dict = field(default_factory=lambda: defaultdict(int))
    bridge_angles: list = field(default_factory=list)
    gate_angles: list = field(default_factory=list)
    marks: dict = field(default_factory=lambda: defaultdict(list))

    def combine(self, other):
        for key, value in other.counts.items():
            self.counts[key] += value
        self.bridge_angles.extend(other.bridge_angles)
        self.gate_angles.extend(other.gate_angles)

    def summary(self):
        c = self.counts
        return {
            "parallel": {"pairs": c["parallel"], "corePairs": c["parallel_core"]},
            "junctions": {
                "total": c["junctions"], "over4": c["over4"], "sectors": c["sectors"], "under30": c["under30"],
                "closePairs": c["close"], "coreTotal": c["junctions_core"], "coreOver4": c["over4_core"],
                "coreSectors": c["sectors_core"], "coreUnder30": c["under30_core"], "coreClosePairs": c["close_core"],
            },
            "wallSectors": {"nearTotal": c["wall_sectors"], "nearUnder30": c["wall_under30"],
                            "elsewhereTotal": c["sectors"] - c["wall_sectors"],
                            "elsewhereUnder30": c["under30"] - c["wall_under30"]},
            "bridges": angle_summary(self.bridge_angles, c["bridge_candidates"], c["bridge_bends"]),
            "gates": angle_summary(self.gate_angles, c["gate_candidates"], c["gate_bends"], percentiles=False),
        }


def angle_summary(angles, candidates, bends, percentiles=True):
    matched, bad = len(angles), sum(a > 45 for a in angles)
    result = {"candidates": candidates, "matched": matched, "over45": bad,
              "shareOver45": bad / matched if matched else None, "withBendOver45": bends}
    if percentiles:
        q = 0.9 * (matched - 1)
        values = sorted(angles)
        result.update(medianDeg=round(median(values), 3) if matched else None,
                      p90Deg=round(values[floor(q)] + (values[ceil(q)] - values[floor(q)]) * (q % 1), 3)
                      if matched else None)
    return result


def junctions(arms, wall_segments, in_core, found, mark):
    walls = [s for circuit in wall_segments for s in circuit]
    wall_index = Grid(20)
    for i, s in enumerate(walls):
        wall_index.add(i, s.a, s.b)
    seen = []
    junction_index = Grid(4)
    c = found.counts
    for p, neighbors in arms.items():
        degree = len(neighbors)
        if degree < 3:
            continue
        core = in_core(p)
        c["junctions"] += 1
        c["junctions_core"] += core
        if degree > 4:
            c["over4"] += 1
            c["over4_core"] += core
            mark("high degree", p)
        for j in junction_index.near(p, 4):
            q = seen[j]
            if 0.25 <= dist2(p, q) <= 16:
                c["close"] += 1
                c["close_core"] += core and in_core(q)
                mark("close pair", (p, q))
        junction_index.add(len(seen), p, p)
        seen.append(p)
        near_wall = any(walls[i].distance2(p) <= 400 for i in wall_index.near(p, 20))
        bearings = sorted(atan2(q[1] - p[1], q[0] - p[0]) for q in neighbors)
        c["sectors"] += degree
        c["sectors_core"] += degree if core else 0
        c["wall_sectors"] += degree if near_wall else 0
        for a, b in pairwise(bearings + [bearings[0] + 2 * pi]):
            if b - a < pi / 6:
                c["under30"] += 1
                c["under30_core"] += core
                c["wall_under30"] += near_wall
                mark("acute near wall" if near_wall else "acute sector", (p, degrees(a), degrees(b)))


def crossings(arms, streets, walls, wall_segments, segments, gate_index, found, mark, deck_roles):
    c = found.counts
    for p, neighbors in arms.items():
        decks = [q for q, refs in neighbors.items() if any(streets[r].role in deck_roles for r, _, _ in refs)]
        if len(decks) != 1:
            continue
        deck = decks[0]
        c["bridge_candidates"] += 1
        choices = [(angle(delta(deck, p), delta(p, q)), r, i, out)
                   for q, refs in neighbors.items() if q != deck
                   for r, i, out in refs if streets[r].role not in deck_roles]
        if not choices:
            continue
        deviation, r, i, out = min(choices)
        found.bridge_angles.append(deviation)
        bends = streets[r].sharp_bends(streets[r].stations[i + (out < 0)], out)
        c["bridge_bends"] += bool(bends)
        if deviation > 45:
            mark("bridge angle", p)
        for bend in bends:
            mark("bridge bend", bend)

    for e, circuit in zip(walls, wall_segments):
        wall_index = Grid(8)
        for i, s in enumerate(circuit):
            wall_index.add(i, s.a, s.b)
        water_gates = {h["gate"] for h in e.get("gatehouses", []) if h["kind"] in {"water", "shore"}}
        for gate, p in enumerate(ring(e.get("gates", []))):
            if gate in water_gates:
                continue
            c["gate_candidates"] += 1
            nearby = wall_index.near(p, 1)
            if not nearby:
                continue
            wall = min((circuit[i] for i in nearby), key=lambda s: (s.distance2(p), s.index))
            if wall.distance2(p) > 1:
                continue
            choices = []
            for k in gate_index.near(p, 1):
                s = segments[k]
                hit = intersection(s, wall)
                if hit and (distance := dist2(p, hit[1])) <= 1:
                    choices.append((distance, s.record, s.index, hit[0], hit[1], s))
            if not choices:
                continue
            _, r, i, t, hit, s = min(choices)
            deviation = angle(s.unit, (-wall.unit[1], wall.unit[0]), acute=True)
            found.gate_angles.append(deviation)
            bends = streets[r].sharp_bends(streets[r].stations[i] + t * s.length)
            c["gate_bends"] += bool(bends)
            if deviation > 45:
                mark("gate angle", hit)
            for bend in bends:
                mark("gate bend", bend)


def measure(layout, with_marks=False, deck_roles=DECK_ROLES):
    streets = [Street.make(i, s) for i, s in enumerate(layout["streets"])]
    center = point(layout["center"])
    core_radius = 0.35 * sqrt(sum(area(ring(b["shape"]["outer"])) for b in layout["blocks"] if b["kind"] == "block") / pi)
    in_core = lambda p: dist2(p, center) <= core_radius * core_radius
    walls, wall_segments = wall_data(layout)
    found = Findings()

    def mark(kind, value):
        if with_marks:
            found.marks[kind].append(value)

    segments, arms = [], defaultdict(lambda: defaultdict(list))
    parallel_index, gate_index = Grid(8), Grid(8)
    for r, street in enumerate(streets):
        for s in street.segments:
            a, b = rounded(s.a), rounded(s.b)
            arms[a][b].append((r, s.index, 1))
            arms[b][a].append((r, s.index, -1))
            if street.role in PARALLEL_ROLES:
                parallel_index.add(len(segments), s.a, s.b)
            if walls and street.role != "quay":
                gate_index.add(len(segments), s.a, s.b)
            segments.append(s)
    pairs, core_pairs = parallel_pairs(streets, segments, parallel_index, in_core)
    found.counts.update(parallel=len(pairs), parallel_core=len(core_pairs))
    if with_marks:
        found.marks["parallel"] = list(pairs.values())
    junctions(arms, wall_segments, in_core, found, mark)
    crossings(arms, streets, walls, wall_segments, segments, gate_index, found, mark, deck_roles)
    return found, streets


def raster_geometry(case, raster_root):
    from struct import unpack

    sources = [case / "raster.request", case.parent.parent / "cases" / case.name / "raster.request"]
    if raster_root:
        sources.insert(0, raster_root / case.name / "raster.request")
    for source in sources:
        if source.is_file():
            with source.open("rb") as f:
                size, = unpack("<I", f.read(4))
                return json.loads(f.read(size)).get("geometry", {})
    if (source := case / "water.json").is_file():
        return {"water": json.loads(source.read_bytes())}
    return {}


COLORS = {
    "parallel": "#b60091", "high degree": "#d62b28", "close pair": "#e79300",
    "acute sector": "#7451b7", "acute near wall": "#007951",
    "bridge angle": "#0873c2", "bridge bend": "#0873c2",
    "gate angle": "#6a3f09", "gate bend": "#6a3f09",
}


def draw_marks(case, layout, found, streets, raster_root):
    from PIL import Image, ImageDraw, ImageFont

    blocks = [ring(b["shape"]["outer"]) for b in layout["blocks"]]
    circuits = [ring(e["path"]) for e in layout.get("enclosures", [])]
    points = [p for path in [*blocks, *circuits, *(s.path for s in streets)] for p in path]
    if not points:
        points = [point(layout["center"])]
    x0, y0 = map(min, zip(*points))
    x1, y1 = map(max, zip(*points))
    span = max(x1 - x0, y1 - y0, 1)
    pad = 0.035 * span
    scale = 4000 / (span + 2 * pad)
    dimensions = (round((x1 - x0 + 2 * pad) * scale), round((y1 - y0 + 2 * pad) * scale))

    def px(p):
        return (p[0] - x0 + pad) * scale, (p[1] - y0 + pad) * scale

    def pixels(path):
        return [px(p) for p in path]

    paper, water = "#faf7ef", "#b7dcea"
    geometry = raster_geometry(case, raster_root)
    image = Image.new("RGB", dimensions, water if geometry.get("land") else paper)
    d = ImageDraw.Draw(image)
    for land in geometry.get("land", []):
        if len(land) >= 3:
            d.polygon(pixels(ring(land)), fill=paper)
    for water_poly in geometry.get("water", []):
        if water_poly and len(water_poly[0]) >= 3:
            d.polygon(pixels(ring(water_poly[0])), fill=water)
            for hole in water_poly[1:]:
                if len(hole) >= 3:
                    d.polygon(pixels(ring(hole)), fill=paper)
    for block in blocks:
        if len(block) >= 3:
            d.polygon(pixels(block), fill="#e5dfd1")
    for s in sorted(streets, key=lambda s: (-s.rank, s.role in DECK_ROLES)):
        if len(s.path) < 2:
            continue
        color = "#437e97" if s.role in DECK_ROLES else ("#4e4742" if s.rank <= 1 else "#80776f" if s.rank == 2 else "#a79d91")
        width = max(1, min(20, round(s.width * scale * 0.58)))
        d.line(pixels(s.path), fill=color, width=width, joint="curve")
    for path in circuits:
        if len(path) > 1:
            d.line(pixels(path + path[:1]), fill="#7b4038", width=max(3, round(3 * scale)), joint="curve")

    def symbol(kind, p):
        x, y = px(p)
        color = COLORS[kind]
        if kind in {"gate angle", "bridge angle"}:
            size = 9
            shape = [(x, y - size), (x + size, y), (x, y + size), (x - size, y)]
            d.line(shape + shape[:1], fill=color, width=3)
        elif kind in {"gate bend", "bridge bend"}:
            d.line([(x - 5, y + 5), (x, y - 5), (x + 5, y + 5)], fill=color, width=3)
        else:
            d.ellipse((x - 7, y - 7, x + 7, y + 7), outline=color, width=3)

    for path in found.marks["parallel"]:
        d.line(pixels(path), fill=COLORS["parallel"], width=4)
    for pair in found.marks["close pair"]:
        ends = pixels(pair)
        d.line(ends, fill=COLORS["close pair"], width=2)
        for x, y in ends:
            d.ellipse((x - 2, y - 2, x + 2, y + 2), fill=COLORS["close pair"])
    for kind in ("acute sector", "acute near wall"):
        for p, start, end in found.marks[kind]:
            x, y = px(p)
            d.pieslice((x - 9, y - 9, x + 9, y + 9), start, end, fill=COLORS[kind])
    for kind in ("high degree", "bridge bend", "gate bend", "bridge angle", "gate angle"):
        for p in found.marks[kind]:
            symbol(kind, p)

    legend = [
        ("parallel", "Near-parallel streets"), ("high degree", "Junction with more than 4 arms"),
        ("close pair", "Junction pair 0.5–4 m apart"), ("acute sector", "Sector under 30°"),
        ("acute near wall", "Sector under 30° near wall"), ("bridge angle", "Bridge angle / bend over 45°"),
        ("gate angle", "Gate angle / bend over 45°"),
    ]
    font = ImageFont.load_default(size=23)
    title_font = ImageFont.load_default(size=27)
    width, height = max(430, round(d.textlength(case.name, font=title_font)) + 40), 268
    width = min(width, dimensions[0] - 28)
    corners = [(x, y) for x in (14, dimensions[0] - width - 14) for y in (14, dimensions[1] - height - 14)]
    mapped = pixels(points)
    x, y = min(corners, key=lambda xy: sum(xy[0] <= u <= xy[0] + width and xy[1] <= v <= xy[1] + height for u, v in mapped))
    d.rounded_rectangle((x, y, x + width, y + height), 10, fill="#fffdf6", outline="#c6bbae", width=2)
    d.text((x + 16, y + 11), case.name, font=title_font, fill="#282420")
    for i, (kind, label) in enumerate(legend):
        yy = y + 49 + 29 * i
        d.line((x + 17, yy + 12, x + 42, yy + 12), fill=COLORS[kind], width=4)
        d.text((x + 51, yy), label, font=font, fill="#282420")
    image.save(case / "roads_marks.png")


def format_metrics(s):
    p, j, w, b, g = (s[k] for k in ("parallel", "junctions", "wallSectors", "bridges", "gates"))
    ratio = lambda n, d: f"{n}/{d} ({n / d:.1%})" if d else f"{n}/{d}"
    angle_text = lambda a: f"{a:.1f}°" if a is not None else "—"
    return {
        "parallel": f'{p["pairs"]} ({p["corePairs"]} core)',
        "junctions": f'{j["over4"]}/{j["total"]} >4, {j["under30"]}/{j["sectors"]} <30°, {j["closePairs"]} close'
                    f' (core {j["coreOver4"]}/{j["coreTotal"]}, {j["coreUnder30"]}/{j["coreSectors"]}, {j["coreClosePairs"]})',
        "wall sectors": f'{ratio(w["nearUnder30"], w["nearTotal"])} near, {ratio(w["elsewhereUnder30"], w["elsewhereTotal"])} elsewhere',
        "bridge": f'{ratio(b["over45"], b["matched"])} >45°, {b["candidates"]} ends, '
                  f'{angle_text(b["medianDeg"])} median, {angle_text(b["p90Deg"])} p90, {b["withBendOver45"]} bends',
        "gate": f'{ratio(g["over45"], g["matched"])} >45°, {g["candidates"]} gates, {g["withBendOver45"]} bends',
    }


def read_layout(case):
    return json.loads((case / "0001.json").read_bytes())["layouts"][0]


def runs(root):
    cases = {p.name: measure(read_layout(p))[0] for p in sorted(root.iterdir()) if (p / "0001.json").is_file()}
    if not cases:
        raise ValueError(f"No cases with 0001.json in {root}")
    return cases


def total(cases):
    result = Findings()
    for case in cases:
        result.combine(case)
    return result.summary()


def print_case(name, a, b=None):
    line = format_metrics(a)
    if b is not None:
        after = format_metrics(b)
        line = {k: f"{v} -> {after[k]}" for k, v in line.items()}
    print(f"{name} | " + " | ".join(f"{k} {v}" for k, v in line.items()), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("root", metavar="RUNS_ROOT", type=Path, nargs="?")
    mode.add_argument("--compare", type=Path, nargs=2, metavar=("REF_ROOT", "NEW_ROOT"))
    mode.add_argument("--mark", type=Path, metavar="CASE")
    parser.add_argument("--raster-root", type=Path, metavar="CAPTURED_CASES", help="optional root of per-case raster.request inputs for --mark")
    args = parser.parse_args()
    if args.mark:
        layout = read_layout(args.mark)
        draw_marks(args.mark, layout, *measure(layout, with_marks=True), args.raster_root)
        print(args.mark / "roads_marks.png")
    elif args.compare:
        before, after = map(runs, args.compare)
        common = before.keys() & after.keys()
        for name in sorted(before.keys() | after.keys()):
            if name in common:
                print_case(name, before[name].summary(), after[name].summary())
            elif name in before:
                print_case(f"{name} (before only)", before[name].summary())
            else:
                print_case(f"{name} (after only)", after[name].summary())
        if common:
            print_case(f"TOTAL ({len(common)} matched cases)", total(before[n] for n in common), total(after[n] for n in common))
        else:
            parser.exit(1, "No cases with matching names.\n")
    else:
        cases = runs(args.root)
        data = {"cases": {name: f.summary() for name, f in cases.items()}, "total": total(cases.values())}
        for name, summary in data["cases"].items():
            print_case(name, summary)
        print_case(f"TOTAL ({len(cases)} cases)", data["total"])
        (args.root / "roads_metrics.json").write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
