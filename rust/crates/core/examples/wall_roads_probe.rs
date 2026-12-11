//! Walls versus roads and bridges (lot S-1), on a fixed replay set: `wall_roads_probe <cases.json> [out.json]`.
//! `cases.json` lists `{name, fixture}` (the `wall_probe` / `urban_case_replay` raster fixture). Quarter
//! stage only (the walls, gates and the final street tidy run there). `RUNS=n` keeps the fastest of n.
//!
//! Per town: generation time; curtain crossings away from every gate (`ungated`); pairs of dead ends
//! facing each other across a curtain away from a gate (`facing`: looks like a missing gate); bridges
//! with a loose end (`bridgeLoose`) and those whose loose end is beside a curtain (`bridgeCut`); street
//! pieces cut off from the network beside a curtain (`orphans`); programme castles and how many stand
//! in a citadel; fort height over the site centre and over its surroundings.
use magna_urbis_core::urban::{Geography, Layout, LayoutConfig, Point, Shape, Site, Street, Surface, VectorGeography, generate_quarters};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Fixture { seed: String, n: usize, width: f64, height: Vec<f32>, water: Vec<u8>, geometry: Option<VectorGeography>, sites: Vec<Site>, roads: Vec<Street>, layout_config: LayoutConfig }

#[derive(Deserialize)]
struct Case { name: String, fixture: String }

