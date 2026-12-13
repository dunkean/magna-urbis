"""Audit the V2 capture without accepting engine exceptions as proof.

Run after v2_kullervola_openings.mjs. Requires Shapely 2 and NetworkX 3.
All coordinates and lengths in metres. Only the Kullervola fixture is expected.
"""
import csv
import json
import os
import sys
from pathlib import Path

import networkx as nx
from shapely import LineString, Point, Polygon, STRtree, is_ccw, union_all
from shapely.ops import nearest_points

OUT = Path(__file__).resolve().parents[1] / (os.getenv("KULLERVOLA_OUT") or "out/kullervola-openings")
EPS = 0.01
# Review thresholds, never exemptions or generation settings.
SPACING = 150
SHORT = 150
# Points on the original exterior streets, independent of regenerated street
# numbers. A closed gate must leave a route from the district to another gate.
SUBURBS = {
    "old-M7": (3892.5673, 4757.5436), "old-M8": (3765.6918, 4736.3616),
    "old-M9": (3416.5064, 4331.1602), "old-M10": (3264.1230, 4073.4103),
    "old-M11": (3216.5194, 3840.7242), "old-M12": (3204.3372, 3773.5207),
}


# Previous cuts in aligned streets. The measurements use the old endpoints,
# never a projection across a missing stretch, and exclude water and walls.
JOURNEYS = [
    ((4453.33, 3725), (4462.78, 3725)),
    ((4670.56, 4550), (4680, 4550)),
    ((3110.67, 3395), (3120.55, 3395)),
    ((4255, 4100.83), (4255, 4091.67)),
]


def xy(p):
    return p["x"], p["y"]


def line(path):
    return LineString(list(map(xy, path)))


def parts(geometry):
    if geometry.geom_type == "LineString":
        if geometry.length > 1e-6:
            yield geometry
    elif hasattr(geometry, "geoms"):
        for member in geometry.geoms:
            yield from parts(member)


def shape(rings):
    return Polygon(list(map(xy, rings[0])), [list(map(xy, r)) for r in rings[1:]]).buffer(0)


def rounded(x):
    return round(x, 2)


def write(name, rows):
    (OUT / (name + ".json")).write_text(json.dumps(rows, indent=2, ensure_ascii=False), encoding="utf-8")
    with (OUT / (name + ".csv")).open("w", newline="", encoding="utf-8-sig") as file:
        if rows:
            table = csv.DictWriter(file, fieldnames=list(dict.fromkeys(k for row in rows for k in row)), delimiter=";")
            table.writeheader()
            table.writerows(rows)


def graph(lines, anchors):
    # Node all intersections, including T junctions. Keep decks out of this graph.
    # Anchors closer than 1 cm are projected onto the linear network.
    net = nx.Graph()
    union = union_all(lines)
    segments = [LineString([a, b]) for path in parts(union)
                for a, b in zip(path.coords, list(path.coords)[1:]) if a != b]
    index = STRtree(segments)
    split = [set(seg.coords) for seg in segments]
    # GEOS can leave an endpoint a fraction of a millimetre short of a junction.
    points = {p: Point(p) for path in lines for part in parts(path)
              for p in (part.coords[0], part.coords[-1])}
    for key, p in (points | anchors).items():
        net.add_node(key)
        for i in index.query(p, predicate="dwithin", distance=EPS):
            q = nearest_points(segments[i], p)[0]
            key_q = tuple(q.coords[0])
            split[i].add(key_q)
            if key != key_q:
                net.add_edge(key, key_q, weight=p.distance(q))
    for segment, pts in zip(segments, split):
        order = sorted(pts, key=lambda a: segment.project(Point(a)))
        for a, b in zip(order, order[1:]):
            net.add_edge(a, b, weight=Point(a).distance(Point(b)))
    return net


def walk(net, key):
    return nx.single_source_dijkstra_path_length(net, key, weight="weight")


def distances(ds, prefix):
    return {k: rounded(v) for k, v in ds.items() if isinstance(k, str) and k.startswith(prefix) and v > EPS}


def components(net, ds):
    return [LineString([a, b]) for a, b in net.subgraph(ds).edges if isinstance(a, tuple) and isinstance(b, tuple)]


def inventory(w):
    layout, = w["layouts"]
    town, castle = layout["enclosures"]
    walls = w["walls"]
    streets = [(str(i), s["role"], line(s["path"])) for i, s in enumerate(layout["streets"]) if s["role"] != "bridge"]
    streets += [("R" + str(i), "regional", line(r["path"])) for i, r in enumerate(w["network"]["roads"])]
    bridges = {"P" + str(i + 1): line(d["path"]) for i, d in enumerate(w["decks"])}
    spans = [(line(s["path"]), min(s["widths"])) for s in layout["streets"] if s["role"] == "bridge"]
    spans += [(line([s["a"], s["b"]]), s["width"]) for s in w["network"]["bridges"]]
    shore = union_all([shape(rings) for rings in w["water"]])
    # Reconstruct the perimeter from the actual offset runs. Join adjacent ends
    # only for the inside/outside test, never for a masonry collision.
    boundaries = [Polygon([xy(p) for run in plan["pieces"] for p in run["points"]]) for plan in walls]
    if not all(p.is_valid for p in boundaries):
        raise ValueError("Invalid rendered perimeter")
    runs = [(line(r["points"]), plan["width"]) for plan in walls for r in plan["pieces"] if not r["water"]]
    solid = union_all([axis for axis, _ in runs])
    body = union_all([axis.buffer(width / 2, cap_style="flat", join_style="mitre") for axis, width in runs])
    masses = [m for e in [town, castle] for h in e.get("gatehouses", []) for m in h.get("masses", [])]
    masses.extend(m for plan in walls for m in plan.get("jambs", []))
    barriers = union_all([shape([m["outer"], *m["holes"]]) for m in masses])
    gates = []
    anchors = {name + end: Point(deck.coords[i]) for name, deck in bridges.items()
               for end, i in [("a", 0), ("b", -1)]}
    anchors.update({key: Point(p) for key, p in SUBURBS.items()})
    unmatched = []
    for wi, e in enumerate([town, castle]):
        gaps = [g for g in w["gaps"] if g["wall"] == wi]
        ring = line(e["path"])
        indices = set(range(len(e["gates"])))
        # Number clockwise from the northernmost opening in screen coordinates.
        gaps.sort(key=lambda g: ring.project(Point(g["x"], g["y"])), reverse=not is_ccw(ring))
        start = min(range(len(gaps)), key=lambda i: gaps[i]["y"], default=0)
        for n, gap in enumerate(gaps[start:] + gaps[:start], 1):
            ident = ("M" if wi == 0 else "C") + str(n)
            cut = line([gap["a"], gap["b"]])
            p = cut.centroid
            near = [i for i in indices if cut.distance(Point(xy(e["gates"][i]))) < walls[wi]["width"] + EPS]
            idx = min(near, key=lambda i: p.distance(Point(xy(e["gates"][i]))), default=None)
            indices.discard(idx)
            q = Point(xy(e["gates"][idx])) if idx is not None else p
            rec = next((r for r in e["gate_records"] if r["state"] == "open" and q.distance(Point(xy(r["at"]))) < 1 and idx is not None), {})
            house = next((h for h in e.get("gatehouses", []) if h["gate"] == idx), {})
            hits = [(k, role, path.intersection(cut)) for k, role, path in streets if path.intersects(cut)]
            for k, role, hit in hits:
                anchors[ident + "/" + k] = nearest_points(hit, p)[0]
            gates.append(dict(label=ident, file=gap["file"], id=rec.get("id"), x=round(p.x), y=round(p.y),
                              cut_m=rounded(cut.length), passage_m=house.get("passage_width_m"),
                              structure=house.get("kind", "plain"), masses=len(house.get("masses", [])),
                              origin=rec.get("origin"), streets=[k + " " + r for k, r, _ in hits],
                              station=ring.project(q), q=q, wall=wi, gate_x=round(q.x), gate_y=round(q.y)))
        unmatched.extend((wi, i) for i in sorted(indices))
    # Work from the actual intersection of the road with the drawn cut.
    # A vertex touching the cut alone is insufficient to count a through street.
    blocked = union_all([solid.buffer(EPS), barriers])
    land = [path.difference(shore).difference(blocked) for _, _, path in streets]
    hull = boundaries[0]
    # Keep historical anchors exact. Independently test the outer street
    # currently serving each area. Never add a fictitious edge from an old
    # coordinate, nor jump to a different street if the chosen one is cut.
    outer_land = [p.difference(hull) for p in land]
    roads_out = [(key, part) for (key, role, _), path in zip(streets, outer_land)
                 if role not in {"wall-lane", "pier", "mole"} for part in parts(path)]
    current = {}
    for key in SUBURBS:
        point = anchors[key]
        if not roads_out:
            continue
        street, path = min(roads_out, key=lambda pair: pair[1].distance(point))
        q = nearest_points(point, path)[1]
        if q.distance(point) <= 65:
            anchors["current-" + key] = q
            current[key] = (street, q)
    outside = graph(outer_land, anchors)
    inside = graph([p.intersection(hull) for p in land], anchors)
    checkpoints = {pt: Point(pt) for pair in JOURNEYS for pt in pair}
    full = graph(land, anchors | checkpoints)
    journeys = []
    for a, b in JOURNEYS:
        trip = walk(full, a).get(b)
        direct = Point(a).distance(Point(b))
        journeys.append(dict(start=a, end=b, direct_m=rounded(direct),
                             trip_m=rounded(trip) if trip is not None else None,
                             continuous=trip is not None and trip <= direct + 0.1))
    write("journeys", journeys)
    rerouted = []
    for key in SUBURBS:
        enclosed = hull.contains(anchors[key])
        exits = distances(walk(inside if enclosed else outside, key), "M")
        row = dict(origin=key, side="inside" if enclosed else "outside", exits_m=exits,
                   historical_street=bool(full.degree(key)), current_exits_m={})
        if key in current:
            street, q = current[key]
            row.update(current_street=street, current_x=rounded(q.x), current_y=rounded(q.y),
                       shift_m=rounded(anchors[key].distance(q)),
                       current_exits_m=distances(walk(outside, "current-" + key), "M"))
        rerouted.append(row)
    write("suburbs", rerouted)
    print("Suburbs", rerouted)
    buildings = [(shape([b["poly"]]), b["kind"]) for b in w["buildings"]]
    ext = [(b, kind) for b, kind in buildings if not hull.contains(b.centroid)]
    ring = line(town["path"])
    for row in gates:
        label = row["label"]
        q = row["q"]
        others = [r for r in gates if r["wall"] == row["wall"] and r is not row]
        ds = {}
        inner = {}
        for key in anchors:
            if key.startswith(label + "/"):
                for graph_, result in [(outside, ds), (inside, inner)]:
                    for k, d in walk(graph_, key).items():
                        result[k] = min(result.get(k, d), d)
        row["inner_network_m"] = rounded(sum(edge.length for edge in components(inside, inner)))
        row["inner_connected"] = any(isinstance(k, tuple) for k in inner)
        if row["wall"] != 0:
            continue
        def arc(r):
            d = abs(row["station"] - r["station"])
            return min(d, ring.length - d)
        nearest = min(others, key=arc, default=None)
        links = components(outside, ds)
        street = union_all(links)
        attached = distances(ds, "P")
        returns = distances(ds, "M")
        regional = any(role == "regional" and street.intersection(path).length > EPS
                       for k, role, path in streets)
        local = not (attached or returns or regional) and street.length > 0
        counts = {}
        if local:
            for radius in (15, 30):
                kinds = {}
                for b, kind in ext:
                    if b.distance(street) <= radius:
                        kinds[kind] = kinds.get(kind, 0) + 1
                counts[radius] = kinds
        row.update(neighbour=nearest["label"] if nearest else None,
                   direct_m=rounded(q.distance(nearest["q"])) if nearest else None,
                   arc_m=rounded(arc(nearest)) if nearest else None,
                   close=[r["label"] for r in others if q.distance(r["q"]) <= SPACING],
                   inner_exits_m=distances(inner, "M"), regional=regional,
                   exterior_m=rounded(street.length), exterior_short=local and street.length < SHORT,
                   nearby=counts, other_exits_m=returns, bridge_ends_m=attached,
                   bank_m=rounded(q.distance(shore)))
    for row in gates:
        for key in ("station", "q", "wall"):
            del row[key]
    for row in gates:
        print(row)
    write("openings", gates)

    # For each abutment find the first non-ramp on dry land. A road over
    # a bridge must not masquerade as an approach to that same bridge.
    normal = [(k, r, p.difference(shore)) for k, r, p in streets if r not in {"approach", "gate-street"}]
    tree = STRtree([p for k, r, p in normal])
    decks = []
    for name, deck in bridges.items():
        row = dict(label=name, x=round(deck.centroid.x), y=round(deck.centroid.y), span_m=rounded(deck.length),
                   wet_m=rounded(deck.intersection(shore).length))
        for end in "ab":
            key = name + end
            ds = walk(outside, key)
            target = next(((k, rounded(d)) for k, d in ds.items() if isinstance(k, str) and k.startswith("M")), None)
            street = None
            for k, d in walk(full, key).items():
                if not isinstance(k, tuple):
                    continue
                choices = sorted(tree.query(Point(k), predicate="dwithin", distance=EPS))
                if choices:
                    i = choices[0]
                    street = (normal[i][0], normal[i][1], rounded(d))
                    break
            row[end] = {"gate": target, "street": street, "end": list(map(rounded, anchors[key].coords[0])),
                        "reach_m": rounded(max(walk(full, key).values()))}
        decks.append(row)
        print(row)
    write("bridges", decks)
    # A regional road beneath a drawn deck can have a slightly curved axis.
    exclusions = union_all([axis.buffer(width / 2, cap_style="flat") for axis, width in spans])
    # The displayed water polygon can coincide with a bank road over metres.
    # Record both the raw overlap and the part more than EPS into open water.
    open_water = shore.buffer(-EPS)
    faults = []
    tails = []
    index = STRtree([p for _, _, p in streets])
    for i, (k, role, path) in enumerate(streets):
        if role in {"approach", "gate-street"}:
            for point in (Point(path.coords[0]), Point(path.coords[-1])):
                name = min(bridges, key=lambda n: bridges[n].distance(point), default=None)
                gap = point.distance(bridges[name]) if name else float("inf")
                wall = point.distance(body)
                if gap < 0.6 or min(gap, wall) > 40:
                    continue
                if any(j != i for j in index.query(point, predicate="dwithin", distance=0.6)):
                    continue
                tails.append(dict(street=k, role=role, x=round(point.x), y=round(point.y),
                                  deck=name, deck_m=rounded(gap) if name else None, wall_m=rounded(wall)))
        for reason, collision in [("wet_off_deck", path.intersection(shore).difference(exclusions)),
                                  ("curtain_body", path.intersection(body)), ("gate_mass", path.intersection(barriers))]:
            if not collision.is_empty and (reason != "wet_off_deck" or collision.length > EPS):
                in_water = None
                if reason == "wet_off_deck":
                    in_water = collision.intersection(open_water).length
                    if in_water <= EPS:
                        reason = "bank_contact"
                faults.append(dict(street=k, role=role, reason=reason, length=rounded(collision.length),
                                   x=round(collision.centroid.x), y=round(collision.centroid.y),
                                   open_water_m=rounded(in_water) if in_water is not None else None))
    print("Unmatched records", unmatched, "intersections", faults)
    write("collisions", faults)
    write("tails", tails)
    issues = [("unmatched", unmatched)]
    issues.extend(("lost_street_link", r["start"]) for r in journeys if not r["continuous"])
    sites = []
    for site in w.get("reported", []):
        p = Point(xy(site))
        opening = min((line([g["a"], g["b"]]).distance(p) for g in w["gaps"] if g["wall"] == 0),
                      default=float("inf"))
        sites.append(dict(x=p.x, y=p.y, side="inside" if hull.contains(p) else "outside",
                          nearest_cut_m=rounded(opening), wall_m=rounded(hull.boundary.distance(p)),
                          image=site["file"]))
        if opening <= 15:
            issues.append(("reported_cut", site["file"]))
    write("sites", sites)
    for r in rerouted:
        if not r["exits_m"]:
            reason = "disconnected_suburb" if r["historical_street"] else "moved_street"
            issues.append((reason, r["origin"]))
        if not r["current_exits_m"]:
            issues.append(("no_current_exterior_access", r["origin"]))
    issues.extend(("solid_crossing", k) for k, _, path in streets if path.intersects(solid))
    if len(bridges) < 5:
        issues.append(("lost_bridge", 5 - len(bridges)))
    for wi in range(len(walls)):
        if not any(g["wall"] == wi for g in w["gaps"]):
            issues.append(("sealed_circuit", [wi]))
    for r in gates:
        if r["id"] is None or not r["streets"] or not r["inner_connected"] or r.get("exterior_m") == 0:
            issues.append(("missing_access", r["label"]))
        if r.get("exterior_short"):
            issues.append(("short_exterior", r["label"]))
        if r.get("nearby"):
            issues.append(("local_only", r["label"]))
        if r["label"].startswith("M") and not r["inner_exits_m"]:
            issues.append(("isolated_inside", r["label"]))
        for other in r.get("close", []):
            if int(other[1:]) > int(r["label"][1:]):
                issues.append(("spacing", [r["label"], other]))
    issues.extend(("loose_bridge", d["label"]) for d in decks if not all(d[end]["street"] for end in "ab"))
    issues.extend(("short_bank", d["label"] + end) for d in decks for end in "ab" if d[end]["reach_m"] < 40)
    issues.extend((r["reason"], r["street"]) for r in faults)
    issues.extend(("tail", t["street"]) for t in tails)
    findings = [dict(reason=k, refs=v) for k, v in issues if v]
    write("review", findings)
    print("Enclosed castle footprints", sum(boundaries[1].contains(b.centroid) for b, _ in buildings))
    print(len(findings), "review flags, not independent defect counts")
    if "--check" in sys.argv and findings:
        raise SystemExit(1)


if __name__ == "__main__":
    inventory(json.loads((OUT / "snapshot.json").read_text(encoding="utf-8")))