fn d(a: Point, b: Point) -> f64 { (a.x - b.x).hypot(a.y - b.y) }
fn seg(p: Point, a: Point, b: Point) -> f64 {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let t = (((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy).max(1e-12)).clamp(0.0, 1.0);
    (p.x - a.x - t * dx).hypot(p.y - a.y - t * dy)
}
fn hit(a: Point, b: Point, c: Point, e: Point) -> Option<Point> {
    let r = (b.x - a.x, b.y - a.y);
    let s = (e.x - c.x, e.y - c.y);
    let den = r.0 * s.1 - r.1 * s.0;
    if den.abs() < 1e-12 { return None; }
    let t = ((c.x - a.x) * s.1 - (c.y - a.y) * s.0) / den;
    let u = ((c.x - a.x) * r.1 - (c.y - a.y) * r.0) / den;
    ((0.0..=1.0).contains(&t) && (0.0..=1.0).contains(&u)).then(|| Point { x: a.x + t * r.0, y: a.y + t * r.1 })
}
fn contains(ring: &[Point], p: Point) -> bool {
    let mut inside = false;
    let n = ring.len();
    for i in 0..n {
        let (a, b) = (ring[i], ring[(i + 1) % n]);
        if (a.y > p.y) != (b.y > p.y) && p.x < a.x + (p.y - a.y) / (b.y - a.y) * (b.x - a.x) { inside = !inside; }
    }
    inside
}
fn centroid(s: &Shape) -> Point {
    let n = s.outer.len().max(1) as f64;
    Point { x: s.outer.iter().map(|p| p.x).sum::<f64>() / n, y: s.outer.iter().map(|p| p.y).sum::<f64>() / n }
}
fn to_curtain(path: &[Point], p: Point) -> f64 { path.windows(2).map(|w| seg(p, w[0], w[1])).fold(f64::INFINITY, f64::min) }
fn water_way(s: &Street) -> bool { matches!(s.role.as_str(), "bridge" | "ford" | "causeway") }

fn metrics(l: &Layout, surface: Surface<'_>, site: &Site) -> Value {
    let streets = &l.streets;
    let walls: Vec<_> = l.enclosures.iter().filter(|e| !e.style.is_empty() && e.path.len() >= 4).collect();
    // An end is loose when no other street has a vertex or a segment within 0.6 m of it.
    let joined = |i: usize, p: Point| streets.iter().enumerate().any(|(j, o)| j != i && o.path.windows(2).any(|w| seg(p, w[0], w[1]) < 0.6))
        || streets[i].path.iter().skip(1).take(streets[i].path.len().saturating_sub(2)).any(|&q| d(q, p) < 0.6);
    let ends: Vec<(usize, Point, bool)> = streets.iter().enumerate().filter(|(_, s)| s.path.len() >= 2)
        .flat_map(|(i, s)| [s.path[0], *s.path.last().unwrap()].map(|p| (i, p, !joined(i, p))))
        .collect();
    let near_gate = |p: Point, r: f64| walls.iter().any(|e| e.gates.iter().any(|&q| d(q, p) < r)
        || e.gatehouses.iter().any(|gh| seg(p, gh.passage[0], gh.passage[1]) < r));
    let mut ungated = vec![];
    for s in streets.iter().filter(|s| s.role != "wall-lane") {
        for w in s.path.windows(2) {
            for e in &walls {
                for c in e.path.windows(2) {
                    if let Some(x) = hit(w[0], w[1], c[0], c[1]) && !near_gate(x, 8.0) && ungated.iter().all(|&(q, _): &(Point, String)| d(q, x) > 4.0) {
                        ungated.push((x, s.role.clone()));
                    }
                }
            }
        }
    }
    // Loose ends beside a curtain, away from its gates, by side.
    let beside: Vec<(Point, usize, bool)> = ends.iter().filter(|e| e.2 && streets[e.0].role != "wall-lane").filter_map(|&(_, p, _)| {
        walls.iter().enumerate().find(|(_, e)| to_curtain(&e.path, p) < e.curtain_width_m * 0.5 + 12.0 && !near_gate(p, 12.0))
            .map(|(k, e)| (p, k, contains(&e.path, p)))
    }).collect();
    let mut facing = vec![];
    for (a, &(p, k, inp)) in beside.iter().enumerate() {
        for &(q, m, inq) in &beside[a + 1..] {
            if k == m && inp != inq && d(p, q) < 40.0 { facing.push(json!([p.x.round(), p.y.round()])); }
        }
    }
    let mut bridge_loose = 0;
    let mut bridge_cut = vec![];
    for (i, s) in streets.iter().enumerate().filter(|(_, s)| water_way(s) && s.path.len() >= 2) {
        let loose: Vec<Point> = ends.iter().filter(|e| e.0 == i && e.2).map(|e| e.1).collect();
        if loose.is_empty() { continue; }
        bridge_loose += 1;
        if loose.iter().any(|&p| walls.iter().any(|e| to_curtain(&e.path, p) < 40.0)) { bridge_cut.push(json!([s.role, loose[0].x.round(), loose[0].y.round()])); }
    }
    // Connected pieces of the network: union of streets meeting within 0.6 m.
    let mut parent: Vec<usize> = (0..streets.len()).collect();
    fn find(p: &mut [usize], i: usize) -> usize { let mut r = i; while p[r] != r { r = p[r]; } let mut k = i; while p[k] != r { let n = p[k]; p[k] = r; k = n; } r }
    for (i, s) in streets.iter().enumerate() {
        for (j, o) in streets.iter().enumerate().skip(i + 1) {
            let meet = s.path.iter().any(|&p| o.path.windows(2).any(|w| seg(p, w[0], w[1]) < 0.6)) || o.path.iter().any(|&p| s.path.windows(2).any(|w| seg(p, w[0], w[1]) < 0.6));
            if meet { let (a, b) = (find(&mut parent, i), find(&mut parent, j)); parent[a] = b; }
        }
    }
    let mut pieces: std::collections::BTreeMap<usize, (f64, Vec<usize>)> = Default::default();
    for (i, s) in streets.iter().enumerate() {
        let r = find(&mut parent, i);
        let e = pieces.entry(r).or_default();
        e.0 += s.path.windows(2).map(|w| d(w[0], w[1])).sum::<f64>();
        e.1.push(i);
    }
    let main = pieces.iter().max_by(|a, b| a.1.0.total_cmp(&b.1.0)).map(|(k, _)| *k);
    let orphans: Vec<Value> = pieces.iter().filter(|(k, (len, _))| Some(**k) != main && *len < 150.0).filter_map(|(_, (len, members))| {
        let near = members.iter().flat_map(|&i| &streets[i].path).any(|&p| walls.iter().any(|e| to_curtain(&e.path, p) < 40.0));
        near.then(|| json!({"lengthM": len.round(), "roles": members.iter().map(|&i| streets[i].role.clone()).collect::<Vec<_>>(), "at": [streets[members[0]].path[0].x.round(), streets[members[0]].path[0].y.round()]}))
    }).collect();
    // Dead ends near a wall that serve nothing: a loose end within 30 m of a curtain face, 12 m or more
    // from its gates, with no block or lean-to within its half width + 4 m along its last 15 m.
    let fronts: Vec<&Shape> = l.blocks.iter().map(|b| &b.shape).chain(l.enclosures.iter().flat_map(|e| e.attached.iter().map(|a| &a.shape))).collect();
    let ring_d = |r: &[Point], p: Point| (0..r.len()).map(|k| seg(p, r[k], r[(k + 1) % r.len()])).fold(f64::INFINITY, f64::min);
    let fronted = |p: Point, reach: f64| fronts.iter().any(|f| f.outer.len() >= 3 && (ring_d(&f.outer, p) <= reach || contains(&f.outer, p)));
    let serves = |path: &[Point], half: f64| {
        let mut walked = 0.0;
        for w in path.windows(2).rev() {
            let len = d(w[0], w[1]);
            let steps = (len / 2.0).ceil().max(1.0) as usize;
            for k in 0..=steps {
                let t = k as f64 / steps as f64;
                if walked + len * t > 15.0 { return false; }
                if fronted(Point { x: w[1].x + (w[0].x - w[1].x) * t, y: w[1].y + (w[0].y - w[1].y) * t }, half + 4.0) { return true; }
            }
            walked += len;
        }
        false
    };
    let wayside = |s: &Street| matches!(s.role.as_str(), "wall-lane" | "bridge" | "ford" | "causeway" | "quay" | "pier" | "boardwalk" | "landing" | "mole");
    let mut wall_ends = 0;
    let mut dead_near = vec![];
    for &(i, p, loose) in &ends {
        let s = &streets[i];
        if !loose || wayside(s) || near_gate(p, 12.0) || !walls.iter().any(|e| to_curtain(&e.path, p) < e.curtain_width_m * 0.5 + 30.0) { continue; }
        wall_ends += 1;
        let mut path = s.path.clone();
        if d(path[0], p) < 1e-9 && path.len() > 1 { path.reverse(); }
        let half = s.widths.first().copied().unwrap_or(4.0) * 0.5;
        if !serves(&path, half) { dead_near.push(json!([s.role, p.x.round(), p.y.round()])); }
    }
    // Programme castles and the citadels.
    let citadels: Vec<Vec<Point>> = l.enclosures.iter().filter(|e| e.purpose == "citadel").map(|e| e.path.clone())
        .chain(l.enclosures.iter().flat_map(|e| &e.outworks).filter(|w| w.kind == "citadel").map(|w| w.shape.outer.clone())).collect();
    let castles: Vec<Point> = l.programme.as_ref().map_or(vec![], |pr| pr.reservations.iter().filter(|r| pr.demands.iter().any(|dm| dm.id == r.demand_id
        && matches!(dm.role.as_str(), "defence.castle" | "defence.keep" | "defence.kasbah"))).map(|r| centroid(&r.shape)).collect());
    let in_citadel = castles.iter().filter(|&&c| citadels.iter().any(|z| contains(z, c))).count();
    let fort = l.programme.as_ref().filter(|p| p.context.template == "garrison_fort").and_then(|p| p.reservations.first()).map(|r| {
        let c = centroid(&r.shape);
        let ring = (0..12).map(|k| { let a = k as f64 * std::f64::consts::TAU / 12.0; surface.height_at(Point { x: c.x + 150.0 * a.cos(), y: c.y + 150.0 * a.sin() }) }).sum::<f64>() / 12.0;
        json!({"overCentreM": (surface.height_at(c) - surface.height_at(site.center)).round(), "prominenceM": (surface.height_at(c) - ring).round()})
    });
    json!({
        "streets": streets.len(), "walls": walls.len(), "gates": walls.iter().map(|e| e.gates.len()).sum::<usize>(),
        "ungated": ungated.len(), "ungatedAt": ungated.iter().map(|(p, r)| json!([r, p.x.round(), p.y.round()])).collect::<Vec<_>>(),
        "facing": facing.len(), "facingAt": facing, "bridgeLoose": bridge_loose, "bridgeCut": bridge_cut.len(), "bridgeCutAt": bridge_cut,
        "orphans": orphans.len(), "orphansAt": orphans, "wallEnds": wall_ends, "deadNear": dead_near.len(), "deadNearAt": dead_near, "pieces": pieces.len(),
        "castles": castles.len(), "citadels": citadels.len(), "castlesInCitadel": in_citadel,
        "castleCircuits": l.enclosures.iter().filter(|e| e.purpose == "castle").count(), "fort": fort,
    })
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<_> = std::env::args().collect();
    let cases: Vec<Case> = serde_json::from_slice(&std::fs::read(&args[1])?)?;
    let runs = std::env::var("RUNS").ok().and_then(|v| v.parse().ok()).unwrap_or(1usize).max(1);
    let only = std::env::var("ONLY").ok();
    let mut report = vec![];
    println!("{:<26} {:>7} {:>5} {:>5} {:>7} {:>6} {:>6} {:>6} {:>7} {:>8} {:>8} {:>8} {:>8} {:>8}", "case", "ms", "walls", "gates", "ungated", "facing", "brLoos", "brCut", "orphans", "castles", "citadel", "inCitad", "wallEnds", "deadNear");
    for c in cases.iter().filter(|c| only.as_ref().is_none_or(|o| c.name.contains(o.as_str()))) {
        let f: Fixture = serde_json::from_slice(&std::fs::read(&c.fixture)?)?;
        let geography = f.geometry.map(|g| Geography::new(g, f.width)).transpose()?;
        let surface = Surface { geometry: geography.as_ref(), width: f.width, n: f.n, height: &f.height, water: &f.water, interpolation: Default::default() };
        let mut best = f64::INFINITY;
        let mut layouts = vec![];
        for _ in 0..runs {
            let t = std::time::Instant::now();
            layouts = generate_quarters(&f.seed, &f.sites, &f.layout_config, surface, &f.roads)?;
            best = best.min(t.elapsed().as_secs_f64() * 1000.0);
        }
        let Some(l) = layouts.iter().find(|l| l.key == f.sites[0].key) else { continue };
        let m = metrics(l, surface, &f.sites[0]);
        println!("{:<26} {:>7.0} {:>5} {:>5} {:>7} {:>6} {:>6} {:>6} {:>7} {:>8} {:>8} {:>8} {:>8} {:>8}", c.name, best, m["walls"], m["gates"], m["ungated"], m["facing"], m["bridgeLoose"], m["bridgeCut"], m["orphans"], m["castles"], m["citadels"], m["castlesInCitadel"], m["wallEnds"], m["deadNear"]);
        if !m["fort"].is_null() { println!("{:<26} fort {}", "", m["fort"]); }
        report.push(json!({"name": c.name, "ms": best.round(), "metrics": m}));
    }
    if let Some(out) = args.get(2) { std::fs::write(out, serde_json::to_string_pretty(&report)?)?; }
    Ok(())
}
