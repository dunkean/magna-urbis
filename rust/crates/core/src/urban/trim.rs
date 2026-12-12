//! Post-hoc trim of unbuilt land (stopgap before growth by accretion).
//!
//! The footprint is sized by a land budget while the programme stops placing
//! buildings once the households and services are covered, so a settlement
//! keeps whole blocks (and the lanes that serve them) nobody builds on. After
//! the quarter stage, the programme and the lots are run once on a copy of the
//! layout (`unbuilt`); every ordinary block left without a building becomes
//! open land (`reserve`, which land use turns into fields) and the streets that
//! served only such blocks are removed (`prune`): a segment that touches no
//! occupied lot is dropped when it is a dead end, or when it lies on a loop
//! (the network stays connected), so dead ends created by the removal are
//! pruned back to the last useful junction. Necessary empty links become field
//! paths; bridges, quays and gate connections remain. It runs before the fortification is settled,
//! and the footprint outline follows the built blocks (`footprint`).
use crate::urban::warnings;
use super::{Layout, LayoutConfig, Point, Shape, Street, Surface, access, geometry as g, programme};
use std::collections::{HashMap, HashSet};

/// Metres of frontage streets, for the `URBAN_PROFILE` pass lines.
fn frontage_length(layout: &Layout) -> f64 {
    layout.streets.iter().filter(|s| frontage_road(&s.role)).flat_map(|s| s.path.windows(2)).map(|w| (w[1].x-w[0].x).hypot(w[1].y-w[0].y)).sum()
}
fn profiled() -> bool { std::env::var("URBAN_PROFILE").is_ok() }

/// Streets whose segments may be removed when they serve no built block.
fn prunable(role: &str) -> bool {
    matches!(role, "street" | "lane" | "radial" | "ring" | "market") || interior(role)
}
/// Access ways inside a block: they go with it.
fn interior(role: &str) -> bool {
    matches!(role, "close" | "derb" | "hutong" | "roji" | "collective" | "private" | "stairs" | "boundary")
}

fn strict_frontage_road(role: &str) -> bool {
    matches!(role, "track" | "gate-street" | "processional")
}

/// The capacity plan's vacant land inside the wall (or core) must get the
/// same access and cadastral chance as any other block before trimming.
/// The block outlines lose their jogs (`without_jogs`) before the trim's probe and the final cut read them.
pub(super) fn prepare(layout: &mut Layout) {
    let rings: Vec<Shape> = layout.enclosures.iter().map(|e| Shape { outer: e.path.clone(), holes: vec![] }).collect();
    for b in &mut layout.blocks {
        if b.kind == "reserve" && (b.zone == "core" || rings.iter().any(|r| g::contains(r, g::interior_point(&b.shape)))) {
            b.kind = "block".into();
        }
        // A street village sizes its strips by frontage. Their vertices carry
        // that subdivision through to the parcel cut, even at a short bend.
        if layout.archetype != "street-village" {
            without_jogs(&mut b.shape.outer);
            b.shape.holes.iter_mut().for_each(without_jogs);
        }
    }
}

/// Vertices closer than this (m) to the previous one leave a block outline.
const JOG: f64 = 0.05;
/// Drops the vertices of a closed ring within `JOG` of the previous one kept. The ribbon cuts leave
/// jogs of a few centimetres between a chord and the next piece of the same street; each splits that
/// frontage into separate contacts, and the lot cutter then searches the lots across it for a free
/// witness (close to a second on one such block of 1,400 m²).
fn without_jogs(ring: &mut Vec<Point>) {
    let near = |a: Point, b: Point| (a.x - b.x).hypot(a.y - b.y) < JOG;
    let mut out: Vec<Point> = Vec::with_capacity(ring.len());
    for &p in ring.iter() {
        if out.last().is_none_or(|&q| !near(p, q)) {
            out.push(p);
        }
    }
    while out.len() > 3 && near(out[0], out[out.len() - 1]) {
        out.pop();
    }
    if out.len() >= 3 && out.len() < ring.len() {
        *ring = out;
    }
}

/// Smaller wall remnants may remain incidental public verges without an allocation.
pub(super) const SMALL_VERGE_AREA: f64 = 100.0;

/// Wall-clipping remnants and strips thinner than the network's minimum
/// land beside a wall walk are public verges, never fictitious house lots.
fn verges(layout: &mut Layout) {
    let rings: Vec<_> = layout.enclosures.iter().map(|e|Shape {outer:e.path.clone(),holes:vec![]}).collect();
    let walks:Vec<_>=layout.streets.iter().filter(|s|s.role=="wall-lane").collect();
    for b in &mut layout.blocks {
        let area=g::area(&b.shape);
        let perimeter:f64=b.shape.outer.iter().zip(b.shape.outer.iter().cycle().skip(1)).take(b.shape.outer.len())
            .map(|(a,b)|(a.x-b.x).hypot(a.y-b.y)).sum();
        let c=g::interior_point(&b.shape);
        let wall_strip=b.kind=="block" && 2.0*area<super::network::MIN_LAND*perimeter
            && walks.iter().any(|s|s.path.windows(2).any(|w|g::distance(c,w[0],w[1]).0<=s.widths.iter().copied().fold(0.0,f64::max)*0.5+super::network::MIN_LAND));
        if (b.kind == "reserve" && area < SMALL_VERGE_AREA || wall_strip)
            && rings.iter().any(|r|g::contains(r,c)) {
            b.kind = "common:verge".into();
        }
    }
}

/// Blocks of the layout (indices) that hold no building after the programme and the lots, and
/// the blocks reserved for institutions; then the street-use lots and the built lots.
type Unbuilt = (Vec<bool>, HashSet<usize>, HashSet<usize>, Vec<Shape>, Vec<Shape>);
/// Enclosure outlines indexed once per pass: `urban` runs for every parcel,
/// several times, and an unindexed circuit costs its whole ring per call.
fn walls(layout: &Layout) -> Vec<g::ContainmentIndex> {
    layout.enclosures.iter().map(|e| g::ContainmentIndex::new(&Shape { outer: e.path.clone(), holes: vec![] })).collect()
}
fn urban(p: &super::Parcel, layout: &Layout, walls: &[g::ContainmentIndex]) -> bool {
    layout.blocks.get(p.block).is_some_and(|b|matches!(b.zone.as_str(),"core"|"middle"))
        || !walls.is_empty() && { let at = g::interior_point(&p.shape); walls.iter().any(|w| w.contains(at)) }
}
fn street_use(p: &super::Parcel, role: &str, layout: &Layout, walls: &[g::ContainmentIndex]) -> bool {
    !role.starts_with("open.") || role != "open.garden" && (matches!(p.use_kind.as_str(),"place"|"market")
        || urban(p,layout,walls))
}

/// Trial cut shared by street villages and the quarter planner. Both receive
/// the settlement key seed. The parcel pipeline adds that key itself.
pub(super) fn village_parcels(seed: &str, layout: &Layout, cfg: &LayoutConfig, population: u32, surface: Surface<'_>) -> Option<super::Partition> {
    let seed = seed.rsplit_once("\u{1}settlement:").map_or(seed, |(raw, _)| raw);
    let mut probe = layout.clone();
    access::summarize(&mut probe, cfg);
    programme::prepare(&mut probe, population, &cfg.programme, surface).ok()?;
    super::pipeline::probe_parcels(seed, &probe).ok()
}

fn unbuilt(seed: &str, layout: &Layout, config: &LayoutConfig, original: &LayoutConfig, population: u32, terrain: &programme::BlockTerrain<'_>) -> Option<Unbuilt> {
    let mut laps = super::profile::Lap::new("tail.trim.unbuilt");
    let mut probe = layout.clone();
    // The published cadastre reads the user config restored by kinds::finish.
    probe.config = Some(original.clone());
    access::summarize(&mut probe, config);
    laps.lap("clone+summarize");
    programme::prepare_with_terrain(&mut probe, population, &config.programme, terrain).ok()?;
    laps.lap("programme.prepare");
    let part = super::pipeline::probe_parcels(seed, &probe).ok()?;
    laps.lap("probe_parcels");
    let part = &part;
    let walls = walls(layout);
    let reserved: HashSet<usize> = probe.programme.as_ref()?.reservations.iter().map(|r| r.block).collect();
    // Blocks held for open common land stay reserved, but no street needs to run along them.
    let pr = probe.programme.as_ref()?;
    let commons: HashSet<usize> = pr
        .reservations
        .iter()
        .filter(|r| pr.demands.iter().any(|d| d.id == r.demand_id && d.role.starts_with("open.")))
        .map(|r| r.block)
        .collect();
    let roles: HashMap<&str, &str> = part
        .programme
        .iter()
        .flat_map(|p| &p.allocations)
        .map(|a| (a.parcel_id.as_str(), a.role.as_str()))
        .collect();
    let mut built = vec![false; layout.blocks.len()];
    let used = |p: &super::Parcel| roles.get(p.id.as_str()).is_some_and(|role| !role.starts_with("open."));
    let mut lots_built = vec![0usize; layout.blocks.len()];
    for p in &part.parcels {
        let Some(slot) = built.get_mut(p.block) else { continue };
        let u = used(p);
        *slot |= u;
        if u { lots_built[p.block] += 1; }
    }
    // A block of thirty thousand square metres or more with fewer than one
    // built lot per 4 000 m² (a few mansions along its one street, the rest
    // out of any access) is as empty as an unbuilt one: it holds the wall out
    // over fields.
    let sparse = |i: usize| { let a = g::area(&layout.blocks[i].shape); a >= 30_000.0 && (lots_built[i] as f64) * 4_000.0 < a };
    let empty: Vec<bool> = layout
        .blocks
        .iter()
        .enumerate()
        .map(|(i, b)| b.kind == "block" && (!built[i] || sparse(i)) && !reserved.contains(&i))
        .collect();
    // Consolidated yards can reach a different street from their house. Only
    // retained contacts justify fringe frontage; urban properties keep their yards.
    // Pure per lot: in parallel, flattened in lot order.
    let lots = super::par::map(&part.parcels, |_, p| -> Vec<Shape> {
        let kept = !empty.get(p.block).copied().unwrap_or(false) && (roles.get(p.id.as_str()).is_some_and(|role|street_use(p,role,layout,&walls))
            || urban(p,layout,&walls) && p.access.as_ref().is_some_and(|a|a.kind == "attached")
                && p.parent_ids.iter().any(|id|roles.get(id.as_str()).is_some_and(|role|!role.starts_with("open."))));
        if !kept { return vec![]; }
        if urban(p,layout,&walls) && !config.street_frontage { return vec![p.shape.clone()]; }
        let fronts: Vec<_> = p.contacts.iter().map(|c| [c.a,c.b]).chain(p.front.filter(|_| p.contacts.is_empty())).collect();
        if fronts.is_empty() { vec![p.envelope.as_ref().unwrap_or(&p.shape).clone()] }
        else { fronts.into_iter().map(|f| Shape { outer:f.to_vec(), holes:vec![] }).collect() }
    }).into_iter().flatten().collect();
    // The lots that carry a building (any role but open land): what a town circuit must hold.
    let built_lots = part.parcels.iter().filter(|p| used(p) && !empty.get(p.block).copied().unwrap_or(false)).map(|p| p.shape.clone()).collect();
    laps.lap("blocks+lots");
    Some((empty, reserved, commons, lots, built_lots))
}

/// Sample points along a block outline, a few metres apart.
fn outline_points(s: &Shape, out: &mut Vec<Point>) {
    for ring in std::iter::once(&s.outer).chain(s.holes.iter()) {
        for w in ring.windows(2).chain(std::iter::once(&[ring[ring.len() - 1], ring[0]][..])) {
            let len = (w[1].x - w[0].x).hypot(w[1].y - w[0].y);
            let k = (len / 5.0).ceil().max(1.0) as usize;
            for j in 0..k {
                let t = j as f64 / k as f64;
                out.push(Point { x: w[0].x + (w[1].x - w[0].x) * t, y: w[0].y + (w[1].y - w[0].y) * t });
            }
        }
    }
}

const CELL: f64 = 16.0;
fn cell(p: Point) -> (i64, i64) {
    ((p.x / CELL).floor() as i64, (p.y / CELL).floor() as i64)
}

type LotFrontageIndex = HashMap<(i64, i64), Vec<Point>>;

fn frontage_hash(lots: &[Shape]) -> LotFrontageIndex {
    let mut hash: HashMap<(i64, i64), Vec<Point>> = HashMap::new();
    let mut points = vec![];
    for lot in lots {
        outline_points(lot, &mut points);
    }
    for p in points {
        hash.entry(cell(p)).or_default().push(p);
    }
    hash
}

fn touches(hash: &LotFrontageIndex, a: Point, b: Point, reach: f64, at_gate: bool) -> bool {
    let (x0, y0) = cell(Point { x: a.x.min(b.x) - reach, y: a.y.min(b.y) - reach });
    let (x1, y1) = cell(Point { x: a.x.max(b.x) + reach, y: a.y.max(b.y) + reach });
    (x0..=x1).any(|cx| {
        (y0..=y1).any(|cy| hash.get(&(cx, cy)).is_some_and(|v| v.iter().any(|&p| {
            // At a gate the corner behind the junction belongs to the inside
            // street. Only frontage alongside the passage can keep it open.
            let (d, t, _) = g::distance(p, a, b);
            d <= reach && (!at_gate || t > 0.0 && t < 1.0)
        })))
    })
}

struct Seg {
    street: usize,
    a: usize,
    b: usize,
    prunable: bool,
    serves: bool,
    /// Lined by an occupied lot (any side): enough to keep a loop link a street.
    lined: bool,
    alive: bool,
    /// A village exit (`villageStreets`): pruned as a dead end only, never as a loop link.
    exit: bool,
}

/// Remove the street segments that serve nothing. `open` flags the blocks that are open land.
fn prune(layout: &mut Layout, open: &[bool], lots: &[Shape]) { prune_with(layout, open, &frontage_hash(lots), None, None) }

/// `prune` again on its own result, with the same lots, until the streets stop
/// changing: streets only, no cadastre. One prune is not its own fixed point.
/// Outside size-scaled villages a street end joins another street within that
/// street's half width (+1.5 m), and the prune narrows the streets it turns
/// into field paths to 2 m (`network::downgrade_path`): an end resting on
/// such a path is a dead end for the next prune. Its cut streets also have
/// new ends, joined afresh to the nearest live segment.
fn prune_settled(layout: &mut Layout, open: &[bool], lots: &[Shape]) {
    // Every round only removes, splits or narrows streets, so it settles in a
    // few rounds; the bound guards the loop.
    let lot_frontages = frontage_hash(lots);
    for _ in 0..32 {
        let before = layout.streets.clone();
        prune_with(layout, open, &lot_frontages, None, None);
        if same_streets(&before, &layout.streets) {
            break;
        }
    }
}

/// The prune removes segments, splits streets and downgrades them; it moves no
/// vertex beyond rounding (its 10 m cut recomputes them), hence the tolerance.
fn same_streets(a: &[Street], b: &[Street]) -> bool {
    let near = |x: f64, y: f64| (x - y).abs() <= 1e-6;
    a.len() == b.len()
        && a.iter().zip(b).all(|(s, t)| {
            s.rank == t.rank && s.role == t.role && s.path.len() == t.path.len() && s.widths.len() == t.widths.len()
                && s.widths.iter().zip(&t.widths).all(|(&u, &v)| near(u, v))
                && s.path.iter().zip(&t.path).all(|(p, q)| near(p.x, q.x) && near(p.y, q.y))
        })
}

/// `doors[street]`, `sides[street]`: the door fronts and all the fronts of the
/// occupied lots on that street (indices of `layout.streets`). When given, a dead
/// end must lead to a door on its own street (not to a crossing street's fronts
/// within reach of a junction); a loop link stays while lots line it.
type Fronts = Vec<Vec<[Point; 2]>>;
/// `bridgeheads` (the imported roads): after the bridge stage, bank approaches
/// must earn their place too, except the ramps of the roads' own crossings.
fn prune_with(layout: &mut Layout, open: &[bool], lot_frontages: &LotFrontageIndex, doors: Option<(&[Vec<[Point; 2]>], &[Vec<[Point; 2]>])>, bridgeheads: Option<&[Street]>) {
    let road_ramp = |s: &Street| bridgeheads.is_some_and(|roads| s.path.windows(2).any(|w| { let m = Point { x: (w[0].x + w[1].x) * 0.5, y: (w[0].y + w[1].y) * 0.5 };
        roads.iter().any(|r| r.path.windows(2).any(|v| g::distance(m, v[0], v[1]).0 < 1.0)) }));
    let bridgeheads = bridgeheads.is_some();
    // The bridgehead: within 80 m of a crossing's end. A longer approach is a
    // road of its own (a rerouted regional link), not a ramp.
    let crossing = |s: &Street| matches!(s.role.as_str(), "bridge" | "ford" | "causeway");
    let deck_ends: Vec<Point> = if bridgeheads { layout.streets.iter().filter(|s| crossing(s) && s.path.len() >= 2)
        .flat_map(|s| [s.path[0], *s.path.last().unwrap()]).collect() } else { vec![] };
    let at_bridgehead = |s: &Street| s.path.iter().all(|&p| deck_ends.iter().any(|&q| (p.x - q.x).hypot(p.y - q.y) <= 80.0));
    // Access ways inside open blocks.
    let open_boxes: Vec<(usize, (f64, f64, f64, f64))> =
        (0..open.len()).filter(|&i| open[i]).map(|i| (i, g::bbox(&layout.blocks[i].shape))).collect();
    let small = layout.structure.as_ref().is_some_and(|s| s.metrics.planned_population < 5000.0)
        && layout.config.as_ref().is_some_and(|c| c.road_width_by_size);
    let gates: Vec<_> = if small && doors.is_none() {
        layout.enclosures.iter().flat_map(|e| e.gates.iter().copied()).collect()
    } else {
        vec![]
    };
    let strict = layout.config.as_ref().is_some_and(|c| c.street_frontage);
    // `villageStreets`: a village exit that serves no lot and ends in nothing (no
    // road, street or crossing at its far end) is a street leading nowhere: it goes
    // back to its junction. An exit joined to a road keeps a linked end and stays.
    let village_exits = layout.config.as_ref().is_some_and(|c| c.village_streets)
        && layout.programme.as_ref().is_some_and(|p| p.population < 1000);
    // With doors, exits keep their rank whoever lives on them, and a link between
    // served stretches stays a street (no mid-street downgrade to a field path).
    let door_mode = doors.is_some();
    let audited = |role: &str| frontage_road(role) && !(door_mode && matches!(role, "outbound" | "peripheral"))
        || strict && strict_frontage_road(role);
    let blocks = &layout.blocks;
    // Pure per street: in parallel, in street order.
    let keep: Vec<bool> = super::par::map(&layout.streets, |_, s| {
        if !interior(&s.role) || s.path.len() < 2 {
            return true;
        }
        let m = Point {
            x: (s.path[0].x + s.path[s.path.len() - 1].x) * 0.5,
            y: (s.path[0].y + s.path[s.path.len() - 1].y) * 0.5,
        };
        !open_boxes.iter().any(|&(i, b)| m.x >= b.0 && m.x <= b.2 && m.y >= b.1 && m.y <= b.3 && g::contains(&blocks[i].shape, m))
    });
    // Fronts follow their street's new index.
    let remap = |d: &[Vec<[Point; 2]>]| -> Fronts { (0..keep.len()).filter(|&i| keep[i]).map(|i| d.get(i).cloned().unwrap_or_default()).collect() };
    let fronts: Option<(Fronts, Fronts)> = doors.map(|(d, s)| (remap(d), remap(s)));
    let mut kept = keep.iter();
    layout.streets.retain(|_| *kept.next().unwrap_or(&true));
    // Long segments are cut so that a street stops where its last frontage ends.
    for s in layout.streets.iter_mut().filter(|s| audited(&s.role) && s.path.len() >= 2) {
        let (mut path, mut widths) = (vec![s.path[0]], vec![s.widths.first().copied().unwrap_or(4.0)]);
        for i in 1..s.path.len() {
            let (a, b) = (s.path[i - 1], s.path[i]);
            let (wa, wb) = (s.widths.get(i - 1).or(s.widths.first()).copied().unwrap_or(4.0), s.widths.get(i).or(s.widths.last()).copied().unwrap_or(4.0));
            let k = ((b.x - a.x).hypot(b.y - a.y) / 10.0 - 1e-9).ceil().max(1.0) as usize;
            for j in 1..=k {
                let t = j as f64 / k as f64;
                path.push(Point { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
                widths.push(wa + (wb - wa) * t);
            }
        }
        s.path = path;
        s.widths = widths;
    }
    // Segment graph; coincident vertices are one node.
    let mut nodes: HashMap<(i64, i64), usize> = HashMap::new();
    let mut pos: Vec<Point> = vec![];
    let mut node = |p: Point| {
        // Preserve even a short piece between the new lane and track ends.
        // A loop on a rounded node leaves a gap for the exact graph in polish_ends.
        let key = if small { super::network::key(p) } else { ((p.x * 2.0).round() as i64, (p.y * 2.0).round() as i64) };
        *nodes.entry(key).or_insert_with(|| {
            pos.push(p);
            pos.len() - 1
        })
    };
    let mut segs: Vec<Seg> = vec![];
    let mut first_seg: Vec<usize> = vec![];
    let mut ends: Vec<(usize, usize, usize)> = vec![];
    // Each street's fronts in 32 m cells: a long street with thousands of fronts
    // otherwise tests every front against each of its 10 m pieces (quadratic;
    // a 150k persian+medina city never left this loop).
    const FRONT_CELL: f64 = 32.0;
    let front_cell = |x: f64, y: f64| ((x / FRONT_CELL).floor() as i64, (y / FRONT_CELL).floor() as i64);
    let index = |list: &Fronts| -> Vec<HashMap<(i64, i64), Vec<usize>>> {
        super::par::map(list, |_, fronts| {
            let mut cells: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
            for (k, f) in fronts.iter().enumerate() {
                let (x0, y0) = front_cell(f[0].x.min(f[1].x), f[0].y.min(f[1].y));
                let (x1, y1) = front_cell(f[0].x.max(f[1].x), f[0].y.max(f[1].y));
                for cx in x0..=x1 { for cy in y0..=y1 { cells.entry((cx, cy)).or_default().push(k); } }
            }
            cells
        })
    };
    let front_index = fronts.as_ref().map(|(d, sd)| (index(d), index(sd)));
    // Whether each piece serves a door and is lined by a lot: pure per street,
    // measured in parallel, in street order.
    let lined_pieces: Vec<Vec<(bool, bool)>> = super::par::map(&layout.streets, |si, s| {
        (1..s.path.len()).map(|i| {
            let (p, q) = (s.path[i - 1], s.path[i]);
            let w = s.widths.get(i - 1).or(s.widths.first()).copied().unwrap_or(4.0);
            let reach = w * 0.5 + 3.0;
            // Only fronts whose box comes within `reach` of the piece's box can pass.
            let near = |list: &Fronts, cells: &[HashMap<(i64, i64), Vec<usize>>]| list.get(si).is_some_and(|fronts| {
                let hit = |f: &[Point; 2]| g::distance(f[0], p, q).0 <= reach
                    || g::distance(f[1], p, q).0 <= reach || g::distance(p, f[0], f[1]).0 <= reach || g::distance(q, f[0], f[1]).0 <= reach;
                let Some(cells) = cells.get(si) else { return fronts.iter().any(hit) };
                let (x0, y0) = front_cell(p.x.min(q.x) - reach, p.y.min(q.y) - reach);
                let (x1, y1) = front_cell(p.x.max(q.x) + reach, p.y.max(q.y) + reach);
                (x0..=x1).any(|cx| (y0..=y1).any(|cy| cells.get(&(cx, cy)).is_some_and(|ks| ks.iter().any(|&k| hit(&fronts[k])))))
            });
            match (&fronts, &front_index) {
                (Some((d, sd)), Some((di, sdi))) => (near(d, di), near(sd, sdi)),
                _ => {
                    let at_gate = gates.iter().any(|&gate| g::distance(gate, p, q).0 <= reach);
                    let lined = touches(lot_frontages, p, q, reach, at_gate);
                    (lined, lined)
                }
            }
        }).collect()
    });
    for (si, s) in layout.streets.iter().enumerate() {
        first_seg.push(segs.len());
        // Strict: field paths, gate streets and processional ways must earn their place too.
        // Village exits (outbound, peripheral) never go.
        let exit = village_exits && matches!(s.role.as_str(), "outbound" | "peripheral");
        let can = prunable(&s.role) || strict && strict_frontage_road(&s.role)
            || bridgeheads && s.role == "approach" && at_bridgehead(s) && !road_ramp(s) || exit;
        for i in 1..s.path.len() {
            let (p, q) = (s.path[i - 1], s.path[i]);
            let (serves, lined) = lined_pieces[si][i - 1];
            segs.push(Seg { street: si, a: node(p), b: node(q), prunable: can, serves, lined, alive: true, exit });
        }
        if s.path.len() >= 2 {
            ends.push((si, node(s.path[0]), node(s.path[s.path.len() - 1])));
        }
    }
    first_seg.push(segs.len());
    let n = pos.len();
    // A street end resting on the side of another street is joined to it.
    let mut by_cell: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
    for (k, sg) in segs.iter().enumerate() {
        let (a, b) = (pos[sg.a], pos[sg.b]);
        let (x0, y0) = cell(Point { x: a.x.min(b.x), y: a.y.min(b.y) });
        let (x1, y1) = cell(Point { x: a.x.max(b.x), y: a.y.max(b.y) });
        for cx in x0..=x1 {
            for cy in y0..=y1 {
                by_cell.entry((cx, cy)).or_default().push(k);
            }
        }
    }
    let mut link: Vec<Vec<(usize, usize, usize)>> = vec![vec![]; n];
    for &(si, e0, e1) in &ends {
        for (e, source) in [(e0, first_seg[si]), (e1, first_seg[si + 1] - 1)] {
            let p = pos[e];
            let (cx, cy) = cell(p);
            let mut best: Option<(f64, usize)> = None;
            for dx in -1..=1 {
                for dy in -1..=1 {
                    for &k in by_cell.get(&(cx + dx, cy + dy)).into_iter().flatten() {
                        let sg = &segs[k];
                        if sg.street == si || sg.a == e || sg.b == e {
                            continue;
                        }
                        let w = layout.streets[sg.street].widths.first().copied().unwrap_or(4.0);
                        let d = g::distance(p, pos[sg.a], pos[sg.b]).0;
                        // Village mouths already reach the axis (reattach_ends).
                        // Only an actual T can stand in for a shared vertex.
                        // A nearby ribbon would give the loop search a false detour.
                        let join = if small { super::network::EPS } else { w * 0.5 + 1.5 };
                        if d <= join && best.is_none_or(|(bd, _)| d < bd) {
                            best = Some((d, k));
                        }
                    }
                }
            }
            if let Some((_, k)) = best {
                let sg = &segs[k];
                let to = if (pos[sg.a].x - p.x).hypot(pos[sg.a].y - p.y) < (pos[sg.b].x - p.x).hypot(pos[sg.b].y - p.y) { sg.a } else { sg.b };
                // The contact disappears with either incident segment. Permanent
                // virtual links otherwise keep phantom junctions after pruning.
                link[e].push((to, source, k));
                link[to].push((e, source, k));
            }
        }
    }
    let mut adj: Vec<Vec<usize>> = vec![vec![]; n];
    for (k, sg) in segs.iter().enumerate() {
        adj[sg.a].push(k);
        adj[sg.b].push(k);
    }
    let degree = |segs: &[Seg], v: usize| adj[v].iter().filter(|&&k| segs[k].alive).count()
        + link[v].iter().filter(|&&(_, a, b)| segs[a].alive && segs[b].alive).count();
    let mut contacts = vec![vec![]; segs.len()];
    for (v, links) in link.iter().enumerate() {
        for &(to, a, b) in links {
            contacts[a].extend([v, to]);
            contacts[b].extend([v, to]);
        }
    }
    // Strict: a field path (track) ending out in the open country (40 m from every
    // block) is a way to the fields, not a stray end; a street stub there still goes.
    let block_boxes: Vec<_> = if strict { layout.blocks.iter().map(|b| (g::bbox(&b.shape), &b.shape)).collect() } else { vec![] };
    let country = |p: Point| strict && !block_boxes.iter().any(|&((x0, y0, x1, y1), shape)|
        p.x >= x0 - 40. && p.x <= x1 + 40. && p.y >= y0 - 40. && p.y <= y1 + 40.
        && (g::contains(shape, p) || shape.outer.iter().zip(shape.outer.iter().cycle().skip(1)).any(|(&a, &b)| g::distance(p, a, b).0 < 40.)));
    let anchored: Vec<bool> = if strict { (0..n).map(|v| adj[v].len() == 1 && layout.streets[segs[adj[v][0]].street].role == "track" && country(pos[v])).collect() } else { vec![false; n] };
    // Dead ends that serve nothing, back to the last junction.
    // Bridgeheads: a deck keeps its last link to the land, whatever it serves.
    // Its abutments are the nodes within 1.5 m of a deck end (a ramp may stop
    // a few decimetres off the deck's own vertex).
    let deck: Vec<bool> = segs.iter().map(|sg| bridgeheads && crossing(&layout.streets[sg.street])).collect();
    let abutment: Vec<bool> = pos.iter().map(|&p| deck_ends.iter().any(|&q| (p.x - q.x).hypot(p.y - q.y) <= 1.5)).collect();
    let dead_ends = |segs: &mut Vec<Seg>| {
        let mut queue: Vec<usize> = (0..n).filter(|&v| degree(segs, v) <= 1 && !anchored[v]).collect();
        while let Some(v) = queue.pop() {
            for &k in &adj[v] {
                let sg = &segs[k];
                if !sg.alive || !sg.prunable || sg.serves || degree(segs, v) > 1 {
                    continue;
                }
                let other = if sg.a == v { sg.b } else { sg.a };
                if abutment[v] || abutment[other] && !adj[other].iter().any(|&j| j != k && segs[j].alive && !deck[j]) {
                    continue;
                }
                segs[k].alive = false;
                queue.push(other);
                queue.extend(&contacts[k]);
            }
        }
    };
    dead_ends(&mut segs);
    // A segment on a loop that serves nothing: the network stays connected without it.
    let mut loops: Vec<usize> = (0..segs.len()).filter(|&k| segs[k].alive && segs[k].prunable && !segs[k].exit && !segs[k].lined).collect();
    let centre = layout.center;
    loops.sort_by(|&x, &y| {
        let far = |k: usize| {
            let (a, b) = (pos[segs[k].a], pos[segs[k].b]);
            ((a.x + b.x) * 0.5 - centre.x).hypot((a.y + b.y) * 0.5 - centre.y)
        };
        far(y).total_cmp(&far(x))
    });
    // Whether removing a loop link cuts two useful places apart: `a` and `b`
    // no longer connected, and each side holds a useful node. Two breadth
    // first searches grow from `a` and `b` in turn: they meet close by when
    // a detour exists; otherwise the smaller side is exhausted first, and
    // the other side is searched only until its first useful node. Visited
    // marks are stamped per call instead of cleared.
    let mut seen = [vec![0u32; n], vec![0u32; n]];
    let mut stamp = 0u32;
    let mut queues = [std::collections::VecDeque::new(), std::collections::VecDeque::new()];
    let useful_node = |segs: &[Seg], v: usize| anchored[v] || adj[v].iter().any(|&k| segs[k].alive && (segs[k].lined || !segs[k].prunable));
    let mut cut_apart = |segs: &[Seg], a: usize, b: usize| -> bool {
        stamp += 1;
        let mut useful = [false, false];
        for (side, start) in [a, b].into_iter().enumerate() {
            queues[side].clear();
            queues[side].push_back(start);
            seen[side][start] = stamp;
        }
        if a == b { return false; }
        let mut side = 0;
        loop {
            let other = 1 - side;
            if queues[side].is_empty() {
                // This side is a whole component apart from the other.
                if !useful[side] { return false; }
                // The other side: up to its first useful node.
                if useful[other] { return true; }
                while let Some(v) = queues[other].pop_front() {
                    if useful_node(segs, v) { return true; }
                    let next = adj[v].iter().filter(|&&k| segs[k].alive).map(|&k| if segs[k].a == v { segs[k].b } else { segs[k].a })
                        .chain(link[v].iter().filter(|&&(_, x, y)| segs[x].alive && segs[y].alive).map(|&(to, _, _)| to));
                    for w in next {
                        if seen[other][w] != stamp {
                            seen[other][w] = stamp;
                            queues[other].push_back(w);
                        }
                    }
                }
                return false;
            }
            let v = queues[side].pop_front().expect("non-empty queue");
            useful[side] |= useful_node(segs, v);
            let next = adj[v].iter().filter(|&&k| segs[k].alive).map(|&k| if segs[k].a == v { segs[k].b } else { segs[k].a })
                .chain(link[v].iter().filter(|&&(_, x, y)| segs[x].alive && segs[y].alive).map(|&(to, _, _)| to));
            for w in next {
                if seen[other][w] == stamp { return false; } // the searches meet: still connected
                if seen[side][w] != stamp {
                    seen[side][w] = stamp;
                    queues[side].push_back(w);
                }
            }
            side = other;
        }
    };
    // A crossing's last link to the land is no loop link either.
    let last_link = |segs: &[Seg], k: usize| [segs[k].a, segs[k].b].iter().any(|&v|
        abutment[v] && !adj[v].iter().any(|&j| j != k && segs[j].alive && !deck[j]));
    for k in loops {
        if !segs[k].alive || last_link(&segs, k) {
            continue;
        }
        segs[k].alive = false;
        let (mut a, mut b) = (segs[k].a, segs[k].b);
        if degree(&segs, a) > degree(&segs, b) { std::mem::swap(&mut a, &mut b); }
        // A disappearing side-contact may isolate an unused endpoint, rather
        // than a place. Preserve connectivity between useful places only.
        if cut_apart(&segs, a, b) {
            segs[k].alive = true;
        }
    }
    dead_ends(&mut segs);
    // Streets again, cut where a segment went.
    let old = std::mem::take(&mut layout.streets);
    let walls: Vec<_> = layout.enclosures.iter().filter(|_| !door_mode)
        .map(|e| Shape { outer: e.path.clone(), holes: vec![] }).collect();
    for (si, s) in old.into_iter().enumerate() {
        let range = first_seg[si]..first_seg[si + 1];
        let split = matches!(s.role.as_str(), "outbound" | "peripheral");
        let any_front = range.clone().any(|k| segs[k].alive && segs[k].lined);
        // Door mode cannot downgrade a gap in otherwise served frontage.
        let mut rural = if door_mode { Vec::new() } else { vec![false; range.len()] };
        let candidate = |i: usize| {
            let sg = &segs[range.start + i];
            let (a, b) = (pos[sg.a], pos[sg.b]);
            let mid = Point { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
            sg.alive && !sg.lined && (split || !walls.iter().any(|r| g::contains(r, mid)))
        };
        let mut from = 0;
        while from < rural.len() {
            if !candidate(from) { from += 1; continue; }
            let mut to = from + 1;
            while to < rural.len() && candidate(to) { to += 1; }
            // Keep short garden gaps continuous; a long empty fringe is a path.
            if split || (from..to).map(|i| {
                let sg = &segs[range.start + i];
                (pos[sg.a].x - pos[sg.b].x).hypot(pos[sg.a].y - pos[sg.b].y)
            }).sum::<f64>() >= 30.0 {
                rural[from..to].fill(true);
            }
            from = to;
        }
        let audit_street = audited(&s.role);
        let track_at = |i| audit_street && (!any_front || rural.get(i).copied().unwrap_or(false));
        if !range.clone().any(|k| !segs[k].alive || track_at(k - range.start)) {
            layout.streets.push(s);
            continue;
        }
        let mut start: Option<usize> = None;
        let mut track = false;
        let emit_run = |from: usize, to: usize, track: bool, out: &mut Vec<Street>| {
            let empty = audit_street && !(from..to).any(|i| segs[first_seg[si]+i].lined);
            emit_kind(&s, from, to, track || empty, out);
        };
        for (i, k) in range.clone().enumerate() {
            let next_track = track_at(i);
            if let Some(from) = start && (!segs[k].alive || next_track != track) {
                emit_run(from, i, track, &mut layout.streets);
                start = None;
            }
            match (segs[k].alive, start) {
                (true, None) => { start = Some(i); track = next_track; }
                _ => {}
            }
        }
        if let Some(from) = start {
            emit_run(from, range.len(), track, &mut layout.streets);
        }
    }
}

/// Slack (m) past a lost way's width: its land in full, whatever the vertices the blocks lost since.
const CORRIDOR_SLACK: f64 = 0.4;
/// The land of the access ways a prune took out (`before`: the streets before
/// it) goes back to a block beside it. A corridor without its way serves
/// nobody and would stay a dead strip between the walls of two lots: each piece
/// joins, whole, the block it shares the longest limit with.
fn return_corridors(layout: &mut Layout, before: &[Street]) {
    if !before.iter().any(|s| interior(&s.role)) {
        return;
    }
    let grid = g::BoxGrid::new(layout.streets.iter().map(|s| {
        let r = s.widths.iter().copied().fold(0.0, f64::max) * 0.5;
        s.path.iter().fold((f64::MAX, f64::MAX, f64::MIN, f64::MIN), |b, p| (b.0.min(p.x - r), b.1.min(p.y - r), b.2.max(p.x + r), b.3.max(p.y + r)))
    }).collect());
    let standing = |p: Point| grid.query((p.x, p.y, p.x, p.y), 0.6).into_iter()
        .any(|i| layout.streets[i].path.windows(2).any(|w| g::distance(p, w[0], w[1]).0 < 0.6));
    // The stretches of the lost ways, in pieces of 5 m at most.
    let mut lost: Vec<(Vec<Point>, f64)> = vec![];
    for s in before.iter().filter(|s| interior(&s.role)) {
        let width = s.widths.iter().copied().fold(0.0, f64::max);
        let mut run: Vec<Point> = vec![];
        for w in s.path.windows(2) {
            let k = ((w[1].x - w[0].x).hypot(w[1].y - w[0].y) / 5.0).ceil().max(1.0) as usize;
            let at = |j: f64| Point { x: w[0].x + (w[1].x - w[0].x) * j / k as f64, y: w[0].y + (w[1].y - w[0].y) * j / k as f64 };
            for j in 0..k {
                if standing(at(j as f64 + 0.5)) {
                    if run.len() >= 2 { lost.push((std::mem::take(&mut run), width)); }
                    run.clear();
                } else {
                    if run.is_empty() { run.push(at(j as f64)); }
                    run.push(at(j as f64 + 1.0));
                }
            }
        }
        if run.len() >= 2 { lost.push((run, width)); }
    }
    if lost.is_empty() {
        return;
    }
    let outline = |s: &Shape| -> f64 {
        std::iter::once(&s.outer).chain(&s.holes).map(|r| (0..r.len()).map(|i| { let (a, b) = (r[i], r[(i + 1) % r.len()]); (b.x - a.x).hypot(b.y - a.y) }).sum::<f64>()).sum()
    };
    let blocks = g::BoxGrid::new(layout.blocks.iter().map(|b| g::bbox(&b.shape)).collect());
    // Several lost stretches can border the same surviving street. Its ribbon
    // and piece bounds stay fixed as the lost land is returned to blocks.
    let mut street_ribbons = vec![None; layout.streets.len()];
    for (path, width) in lost {
        for zone in g::ribbon(&path, &vec![width + 2.0 * CORRIDOR_SLACK; path.len()]) {
            let zb = g::bbox(&zone);
            let near = blocks.query(zb, 1.0);
            let mut gap = vec![zone];
            for i in grid.query(zb, 1e-6) {
                if gap.is_empty() { break; }
                let ribbon = street_ribbons[i].get_or_insert_with(|| {
                    let s = &layout.streets[i];
                    g::ribbon(&s.path, &s.widths).into_iter().map(|shape| {
                        let bounds = g::bbox(&shape);
                        (shape, bounds)
                    }).collect::<Vec<_>>()
                });
                for (shape, bounds) in ribbon.iter() {
                    if g::boxes_meet(zb, *bounds) {
                        gap = gap.iter().flat_map(|x| g::difference(x, shape)).collect();
                    }
                }
            }
            for &i in &near {
                if gap.is_empty() { break; }
                gap = gap.iter().flat_map(|x| g::difference(x, &layout.blocks[i].shape)).collect();
            }
            for piece in gap.into_iter().filter(|x| g::area(x) >= 1.0) {
                let perimeter = outline(&piece);
                let joined = near.iter().filter(|&&i| matches!(layout.blocks[i].kind.as_str(), "block" | "reserve")).filter_map(|&i| {
                    let shape = &layout.blocks[i].shape;
                    let mut whole = g::union(&[shape.clone(), piece.clone()]);
                    if whole.len() != 1 { return None; }
                    let whole = whole.pop()?;
                    let shared = 0.5 * (outline(shape) + perimeter - outline(&whole));
                    (shared > 1.0).then_some((i, shared, whole))
                }).max_by(|a, b| a.1.total_cmp(&b.1));
                if let Some((i, _, whole)) = joined {
                    layout.blocks[i].shape = whole;
                }
            }
        }
    }
}

fn frontage_road(role: &str) -> bool {
    prunable(role) || matches!(role, "peripheral" | "outbound")
}

fn emit_kind(s: &Street, from: usize, to: usize, track: bool, out: &mut Vec<Street>) {
    emit(s, from, to, out);
    if track && let Some(s) = out.last_mut() { super::network::downgrade_path(s); }
}

/// The part of `s` from vertex `from` to vertex `to` (inclusive).
fn emit(s: &Street, from: usize, to: usize, out: &mut Vec<Street>) {
    if to <= from {
        return;
    }
    let widths: Vec<f64> = (from..=to).map(|i| s.widths.get(i).or(s.widths.last()).copied().unwrap_or(4.0)).collect();
    out.push(Street { path: s.path[from..=to].to_vec(), widths, rank: s.rank, role: s.role.clone() });
}


/// Trim before fitting the town circuits. A lone block stays even if empty.
/// Without walls it cannot turn into a verge, and no circuit reads its lots.
/// Exclude all street roles the prune can change, including those enabled by
/// optional strict frontage or village exits. This also excludes the interior
/// ways whose removal can give a corridor back to the block.
pub(super) fn first_run(seed: &str, layout: &mut Layout, config: &LayoutConfig, original: &LayoutConfig, population: u32, terrain: &programme::BlockTerrain<'_>) -> Option<Trimmed> {
    let one_block = matches!(layout.blocks.as_slice(), [block] if block.kind == "block");
    if one_block && layout.enclosures.is_empty()
        && layout.streets.iter().all(|s| !frontage_road(&s.role) && !strict_frontage_road(&s.role))
    {
        return None;
    }
    Some(run(seed, layout, config, original, population, terrain).1)
}

/// The lots of the trim's last allocation probe.
pub(super) struct Trimmed {
    /// The built lots: `composition::revise_walls` fits the town circuits to them.
    pub built: Vec<Shape>,
    /// The occupied lots: the streets along them stay (`after_revision`).
    occupied: Vec<Shape>,
}

/// The unbuilt blocks become open land and the streets that served only them go. Returns the
/// number of blocks released and the lots of the last allocation probe.
pub(super) fn run(seed: &str, layout: &mut Layout, config: &LayoutConfig, original: &LayoutConfig, population: u32, terrain: &programme::BlockTerrain<'_>) -> (usize, Trimmed) {
    let mut released = 0;
    let mut lots = Trimmed { built: vec![], occupied: vec![] };
    let mut laps = super::profile::Lap::new("tail.trim.run");
    verges(layout);
    laps.lap("verges");
    // Each pass rebuilds the cadastre. Retain the best partial town when a
    // clipped frontage keeps changing instead of requiring convergence.
    for pass in 0..super::generation_limits::REFINEMENT_PASSES {
        let before: f64 = layout.streets.iter().filter(|s| frontage_road(&s.role)).flat_map(|s| s.path.windows(2)).map(|w| (w[1].x-w[0].x).hypot(w[1].y-w[0].y)).sum();
        let found = unbuilt(seed, layout, config, original, population, terrain);
        laps.lap("unbuilt");
        let Some((empty, reserved, commons, occupied, built)) = found else { break };
        lots.built = built;
        let count = empty.iter().filter(|&&e| e).count();
        let ordinary = layout.blocks.iter().filter(|b| b.kind == "block").count();
        // The place always keeps one built block.
        if count >= ordinary && ordinary > 0 {
            if profiled() { eprintln!("  tail.trim.run.pass: n={} empty={count} of {ordinary} blocks, kept as they are, frontage {before:.0} m", pass + 1); }
            break;
        }
        for (b, &e) in layout.blocks.iter_mut().zip(&empty) {
            if e {
                b.kind = "reserve".into();
            }
        }
        verges(layout);
        laps.lap("verges");
        let open: Vec<bool> = layout.blocks.iter().enumerate().map(|(i, b)| (b.kind == "reserve" && !reserved.contains(&i)) || commons.contains(&i)).collect();
        let ways = layout.streets.clone();
        prune_settled(layout, &open, &occupied);
        lots.occupied = occupied;
        return_corridors(layout, &ways);
        laps.lap("prune");
        released += count;
        let after: f64 = layout.streets.iter().filter(|s| frontage_road(&s.role)).flat_map(|s| s.path.windows(2)).map(|w| (w[1].x-w[0].x).hypot(w[1].y-w[0].y)).sum();
        if profiled() { eprintln!("  tail.trim.run.pass: n={} released={count} of {ordinary} blocks, frontage {before:.0} -> {after:.0} m", pass + 1); }
        if count == 0 && after >= before - 1e-6 { break; }
    }
    if released > 0 {
        layout.warnings.push(warnings::unbuilt_blocks_released(released));
    }
    (released, lots)
}

/// After the wall revision: the settle held the streets at the revised curtains, and a piece left
/// serving no lot of the trim (a stub inside a curtain that moved) goes, as the trim's prune takes it.
pub(super) fn after_revision(layout: &mut Layout, trimmed: &Trimmed) {
    let reserved: HashSet<usize> = layout.programme.iter().flat_map(|p| &p.reservations).map(|r| r.block).collect();
    let open: Vec<bool> = layout.blocks.iter().enumerate().map(|(i, b)| b.kind == "reserve" && !reserved.contains(&i)).collect();
    let ways = layout.streets.clone();
    prune_settled(layout, &open, &trimmed.occupied);
    return_corridors(layout, &ways);
}

/// Bridge/stilt finishing can change the last allocation after the main trim.
pub(super) fn finish(seed: &str, layout: &mut Layout, surface: Surface<'_>) { finish_with(seed, layout, surface, None) }

/// `villageBridgeBudget`, after the bridge stage: the door-based pass again, now
/// with the decks settled, and the bank ramps within 80 m of a crossing must
/// earn their place too (dead-end and doubled ramps go). A crossing keeps its
/// last link to the land; the ramps of the imported roads (`roads`) stay.
pub(super) fn bridgeheads(seed: &str, layout: &mut Layout, surface: Surface<'_>, roads: &[Street]) { finish_with(seed, layout, surface, Some(roads)); }

fn finish_with(seed: &str, layout: &mut Layout, surface: Surface<'_>, roads: Option<&[Street]>) {
    let bridgeheads = roads.is_some();
    let dry = !surface.water.iter().any(|&w|w != 0);
    if layout.programme.as_ref().is_none_or(|p| super::roles::is_isolated(&p.context.intent)) { return; }
    let mut laps = super::profile::Lap::new(if bridgeheads { "tail.trim.bridgeheads" } else { "tail.trim.finish" });
    for pass in 0..super::generation_limits::REFINEMENT_PASSES {
        let before = if profiled() { frontage_length(layout) } else { 0.0 };
        let found = super::pipeline::trim_parcels(seed, layout);
        laps.lap("generate_parcels");
        let Ok(ref part) = found else { break };
        let parts = std::slice::from_ref(part);
        let layouts = std::slice::from_ref(&*layout);
        let walls = walls(layout);
        let prepared = super::building_sites::BuildingSiteIndex::prepare(layouts,parts,&[0]);
        laps.lap("site_index");
        let Ok(index) = prepared else { break };
        if bridgeheads || layout.config.as_ref().is_some_and(|c| c.street_frontage) {
            // Every lot that would show a silhouette (or an explicit market or
            // common) protects its own frontage: all of them, in parallel, so
            // the result does not depend on the order streets are scanned in.
            let by_id: HashMap<&str, &super::Parcel> = part.parcels.iter().map(|p| (p.id.as_str(), p)).collect();
            let explicit: HashSet<&str> = part.programme.iter().flat_map(|p|&p.allocations).filter(|a|a.role != "open.garden"
                    && matches!(a.function.as_str(),"market"|"common")
                    && by_id.get(a.parcel_id.as_str()).is_some_and(|p| street_use(p,&a.role,layout,&walls)))
                    .map(|a|a.parcel_id.as_str()).collect();
            let previewed = super::building_sites::previewed_parcels(&index,seed,layouts,parts,None);
            laps.lap("previews");
            let Ok(shown) = previewed else { return };
            let shown: HashSet<&str> = shown.iter().map(String::as_str).collect();
            let active = |id: &str| explicit.contains(id) || shown.contains(id);
            // A lot justifies the street its door is on, not every street along its
            // sides; without a recorded door (a reserved compound), its main street.
            let mut doors: Vec<Vec<[Point; 2]>> = vec![vec![]; layout.streets.len()];
            let mut sides = doors.clone();
            for p in part.parcels.iter().filter(|p| active(p.id.as_str())
                    || urban(p,layout,&walls) && p.access.as_ref().is_some_and(|a|a.kind == "attached") && p.parent_ids.iter().any(|id|active(id.as_str()))) {
                let door = p.access.as_ref().and_then(|a| a.street).or_else(|| p.contacts.iter()
                    .min_by(|a, b| a.rank.cmp(&b.rank).then(b.length.total_cmp(&a.length))).map(|c| c.street));
                // A loop link stays while ordinary lots line it (cutting such links thins
                // grids and makes the bridge stage re-route its approaches); a reserved
                // compound lines only its own door street.
                let compound = p.access.as_ref().is_some_and(|a| a.kind == "reserved");
                for c in &p.contacts {
                    if (!compound || door == Some(c.street)) && let Some(d) = sides.get_mut(c.street) { d.push([c.a, c.b]); }
                    if door == Some(c.street) && let Some(d) = doors.get_mut(c.street) { d.push([c.a, c.b]); }
                }
            }
            // A street entering the water is the bridge stage's to settle: cutting
            // it into pieces multiplies the crossings that stage then re-routes.
            for (i, s) in layout.streets.iter().enumerate() {
                if s.path.windows(2).any(|w| !super::routing::water_intervals(surface, w[0], w[1]).is_empty()) {
                    doors[i].extend(s.path.windows(2).map(|w| [w[0], w[1]]));
                    sides[i].extend(s.path.windows(2).map(|w| [w[0], w[1]]));
                }
            }
            if doors.iter().any(|d| !d.is_empty()) {
                let open: Vec<_> = layout.blocks.iter().map(|b| b.kind == "reserve").collect();
                let ways = layout.streets.clone();
                prune_with(layout,&open,&LotFrontageIndex::new(),Some((&doors,&sides)),roads);
                return_corridors(layout, &ways);
            }
            laps.lap("prune");
            if profiled() { eprintln!("  tail.trim.finish.pass: n={} (doors) frontage {before:.0} -> {:.0} m", pass + 1, frontage_length(layout)); }
            return;
        }
        // The lots whose building request would show a silhouette, without
        // generating the requests (a failing request leaves the streets as they are).
        // They are previewed lazily: a street needs one occupied lot in reach.
        // Every site is previewed up front, in parallel: the same answers as
        // the lazy per-lot `SitePreviews`, failing exactly when it would.
        let previewed = super::building_sites::previewed_parcels(&index,seed,layouts,parts,None);
        laps.lap("previews");
        let Ok(shown) = previewed else { return };
        let shown: HashSet<&str> = shown.iter().map(String::as_str).collect();
        let by_id: HashMap<&str, &super::Parcel> = part.parcels.iter().map(|p| (p.id.as_str(), p)).collect();
        let explicit: HashSet<&str> = part.programme.iter().flat_map(|p|&p.allocations).filter(|a|a.role != "open.garden"
                && matches!(a.function.as_str(),"market"|"common")
                && by_id.get(a.parcel_id.as_str()).is_some_and(|p| street_use(p,&a.role,layout,&walls)))
                .map(|a|a.parcel_id.as_str()).collect();
        let active = |id: &str| explicit.contains(id) || shown.contains(id);
        let memo: Vec<std::cell::OnceCell<bool>> = part.parcels.iter().map(|_| std::cell::OnceCell::new()).collect();
        let lot = |i: usize| *memo[i].get_or_init(|| {
            let p = &part.parcels[i];
            active(p.id.as_str())
                || urban(p,layout,&walls) && p.access.as_ref().is_some_and(|a|a.kind == "attached")
                    && p.parent_ids.iter().any(|id|active(id.as_str()))
        });
        if dry {
            // Refinement may exhaust its budget with newly exposed empty ends.
            // Ordinary land uses the occupied lot outlines, as the main trim
            // does; door-only pruning would change its frontage/cadastre policy.
            let occupied: Vec<_> = part.parcels.iter().enumerate().filter(|(i, _)| lot(*i))
                .map(|(_, p)| p.shape.clone()).collect();
            let open: Vec<_> = layout.blocks.iter().map(|b| b.kind == "reserve").collect();
            let reserved = super::network::reserved_streets(layout);
            let ways = layout.streets.clone();
            prune(layout, &open, &occupied);
            return_corridors(layout, &ways);
            super::network::remap_reservations(layout, &reserved);
            laps.lap("prune");
            if profiled() { eprintln!("  tail.trim.finish.pass: n={} (dry) frontage {before:.0} -> {:.0} m", pass + 1, frontage_length(layout)); }
            return;
        }
        // Outline points of every parcel; a point counts when its lot does.
        let mut hash: HashMap<(i64, i64), Vec<(Point, usize)>> = HashMap::new();
        let mut points = vec![];
        for (i, p) in part.parcels.iter().enumerate() {
            points.clear();
            outline_points(&p.shape, &mut points);
            for &q in &points {
                hash.entry(cell(q)).or_default().push((q, i));
            }
        }
        let touches = |a: Point, b: Point, reach: f64| {
            let (x0, y0) = cell(Point { x: a.x.min(b.x) - reach, y: a.y.min(b.y) - reach });
            let (x1, y1) = cell(Point { x: a.x.max(b.x) + reach, y: a.y.max(b.y) + reach });
            (x0..=x1).any(|cx| (y0..=y1).any(|cy| hash.get(&(cx, cy))
                .is_some_and(|v| v.iter().any(|&(q, i)| g::distance(q, a, b).0 <= reach && lot(i)))))
        };
        let empty: Vec<bool> = layout.streets.iter().map(|s| frontage_road(&s.role) && {
            let reach = s.widths.iter().copied().fold(0.,f64::max)*0.5+3.5;
            !s.path.windows(2).any(|w|touches(w[0],w[1],reach))
        }).collect();
        let changed = empty.iter().any(|&e| e);
        let downgraded = empty.iter().filter(|&&e| e).count();
        for (s, e) in layout.streets.iter_mut().zip(empty) {
            if e { super::network::downgrade_path(s); }
        }
        laps.lap("downgrade");
        if profiled() { eprintln!("  tail.trim.finish.pass: n={} downgraded={downgraded} streets, frontage {before:.0} -> {:.0} m", pass + 1, frontage_length(layout)); }
        if !changed { break; }
    }
}

/// The footprint outline follows the built land: the allocated land within reach of a block that
/// is not open ground.
pub(super) fn footprint(layout: &mut Layout) {
    let reserved: HashSet<usize> = layout.programme.iter().flat_map(|p| &p.reservations).map(|r| r.block).collect();
    let commons: HashSet<usize> = layout
        .programme
        .iter()
        .flat_map(|p| p.reservations.iter().filter(|r| p.demands.iter().any(|d| d.id == r.demand_id && d.role.starts_with("open."))))
        .map(|r| r.block)
        .collect();
    let open: Vec<&Shape> = layout
        .blocks
        .iter()
        .enumerate()
        .filter(|(i, b)| (b.kind == "reserve" && !reserved.contains(i)) || commons.contains(i))
        .map(|(_, b)| &b.shape)
        .collect();
    let built: Vec<Shape> = layout
        .blocks
        .iter()
        .enumerate()
        .filter(|(i, b)| (b.kind != "reserve" || reserved.contains(i)) && !commons.contains(i))
        .map(|(_, b)| b.shape.clone())
        .collect();
    if open.is_empty() || built.is_empty() {
        return;
    }
    let Some(s) = layout.structure.as_mut() else { return };
    use geo::Buffer;
    let mut laps = super::profile::Lap::new("tail.trim.footprint");
    let reach = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        g::shapes(geo::MultiPolygon(built.iter().map(g::polygon).collect::<Vec<_>>()).buffer(12.0))
    }))
    .unwrap_or_default();
    laps.lap("buffer");
    if profiled() {
        eprintln!("  tail.trim.footprint.sizes: built={} reach={} ({} v) allocated={} ({} v) phases={} quarters={}", built.len(), reach.len(),
            reach.iter().map(|r| r.outer.len() + r.holes.iter().map(Vec::len).sum::<usize>()).sum::<usize>(), s.allocated.len(),
            s.allocated.iter().map(|r| r.outer.len() + r.holes.iter().map(Vec::len).sum::<usize>()).sum::<usize>(),
            layout.phases.iter().map(|p| p.shapes.len()).sum::<usize>(), layout.quarters.len());
    }
    if reach.is_empty() {
        return;
    }
    // Every allocated piece against every reach piece, in that order. A pair whose
    // boxes do not meet has no common ground, so its overlay is skipped; the pieces
    // are independent and run in parallel, joined in input order.
    let reach_boxes: Vec<_> = reach.iter().map(g::bbox).collect();
    let kept: Vec<Shape> = super::par::map(&s.allocated, |_, a| {
        let ab = g::bbox(a);
        let mut out = vec![];
        for (r, &rb) in reach.iter().zip(&reach_boxes) {
            if g::boxes_meet(ab, rb) {
                out.extend(g::intersection(a, r));
            }
        }
        out
    }).into_iter().flatten().collect();
    laps.lap("allocated-x-reach");
    if kept.is_empty() {
        return;
    }
    s.allocated = g::union(&kept);
    laps.lap("union");
    s.metrics.allocated_area = s.allocated.iter().map(g::area).sum();
    s.metrics.components = s.allocated.len();
    if layout.config.as_ref().is_some_and(|c| c.hide_unused_quarters) {
        // Each phase shape and quarter is clipped against the allocated land: shapes
        // wholly inside or outside it are decided against the one allocated piece that can hold them (`Region`),
        // the others are independent and clipped in parallel, kept in input order.
        let kept = g::Region::new(s.allocated.clone());
        for phase in &mut layout.phases {
            phase.shapes = super::par::map(&phase.shapes, |_, p| kept.clip_whole(p)).into_iter().flatten().collect();
        }
        laps.lap("phases");
        // Unused quarters retain their indices for edits and parcel provenance.
        // Their outlines are display data after the final allocation.
        let outlines = super::par::map(&layout.quarters, |_, q| {
            kept.clip_whole(&q.shape).into_iter().max_by(|a,b|g::area(a).total_cmp(&g::area(b)))
                .unwrap_or(Shape {outer:vec![],holes:vec![]})
        });
        for (q, shape) in layout.quarters.iter_mut().zip(outlines) {
            q.shape = shape;
        }
        laps.lap("quarters");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use crate::urban::ParcelConfig;

    const FRINGE_CASES: &[(&str, u32)] = &[
        ("al-andalus",500),("barbarian",500),("mississippian",500),("oasis-caravan",500),
        ("merfolk-tidal",500),("persian",500),("goblin-warren",500),("ksar-oasis",500),("roman-core",500),
        ("khmer",10000),("maya",10000),("norse-ringfort",10000),("great-zimbabwe",10000),
        ("ethiopian-highland",10000),("barbarian-celtic",10000),("dwarven",10000),
    ];

    fn audited(culture: &str, population: u32, river: bool) -> (Layout, super::super::Partition, Vec<serde_json::Value>) {
        let n = 128;
        let height = vec![10.;n*n];
        let mut water = vec![0;n*n];
        if river { for y in 0..n { for x in n/2..n/2+2 { water[y*n+x] = 3; } } }
        let level = vec![10.;n*n];
        let surface = Surface { geometry:None, width:6000., n, height:&height, water:&water, interpolation: Default::default(),};
        let site = super::super::Site { key:"fill3".into(),name:String::new(),population,culture:culture.into(),center:Point{x:if river {2800.} else {3000.},y:3000.},radius:150., neighbours: Vec::new() };
        let cfg: LayoutConfig = serde_json::from_str(include_str!("fixtures/small-layout-config.json")).unwrap();
        let roads = if river { vec![Street { path:vec![Point{x:0.,y:3000.},Point{x:6000.,y:3000.}],widths:vec![8.;2],rank:1,role:"regional".into() }] } else { vec![] };
        let l = super::super::generate_quarters("fill3", &[site], &cfg, surface, &roads).unwrap().remove(0);
        let part = super::super::generate_parcels("fill3", std::slice::from_ref(&l), &ParcelConfig::default()).unwrap().remove(0);
        let requests = super::super::building_sites::requests("fill3",std::slice::from_ref(&l),std::slice::from_ref(&part),surface,&level,None).unwrap();
        if let Ok(dir) = std::env::var("FILL3_OUT") {
            std::fs::create_dir_all(&dir).unwrap();
            let previews: Vec<_> = requests.iter().map(|r|json!({"parcel_id":r["parcel_id"],"preview":r["preview"]})).collect();
            std::fs::write(std::path::Path::new(&dir).join(format!("{culture}-{population}-{}.json",if river {"river"} else {"flat"})),serde_json::to_vec(&json!({"layout":l,"partition":part,"requests":previews})).unwrap()).unwrap();
        }
        (l,part,requests)
    }

    /// A town on a flat 5 km map, V2 default layout options: a regional
    /// crossroads, and with `river` a 40 m river east of the centre that the
    /// east-west road crosses.
    fn town(culture: &str, population: u32, river: bool, hide: bool) -> (Layout, super::super::Partition, Vec<serde_json::Value>) {
        town_on(&format!("earth-roof-{culture}"), culture, population, river, hide, 0.0)
    }
    /// `hills`: amplitude in metres of a smooth 1.2 km relief (0: flat).
    fn town_on(seed: &str, culture: &str, population: u32, river: bool, hide: bool, hills: f32) -> (Layout, super::super::Partition, Vec<serde_json::Value>) {
        let n = 256;
        let height: Vec<f32> = (0..n*n).map(|i| { let (x,y) = ((i%n) as f32*5000./n as f32,(i/n) as f32*5000./n as f32);
            10.+hills*(1.+(x/190.).sin()*(y/230.).cos()) }).collect();
        let mut water = vec![0;n*n];
        if river { for y in 0..n { for x in 136..138 { water[y*n+x] = 3; } } }
        let level = vec![10.;n*n];
        let surface = Surface { geometry:None, width:5000., n, height:&height, water:&water, interpolation: Default::default(),};
        let site = super::super::Site { key:"town".into(),name:String::new(),population,culture:culture.into(),center:Point{x:2500.,y:2500.},radius:150., neighbours: Vec::new() };
        let mut cfg: LayoutConfig = serde_json::from_str(include_str!("fixtures/small-layout-config.json")).unwrap();
        cfg.hide_unused_quarters = hide;
        let road = |a: (f64,f64), b: (f64,f64)| Street { path:vec![Point{x:a.0,y:a.1},Point{x:b.0,y:b.1}],widths:vec![8.;2],rank:1,role:"regional".into() };
        let roads = vec![road((0.,2500.),(5000.,2500.)), road((2500.,0.),(2500.,5000.))];
        let l = super::super::generate_quarters(seed, &[site], &cfg, surface, &roads).unwrap();
        let parts = super::super::generate_parcels(seed, &l, &ParcelConfig::default()).unwrap();
        // V2 reapplies the programme after the cadastre.
        let parts = programme::reallocate(&l, &parts).unwrap();
        let requests = super::super::building_sites::requests(seed,&l,&parts,surface,&level,None).unwrap();
        (l.into_iter().next().unwrap(),parts.into_iter().next().unwrap(),requests)
    }

    /// Blocks of the town plan (inside a wall, or core and middle ground)
    /// left without any building: (count, their area, plan blocks, plan area).
    fn bare_plan_blocks(l: &Layout, part: &super::super::Partition, requests: &[serde_json::Value]) -> (usize, f64, usize, f64) {
        let used: HashSet<_> = requests.iter().filter(|r|r["preview"].as_array().is_some_and(|p|!p.is_empty())).filter_map(|r|r["parcel_id"].as_str()).collect();
        let mut built = vec![false; l.blocks.len()];
        for p in part.parcels.iter().filter(|p| used.contains(p.id.as_str())) { if let Some(b) = built.get_mut(p.block) { *b = true; } }
        let rings = walls(l);
        let plan = |b: &super::super::Block| b.kind == "block" && (matches!(b.zone.as_str(),"core"|"middle")
            || rings.iter().any(|r| r.contains(g::interior_point(&b.shape))));
        let all: Vec<_> = l.blocks.iter().enumerate().filter(|(_, b)| plan(b)).collect();
        let bare: Vec<_> = all.iter().filter(|(i, _)| !built[*i]).collect();
        (bare.len(), bare.iter().map(|(_, b)| g::area(&b.shape)).sum(), all.len(), all.iter().map(|(_, b)| g::area(&b.shape)).sum())
    }

    /// The town plan is built land (`programme::PLAN_OPEN`): a walled medina
    /// of 2 500 and two modern cities of 25 000 keep no housing block of the
    /// plan without a building, and the blocks of the plan under 10 % built
    /// (squares, a park, a souk) stay a small share of it.
    #[test]
    fn the_town_plan_keeps_no_empty_quarter() {
        for (culture, population, margin) in [("medina", 2500, 0.1), ("haussmannian", 25000, 0.05), ("global-high-rise", 25000, 0.05)] {
            let (l, part, requests) = town(culture, population, false, false);
            let (bare, bare_area, plan, _) = bare_plan_blocks(&l, &part, &requests);
            assert!(plan > 0 && bare == 0, "{culture}: {bare} of {plan} housing blocks of the plan without a building ({bare_area:.0} m2)");
            let rings = walls(&l);
            let inside: Vec<bool> = l.blocks.iter().map(|b| if rings.is_empty() { matches!(b.zone.as_str(), "core" | "middle") }
                else { rings.iter().any(|r| r.contains(g::interior_point(&b.shape))) }).collect();
            let total: f64 = l.blocks.iter().zip(&inside).filter(|(_, i)| **i).map(|(b, _)| g::area(&b.shape)).sum();
            assert!(total > 0.0, "{culture}: no plan");
            let block_of: HashMap<&str, usize> = part.parcels.iter().map(|p| (p.id.as_str(), p.block)).collect();
            let mut cover = vec![0.0; l.blocks.len()];
            for r in &requests {
                if let Some(&b) = r["parcel_id"].as_str().and_then(|id| block_of.get(id)) {
                    cover[b] += r["preview"].as_array().map_or(0.0, |p| p.iter()
                        .map(|v| serde_json::from_value::<Shape>(v.clone()).map_or(0.0, |s| g::area(&s))).sum::<f64>());
                }
            }
            let open: f64 = l.blocks.iter().enumerate().filter(|(i, b)| inside[*i] && cover[*i] < 0.1 * g::area(&b.shape)).map(|(_, b)| g::area(&b.shape)).sum();
            println!("PLAN {culture} {population}: open blocks {open:.0} m2 of {total:.0} m2 ({:.1} %)", 100.0 * open / total);
            assert!(open <= margin * total, "{culture}: open blocks in the plan: {open:.0} m2 of {total:.0} m2");
        }
    }

    #[test]
    #[ignore]
    fn survey_empty_quarters() {
        let cultures = std::env::var("SURVEY_CULTURES").unwrap_or_else(|_| "medina,european-organic,persian".into());
        let hide = std::env::var("SURVEY_HIDE").is_ok();
        let hills: f32 = std::env::var("SURVEY_HILLS").ok().and_then(|v|v.parse().ok()).unwrap_or(0.0);
        let seeds = std::env::var("SURVEY_SEEDS").unwrap_or_else(|_| "earth-roof".into());
        let population: u32 = std::env::var("SURVEY_POP").ok().and_then(|v|v.parse().ok()).unwrap_or(2500);
        let rivers: &[bool] = if std::env::var("SURVEY_DRY").is_ok() { &[false] } else { &[false, true] };
        for culture in cultures.split(',') { for seed in seeds.split(',') { for &river in rivers {
            let seed = format!("{seed}-{culture}");
            let clock = std::time::Instant::now();
            let (l,part,requests) = town_on(&seed,culture,population,river,hide,hills);
            println!("\nSURVEY population {population} generated in {:.1} s",clock.elapsed().as_secs_f64());
            if let Ok(dir) = std::env::var("SURVEY_OUT") {
                std::fs::create_dir_all(&dir).unwrap();
                let previews: Vec<_> = requests.iter().map(|r|json!({"parcel_id":r["parcel_id"],"preview":r["preview"],"role":r["programme"]["role"]})).collect();
                std::fs::write(std::path::Path::new(&dir).join(format!("{seed}-{}-h{hills}.json",if river {"river"} else {"flat"})),serde_json::to_vec(&json!({"layout":l,"partition":part,"requests":previews})).unwrap()).unwrap();
            }
            let used: HashSet<_> = requests.iter().filter(|r|r["preview"].as_array().is_some_and(|p|!p.is_empty())).filter_map(|r|r["parcel_id"].as_str()).collect();
            let rings = walls(&l);
            let inside = |s: &Shape| rings.iter().any(|r| r.contains(g::interior_point(s)));
            let pr = part.programme.as_ref().unwrap();
            let roles: HashMap<&str,&str> = pr.allocations.iter().map(|a|(a.parcel_id.as_str(),a.role.as_str())).collect();
            let mut reasons = std::collections::BTreeMap::new();
            for p in &part.parcels { let e = reasons.entry((p.use_kind.as_str(),p.reason.as_str())).or_insert((0usize,0usize,0usize)); e.0 += 1; e.1 += usize::from(used.contains(p.id.as_str())); e.2 += usize::from(roles.contains_key(p.id.as_str())); }
            let wanted: f64 = pr.demands.iter().filter(|d|d.unit == "domesticUnits").map(|d|d.requested).sum();
            let housed: f64 = pr.allocations.iter().map(|a|a.households).sum();
            let m = l.structure.as_ref().map(|s| &s.metrics);
            println!("\nSURVEY {culture} seed={seed} hills={hills} river={river} hide={hide}: quarters {} blocks {} streets {} enclosures {} lots {} with building {} allocations {}",
                l.quarters.len(),l.blocks.len(),l.streets.len(),l.enclosures.len(),part.parcels.len(),used.len(),pr.allocations.len());
            println!("  households wanted {wanted:.0} housed {housed:.0} housing_capacity {:.0}; metrics {}",pr.housing_capacity,m.map(|m|serde_json::to_string(m).unwrap()).unwrap_or_default());
            println!("  mechanism {:?} family {:?}",l.structure.as_ref().map(|s|&s.mechanism),l.structure.as_ref().map(|s|&s.family));
            println!("  lots (use,reason) -> (count, built, allocated): {reasons:?}");
            println!("  warnings layout {:?}\n  warnings programme {:?}",l.warnings,pr.warnings);
            let (bare,bare_area,plan,plan_area) = bare_plan_blocks(&l,&part,&requests);
            println!("  plan blocks {plan} ({plan_area:.0} m2), without building {bare} ({bare_area:.0} m2)");
            let mut kinds = std::collections::BTreeMap::new();
            for (i,b) in l.blocks.iter().enumerate() {
                let lots: Vec<_> = part.parcels.iter().filter(|p|p.block == i).collect();
                let built = lots.iter().filter(|p|used.contains(p.id.as_str())).count();
                let e = kinds.entry((b.kind.as_str(),b.zone.as_str(),inside(&b.shape),built > 0)).or_insert((0usize,0.0f64));
                e.0 += 1; e.1 += g::area(&b.shape);
                if built == 0 && (inside(&b.shape) || matches!(b.zone.as_str(),"core"|"middle")) {
                    let mut why = std::collections::BTreeMap::new();
                    for p in &lots { *why.entry((p.use_kind.as_str(),p.reason.as_str(),roles.get(p.id.as_str()).copied().unwrap_or("-"))).or_insert(0usize) += 1; }
                    let res: Vec<_> = pr.reservations.iter().filter(|r|r.block == i).map(|r|r.demand_id.as_str()).collect();
                    println!("    bare block {i} kind {} zone {} q{} inside {} area {:.0} reservations {res:?} lots {why:?}",b.kind,b.zone,b.quarter,inside(&b.shape),g::area(&b.shape));
                }
            }
            println!("  blocks (kind,zone,inside,built) -> (count, area): {kinds:?}");
            let shape_area = |v: &serde_json::Value| serde_json::from_value::<Shape>(v.clone()).map_or(0.0, |s| g::area(&s));
            let block_of: HashMap<&str, usize> = part.parcels.iter().map(|p| (p.id.as_str(), p.block)).collect();
            let mut cover = vec![0.0; l.blocks.len()];
            for r in &requests {
                if let Some(&b) = r["parcel_id"].as_str().and_then(|id| block_of.get(id)) {
                    cover[b] += r["preview"].as_array().map_or(0.0, |p| p.iter().map(shape_area).sum::<f64>());
                }
            }
            // Every zone: the ground of the plan against the ground that holds buildings.
            let lot_area: f64 = part.parcels.iter().filter(|p| matches!(p.use_kind.as_str(),"plot"|"compound")).map(|p| g::area(&p.shape)).sum();
            let built_lot_area: f64 = part.parcels.iter().filter(|p| used.contains(p.id.as_str())).map(|p| g::area(&p.shape)).sum();
            let mut zones = std::collections::BTreeMap::new();
            for (i,b) in l.blocks.iter().enumerate() {
                let e = zones.entry((b.zone.as_str(), if b.kind == "block" { "block" } else if b.kind == "reserve" { "released" } else { "other" })).or_insert((0usize,0.0f64,0usize,0.0f64,0.0f64));
                let a = g::area(&b.shape);
                e.0 += 1; e.1 += a; e.4 += cover[i];
                if cover[i] < 0.05 * a { e.2 += 1; e.3 += a; }
            }
            println!("  all blocks {:.0} m2, footprint {:.0} m2; house lots {lot_area:.0} m2, lots with a building {built_lot_area:.0} m2",l.blocks.iter().map(|b|g::area(&b.shape)).sum::<f64>(),cover.iter().sum::<f64>());
            println!("  by (zone, kind) -> (blocks, area, blocks under 5 % built, their area, footprint): {zones:?}");
            let households: f64 = pr.allocations.iter().map(|a|a.households).sum();
            let homes = pr.allocations.iter().filter(|a|a.households > 0.0).count();
            println!("  homes {homes}, households per home {:.1}; demands {:?}",households/homes.max(1) as f64,pr.demands.iter().filter(|d|d.unit == "domesticUnits").map(|d|(d.role.as_str(),d.requested.round(),d.built_capacity.round(),d.deficit.round())).collect::<Vec<_>>());
            for r in &pr.reservations {
                let d = pr.demands.iter().find(|d| d.id == r.demand_id);
                let b = &l.blocks[r.block];
                println!("    reservation {} role {} fn {} landmark {} block {} kind {} zone {} inside {} area {:.0} target {:.0} footprint {:.0}",r.demand_id,d.map_or("?",|d|d.role.as_str()),d.map_or("?",|d|d.function.as_str()),d.is_some_and(|d|d.landmark),r.block,b.kind,b.zone,inside(&b.shape),g::area(&b.shape),d.map_or(0.0,|d|d.target_area),cover[r.block]);
            }
            let (mut plan_area, mut plan_cover, mut open_area) = (0.0, 0.0, 0.0);
            for (i,b) in l.blocks.iter().enumerate().filter(|(_,b)| inside(&b.shape)) {
                let (a, c) = (g::area(&b.shape), cover[i]);
                plan_area += a; plan_cover += c;
                if c < 0.1 * a { open_area += a; println!("    open intra-muros block {i} kind {} zone {} area {a:.0} footprint {c:.0}",b.kind,b.zone); }
            }
            println!("  intra-muros blocks {plan_area:.0} m2, building footprint {plan_cover:.0} m2 ({:.0} %), in blocks under 10 % built {open_area:.0} m2 ({:.0} %)",100.0*plan_cover/plan_area.max(1.0),100.0*open_area/plan_area.max(1.0));
            let mut bare_quarters = vec![];
            for (q,quarter) in l.quarters.iter().enumerate() {
                let blocks: Vec<_> = l.blocks.iter().enumerate().filter(|(_,b)|b.quarter == q).collect();
                let built = part.parcels.iter().any(|p|used.contains(p.id.as_str()) && l.blocks.get(p.block).is_some_and(|b|b.quarter == q));
                if !built { bare_quarters.push(format!("q{q} {} {:.0}m2 blocks {} inside {}",quarter.zone,g::area(&quarter.shape),blocks.len(),!quarter.shape.outer.is_empty() && inside(&quarter.shape))); }
            }
            println!("  quarters without building {}/{}: {bare_quarters:?}",bare_quarters.len(),l.quarters.len());
        } } }
    }

    /// A cyberpunk town of 6 000 is a low town (its height ladder) with a few
    /// landmark towers (`townPop`): no home above four storeys, no
    /// megastructure, its towers holding at most 15 % of the households, and
    /// its people housed. A village of 300 has at most one tower.
    #[test]
    fn a_small_modern_town_stays_low_with_a_few_towers() {
        let tall = |pop: u32| super::super::roles::services("cyberpunk", pop).iter()
            .filter(|n| ["housing.tower", "commerce.skyscraper", "civic.megastructure", "civic.arcology", "civic.tv-tower"].contains(&n.entry.role.as_str()))
            .map(|n| n.sites).sum::<usize>();
        assert!(tall(300) <= 1, "village towers {}", tall(300));
        assert!((1..=3).contains(&tall(6_000)), "town towers {}", tall(6_000));
        let (_, part, requests) = town_on("scale-cyberpunk", "cyberpunk", 6_000, false, false, 0.0);
        let pr = part.programme.as_ref().unwrap();
        let top = requests.iter().filter(|r| r["programme"]["role"].as_str().is_some_and(|s| s.starts_with("dwelling")))
            .filter_map(|r| r["programme"]["massing"].as_array()).flat_map(|a| a.iter().filter_map(|p| p["floors"].as_u64())).max().unwrap_or(0);
        assert!((1..=4).contains(&top), "homes of {top} storeys");
        assert!(!pr.allocations.iter().any(|a| ["civic.megastructure", "civic.arcology"].iter().any(|r| a.role.starts_with(r))));
        let towers: Vec<_> = pr.allocations.iter().filter(|a| a.role.starts_with("housing.tower")).collect();
        assert!(!towers.is_empty(), "no tower in a cyberpunk town of 6 000");
        let households = pr.allocations.iter().map(|a| a.households).sum::<f64>();
        let in_towers = towers.iter().map(|a| a.households).sum::<f64>();
        println!("CYBERPUNK 6000: {} tower lots, {in_towers:.0} of {households:.0} households in towers", towers.len());
        assert!(in_towers <= 0.15 * households, "{in_towers:.0} of {households:.0} households in towers");
        let asked: f64 = pr.demands.iter().filter(|d| d.unit == "domesticUnits").map(|d| d.requested).sum();
        assert!(households >= asked.floor(), "{households:.0} households for {asked:.0} asked");
    }

    /// Height and density of the modern styles by population (`SCALE_CULTURES`,
    /// `SCALE_POPS`): inhabitants housed, lots built, block coverage, street
    /// land, storeys, tall singular buildings, street length along no built lot.
    #[test]
    #[ignore]
    fn survey_modern_scale() {
        let cultures = std::env::var("SCALE_CULTURES").unwrap_or_else(|_| "cyberpunk,global-high-rise,chinese-megacity,soviet-socialist,haussmannian".into());
        let pops = std::env::var("SCALE_POPS").unwrap_or_else(|_| "10000,25000,50000,100000".into());
        println!("SCALE | culture | pop | housed/target | built lots/lots | block coverage | street land | storeys p50/p90/max | lots >= 9 storeys | towers+slabs / mega+arco / sky+tv | dead street m (of m)");
        for culture in cultures.split(',') { for pop in pops.split(',').filter_map(|p| p.parse::<u32>().ok()) {
            let clock = std::time::Instant::now();
            let hills: f32 = std::env::var("SCALE_HILLS").ok().and_then(|v| v.parse().ok()).unwrap_or(0.0);
            let (l, part, requests) = town_on(&format!("scale-{culture}"), culture, pop, false, false, hills);
            let pr = part.programme.as_ref().unwrap();
            let used: HashSet<&str> = requests.iter().filter(|r| r["preview"].as_array().is_some_and(|p| !p.is_empty())).filter_map(|r| r["parcel_id"].as_str()).collect();
            let size = super::super::roles::occupancy(culture).household_size;
            let housed: f64 = pr.allocations.iter().map(|a| a.households).sum::<f64>() * size;
            let wanted: f64 = pr.demands.iter().filter(|d| d.unit == "domesticUnits").map(|d| d.requested).sum::<f64>() * size;
            println!("SCALE-DETAIL {culture} {pop}: dwelling demand {wanted:.0} inhabitants; warnings {:?}", pr.warnings.iter().filter(|w| w.contains("opulation")).collect::<Vec<_>>());
            let lots: Vec<_> = part.parcels.iter().collect();
            let built = lots.iter().filter(|p| used.contains(p.id.as_str())).count();
            let shape_area = |v: &serde_json::Value| serde_json::from_value::<Shape>(v.clone()).map_or(0.0, |s| g::area(&s));
            let footprint: f64 = requests.iter().map(|r| r["preview"].as_array().map_or(0.0, |p| p.iter().map(shape_area).sum::<f64>())).sum();
            let blocks: f64 = l.blocks.iter().filter(|b| b.kind == "block").map(|b| g::area(&b.shape)).sum();
            let len = |s: &Street| s.path.windows(2).map(|w| (w[1].x - w[0].x).hypot(w[1].y - w[0].y)).sum::<f64>();
            let width = |s: &Street| s.widths.iter().sum::<f64>() / s.widths.len().max(1) as f64;
            let streets: f64 = l.streets.iter().map(|s| len(s) * width(s)).sum();
            let mut floors: Vec<u64> = requests.iter().filter(|r| r["preview"].as_array().is_some_and(|p| !p.is_empty())).filter_map(|r| {
                let m = &r["programme"]["massing"];
                m.as_array().map_or_else(|| m["floors"].as_u64(), |a| a.iter().filter_map(|p| p["floors"].as_u64()).max())
            }).collect();
            floors.sort_unstable();
            let q = |f: f64| floors.get(((floors.len() as f64 - 1.0) * f).round().max(0.0) as usize).copied().unwrap_or(0);
            let tall = floors.iter().filter(|&&f| f >= 9).count();
            let count = |roles: &[&str]| pr.allocations.iter().filter(|a| roles.iter().any(|r| a.role.starts_with(r))).count();
            // Street length (local streets) with no built lot within reach on either side.
            let cell = 60.0;
            let mut grid: HashMap<(i64, i64), Vec<&Shape>> = HashMap::new();
            for p in part.parcels.iter().filter(|p| used.contains(p.id.as_str())) {
                let (mut x0, mut y0, mut x1, mut y1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
                for v in &p.shape.outer { x0 = x0.min(v.x); y0 = y0.min(v.y); x1 = x1.max(v.x); y1 = y1.max(v.y); }
                for cx in (x0 / cell).floor() as i64..=(x1 / cell).floor() as i64 { for cy in (y0 / cell).floor() as i64..=(y1 / cell).floor() as i64 {
                    grid.entry((cx, cy)).or_default().push(&p.shape);
                } }
            }
            let near = |at: Point, reach: f64| {
                let (cx, cy) = ((at.x / cell).floor() as i64, (at.y / cell).floor() as i64);
                (cx - 1..=cx + 1).any(|x| (cy - 1..=cy + 1).any(|y| grid.get(&(x, y)).is_some_and(|v| v.iter().any(|s|
                    g::contains(s, at) || s.outer.iter().zip(s.outer.iter().cycle().skip(1)).any(|(a, b)| g::distance(at, *a, *b).0 <= reach)))))
            };
            let (mut dead, mut local) = (0.0, 0.0);
            for s in l.streets.iter().filter(|s| s.role != "regional") {
                let reach = width(s) * 0.5 + 6.0;
                for w in s.path.windows(2) {
                    let d = (w[1].x - w[0].x).hypot(w[1].y - w[0].y);
                    let n = (d / 10.0).ceil().max(1.0) as usize;
                    for i in 0..n {
                        let t = (i as f64 + 0.5) / n as f64;
                        let at = Point { x: w[0].x + t * (w[1].x - w[0].x), y: w[0].y + t * (w[1].y - w[0].y) };
                        local += d / n as f64;
                        if !near(at, reach) { dead += d / n as f64; }
                    }
                }
            }
            println!("SCALE | {culture} | {pop} | {housed:.0}/{pop} | {built}/{} | {:.0} % | {:.0} % | {}/{}/{} | {tall} | {} / {} / {} | {dead:.0} ({local:.0}) | {:.1} s",
                lots.len(), 100.0 * footprint / blocks.max(1.0), 100.0 * streets / (streets + blocks).max(1.0), q(0.5), q(0.9), q(1.0),
                count(&["housing.tower", "housing.slab"]), count(&["civic.megastructure", "civic.arcology"]), count(&["commerce.skyscraper", "civic.tv-tower"]),
                clock.elapsed().as_secs_f64());
        } }
    }

    #[test]
    #[ignore]
    fn survey_fringe() {
        for &(culture,population) in FRINGE_CASES {
            let (l,part,requests) = audited(culture,population,false);
            let mut counts = std::collections::BTreeMap::new();
            for p in &part.parcels { *counts.entry((&p.use_kind,&p.reason)).or_insert(0) += 1; }
            let built = requests.iter().filter(|r|r["preview"].as_array().is_some_and(|p|!p.is_empty())).count();
            println!("FRINGE {culture} {population}: silhouettes {built}/{} lots {counts:?}",part.parcels.len());
            if let Ok(dir) = std::env::var("FILL3_OUT") {
                std::fs::create_dir_all(&dir).unwrap();
                let previews: Vec<_> = requests.iter().map(|r|json!({"parcel_id":r["parcel_id"],"preview":r["preview"]})).collect();
                std::fs::write(std::path::Path::new(&dir).join(format!("{culture}-{population}.json")),serde_json::to_vec(&json!({"layout":l,"partition":part,"requests":previews})).unwrap()).unwrap();
            }
        }
    }

    #[test]
    fn fringe_rows_are_occupied_and_empty_connections_are_paths() {
        let mut failures = vec![];
        for (culture,population,river) in FRINGE_CASES.iter().map(|&(c,p)|(c,p,false)).chain(
            ["khmer","maya","norse-ringfort","great-zimbabwe"].map(|c|(c,10000,true))) {
            let (l,part,requests) = audited(culture,population,river);
            let pr = part.programme.as_ref().unwrap();
            let used: HashSet<_> = requests.iter().filter(|r|r["preview"].as_array().is_some_and(|p|!p.is_empty())).filter_map(|r|r["parcel_id"].as_str()).collect();
            let rings: Vec<_> = l.enclosures.iter().map(|e|Shape{outer:e.path.clone(),holes:vec![]}).collect();
            let enclosed = |p: &super::super::Parcel| rings.iter().any(|r|g::contains(r,g::interior_point(&p.shape)));
            let explicit_open = |p: &super::super::Parcel| pr.allocations.iter().any(|a|a.parcel_id == p.id && a.role != "open.garden" && (a.role.starts_with("open.") || matches!(a.function.as_str(),"common"|"market")));
            let rows: Vec<_> = part.parcels.iter().filter(|p| !enclosed(p) && p.family != "reserve"
                && matches!(p.use_kind.as_str(),"plot"|"compound"|"residual"|"garden")
                && p.access.as_ref().is_some_and(|a| a.street.is_some() && a.kind != "attached") && !explicit_open(p)).collect();
            let bare: Vec<_> = rows.iter().filter(|p| !used.contains(p.id.as_str())).collect();
            if bare.len() as f64 > rows.len() as f64 * 0.05 { failures.push(format!("{culture} river={river}: bare fringe {}/{} {:?}",bare.len(),rows.len(),bare.iter().map(|p|(&p.use_kind,&p.reason)).collect::<Vec<_>>())); }
            let indoor: Vec<_> = part.parcels.iter().filter(|p| enclosed(p) && matches!(p.use_kind.as_str(),"plot"|"compound"|"residual") && !used.contains(p.id.as_str()) && !explicit_open(p)).collect();
            if !indoor.is_empty() { failures.push(format!("{culture} river={river}: {} vacant intra-muros lots {:?}",indoor.len(),indoor.iter().map(|p|(&p.use_kind,&p.family,&p.reason,g::area(&p.shape).round(),g::interior_point(&p.shape),p.access.as_ref().map(|a|&a.kind))).collect::<Vec<_>>())); }
            let mut points = vec![];
            for p in part.parcels.iter().filter(|p| used.contains(p.id.as_str()) || explicit_open(p)
                || (enclosed(p) || matches!(l.blocks[p.block].zone.as_str(),"core"|"middle"))
                    && p.access.as_ref().is_some_and(|a|a.kind == "attached") && p.parent_ids.iter().any(|id|used.contains(id.as_str()))) {
                outline_points(&p.shape,&mut points);
            }
            let empty: Vec<_> = l.streets.iter().filter(|s| frontage_road(&s.role) && !s.path.windows(2).any(|w|
                points.iter().any(|&p|g::distance(p,w[0],w[1]).0 <= s.widths.iter().copied().fold(0.,f64::max)*0.5+3.5))).collect();
            if !empty.is_empty() { failures.push(format!("{culture} river={river}: empty streets {:?}",empty.iter().map(|s|(&s.role,s.path.len())).collect::<Vec<_>>())); }
            assert!(l.streets.iter().filter(|s|s.role == "track").all(|s|s.rank == 4 && s.widths.iter().all(|&w|w <= 2.)));
            assert!(part.parcels.iter().flat_map(|p|&p.contacts).all(|c|l.streets[c.street].role != "track" || l.streets[c.street].rank < 4));
            assert!(!part.parcels.iter().any(|p|p.reason == "edge-enclosure"));
            let wanted: f64 = pr.demands.iter().filter(|d|d.unit == "domesticUnits").map(|d|d.requested).sum();
            assert!(pr.allocations.iter().map(|a|a.households).sum::<f64>() <= (wanted*1.3).floor().max(wanted.ceil()),"{culture}: population cap");
            println!("FILL3 {culture} {population} river={river}: {} silhouettes; fringe vacant {}/{}; empty streets {}",used.len(),bare.len(),rows.len(),empty.len());
        }
        assert!(failures.is_empty(),"{}",failures.join("\n"));
    }

    /// `trim::finish` reads the previewed lots without generating the requests.
    #[test]
    fn previewed_parcels_are_the_requests_with_a_preview() {
        for (culture, population, river) in [("roman-core",500,false),("persian",500,false),("khmer",10000,true),("maya",10000,true)] {
            let (l, part, requests) = audited(culture, population, river);
            let index = super::super::building_sites::BuildingSiteIndex::prepare(std::slice::from_ref(&l), std::slice::from_ref(&part), &[0]).unwrap();
            let fast = super::super::building_sites::previewed_parcels(&index, "fill3", std::slice::from_ref(&l), std::slice::from_ref(&part), None).unwrap();
            let slow: Vec<String> = requests.iter().filter(|r| r["preview"].as_array().is_some_and(|p| !p.is_empty()))
                .filter_map(|r| r["parcel_id"].as_str().map(str::to_owned)).collect();
            println!("{culture}: {} previews of {} requests", slow.len(), requests.len());
            assert_eq!(fast, slow, "{culture}");
            // The lazy form used by `finish` answers the same, lot by lot.
            let lazy = super::super::building_sites::SitePreviews::new(&index, "fill3", std::slice::from_ref(&l), std::slice::from_ref(&part)).unwrap();
            for p in &part.parcels {
                assert_eq!(lazy.previewed(&p.id), fast.contains(&p.id), "{culture}: {}", p.id);
            }
        }
    }

    fn layout(streets: serde_json::Value) -> Layout {
        serde_json::from_value(json!({"key":"trim", "culture":"european-organic",
            "center":{"x":0.,"y":0.},"quarters":[],"blocks":[],"streets":streets,"warnings":[]})).unwrap()
    }

    #[test]
    fn one_unwalled_block_with_regional_roads_keeps_its_complete_layout() {
        let mut input = layout(json!([
            {"path":[{"x":110.,"y":204.},{"x":240.,"y":204.},{"x":400.,"y":204.}],"widths":[5.,8.],"rank":2,"role":"regional"},
            {"path":[{"x":390.,"y":303.},{"x":236.,"y":303.},{"x":109.,"y":303.}],"widths":[7.],"rank":2,"role":"regional"}
        ]));
        let shape = g::rectangle(150.0, 208.0, 310.0, 299.0);
        input.center = Point { x: 230.0, y: 250.0 };
        input.quarters.push(crate::urban::Quarter {
            shape: shape.clone(), phase: 0, zone: "core".into(),
        });
        input.blocks.push(crate::urban::Block {
            shape, axis: Point { x: 1.0, y: 0.0 }, kind: "block".into(),
            quarter: 0, phase: None, zone: "core".into(),
        });
        input.structure = Some(Default::default());
        input.warnings.push("existing warning".into());
        let height = vec![20.0; 32 * 32];
        let water = vec![0; height.len()];
        let surface = Surface {
            geometry: None, width: 1000.0, n: 32, height: &height, water: &water,
            interpolation: Default::default(),
        };
        let terrain = programme::BlockTerrain::new(surface);
        let config = LayoutConfig::default();

        for strict in [false, true] {
            let mut original = config.clone();
            original.street_frontage = strict;
            if strict {
                original.overrides.quarters.insert("0".into(),
                    serde_json::from_value(json!({"wealth":0.8})).unwrap());
                original.hide_unused_quarters = true;
            }
            let mut layout = input.clone();
            layout.config = Some(original.clone());
            let mut reference = layout.clone();
            let (released, lots) = run("single-trim", &mut reference, &config, &original, 1500, &terrain);
            assert_eq!(released, 0);
            let kept = first_run("single-trim", &mut layout, &config, &original, 1500, &terrain);
            assert!(kept.is_none());
            crate::urban::composition::revise_walls(&mut reference, 1500, surface, Some(&lots.built), None);
            crate::urban::composition::revise_walls(&mut layout, 1500, surface, kept.as_ref().map(|t| t.built.as_slice()), None);
            footprint(&mut reference);
            footprint(&mut layout);
            assert_eq!(serde_json::to_vec(&layout).unwrap(), serde_json::to_vec(&reference).unwrap());
        }

        // The same one-block place can still lose a thin wall strip to a
        // verge. The first trim must run once its enclosure is present.
        input.blocks[0].shape = g::rectangle(160.0, 220.0, 180.0, 221.0);
        let mut path = g::rectangle(100.0, 100.0, 350.0, 350.0).outer;
        path.push(path[0]);
        input.enclosures.push(crate::urban::Enclosure { path, ..Default::default() });
        input.streets.push(Street {
            path: vec![Point { x: 150.0, y: 220.0 }, Point { x: 190.0, y: 220.0 }],
            widths: vec![2.0], rank: 3, role: "wall-lane".into(),
        });
        let mut reference = input.clone();
        run("single-trim", &mut reference, &config, &config, 1500, &terrain);
        assert!(first_run("single-trim", &mut input, &config, &config, 1500, &terrain).is_some());
        assert_eq!(input.blocks[0].kind, "common:verge");
        assert_eq!(serde_json::to_vec(&input).unwrap(), serde_json::to_vec(&reference).unwrap());
    }

    #[test]
    fn dead_end_chains_and_empty_loops_are_pruned_back_to_occupied_frontage() {
        let mut l = layout(json!([
            {"path":[{"x":-100.,"y":0.},{"x":200.,"y":0.}],"widths":[6.,6.],"rank":1,"role":"road"},
            {"path":[{"x":0.,"y":0.},{"x":0.,"y":100.},{"x":80.,"y":100.},{"x":80.,"y":200.}],"widths":[4.],"rank":3,"role":"lane"},
            {"path":[{"x":80.,"y":100.},{"x":160.,"y":100.}],"widths":[2.],"rank":3,"role":"derb"},
            {"path":[{"x":0.,"y":60.},{"x":-50.,"y":60.},{"x":-50.,"y":110.},{"x":0.,"y":110.},{"x":0.,"y":60.}],"widths":[4.],"rank":3,"role":"lane"}
        ]));
        let road = serde_json::to_value(&l.streets[0]).unwrap();
        prune(&mut l, &[], &[g::rectangle(3., 1., 18., 20.)]);
        assert_eq!(serde_json::to_value(&l.streets[0]).unwrap(), road);
        assert!(l.streets.iter().skip(1).flat_map(|s| &s.path).all(|p| p.y <= 30.), "empty chains remain: {:?}", l.streets);
        assert!(l.streets.iter().skip(1).any(|s| s.path.iter().any(|p|p.y>=20.)), "occupied frontage lost");
    }

    /// The corridor of an alley the prune took out is one lot's ground again,
    /// not a dead strip between two walls; a kept alley keeps its own.
    #[test]
    fn the_land_of_a_pruned_alley_goes_back_to_its_block() {
        let mut l = layout(json!([
            {"path":[{"x":-100.,"y":0.},{"x":200.,"y":0.}],"widths":[6.,6.],"rank":1,"role":"road"},
            {"path":[{"x":40.,"y":0.},{"x":40.,"y":60.}],"widths":[2.6,2.6],"rank":4,"role":"private"}
        ]));
        let block = |shape: Shape| -> crate::urban::Block { serde_json::from_value(json!({"shape":shape,"quarter":0,"kind":"block","axis":{"x":1.,"y":0.},"zone":"village"})).unwrap() };
        let alley = g::rectangle(38.7, 3., 41.3, 60.);
        l.blocks = g::difference(&g::rectangle(0., 3., 80., 90.), &alley).into_iter().map(block).collect();
        let before = l.streets.clone();
        return_corridors(&mut l, &before);
        assert!((g::area(&l.blocks[0].shape) - (80. * 87. - 2.6 * 57.)).abs() < 0.1, "a standing alley keeps its land");
        l.streets.pop();
        return_corridors(&mut l, &before);
        assert_eq!(l.blocks.len(), 1);
        assert!((g::area(&l.blocks[0].shape) - 80. * 87.).abs() < 1.0, "the strip is left: {}", g::area(&l.blocks[0].shape));
    }

    #[test]
    fn pruning_a_village_keeps_the_short_link_to_an_occupied_lane() {
        let mut l = layout(json!([
            {"path":[{"x":-20.,"y":0.},{"x":0.,"y":0.},{"x":20.,"y":0.}],"widths":[4.,4.,4.],"rank":1,"role":"regional"},
            {"path":[{"x":0.,"y":0.},{"x":0.,"y":2.9},{"x":0.,"y":3.},{"x":0.,"y":12.},{"x":0.,"y":20.}],"widths":[3.],"rank":3,"role":"lane"}
        ]));
        l.config = Some(LayoutConfig { road_width_by_size: true, ..Default::default() });
        l.structure = Some(serde_json::from_value(json!({"metrics":{"plannedPopulation":200}})).unwrap());
        prune_settled(&mut l, &[], &[g::rectangle(2., 10., 8., 21.)]);
        super::super::network::polish_ends(&mut l.streets, &[], true);
        let lane = l.streets.iter().find(|s| s.role == "lane").unwrap();
        assert_eq!(lane.path[0], Point { x: 0., y: 0. });
        assert_eq!(lane.path.last().unwrap().y, 20.);
    }

    #[test]
    fn an_unbuilt_connection_between_two_built_places_is_kept() {
        let mut l = layout(json!([
            {"path":[{"x":0.,"y":0.},{"x":0.,"y":30.}],"widths":[4.],"rank":2,"role":"street"},
            {"path":[{"x":0.,"y":30.},{"x":0.,"y":150.},{"x":130.,"y":150.}],"widths":[4.],"rank":2,"role":"street"},
            {"path":[{"x":130.,"y":150.},{"x":160.,"y":150.}],"widths":[4.],"rank":2,"role":"street"}
        ]));
        prune(&mut l, &[], &[g::rectangle(3., 0., 20., 20.),g::rectangle(140., 153., 160., 170.)]);
        assert!(l.streets.iter().any(|s| s.path.iter().any(|p|p.y==150. && p.x==0.)));
        assert!(l.streets.iter().any(|s| s.path.iter().any(|p|p.x==160.)));
        assert!(l.streets.iter().any(|s| s.role == "track"));
        assert!(l.streets.iter().filter(|s|s.role == "track").all(|s|s.rank == 4 && s.widths.iter().all(|&w|w <= 2.)));
    }

    /// The empty connection becomes a 2 m path; a street end resting 3 m off
    /// its side is then no longer joined to it, and the settled prune follows
    /// that empty stub back to the occupied frontage in the same call.
    #[test]
    fn a_stub_left_on_a_narrowed_path_is_pruned_in_the_same_call() {
        let mut l = layout(json!([
            {"path":[{"x":0.,"y":0.},{"x":0.,"y":30.}],"widths":[4.],"rank":2,"role":"street"},
            {"path":[{"x":0.,"y":30.},{"x":0.,"y":150.},{"x":130.,"y":150.}],"widths":[4.],"rank":2,"role":"street"},
            {"path":[{"x":130.,"y":150.},{"x":160.,"y":150.}],"widths":[4.],"rank":2,"role":"street"},
            {"path":[{"x":3.,"y":90.},{"x":25.,"y":90.},{"x":25.,"y":130.}],"widths":[4.],"rank":2,"role":"street"}
        ]));
        prune_settled(&mut l, &[], &[g::rectangle(3., 0., 20., 20.), g::rectangle(140., 153., 160., 170.), g::rectangle(27., 95., 40., 125.)]);
        assert!(l.streets.iter().any(|s| s.role == "street" && s.path.iter().any(|p| p.x == 25. && p.y == 130.)), "occupied frontage lost: {:?}", l.streets);
        assert!(!l.streets.iter().any(|s| s.role == "street" && s.path.iter().any(|p| p.y == 90. && p.x < 24.)), "empty stub remains: {:?}", l.streets);
    }

    #[test]
    fn field_access_is_kept_as_a_path_but_empty_local_branches_go() {
        let mut l = layout(json!([
            {"path":[{"x":0.,"y":0.},{"x":100.,"y":0.}],"widths":[6.],"rank":2,"role":"outbound"},
            {"path":[{"x":50.,"y":0.},{"x":50.,"y":80.}],"widths":[4.],"rank":3,"role":"lane"}
        ]));
        prune(&mut l, &[], &[g::rectangle(0.,3.,20.,20.)]);
        assert!(l.streets.iter().all(|s|s.role != "lane"));
        assert!(l.streets.iter().any(|s|s.role == "track" && s.path.last().unwrap().x == 100.));
        assert!(l.streets.iter().filter(|s|s.role == "track").all(|s|s.widths.iter().all(|&w|w <= 2.)));
        assert!(l.streets.iter().any(|s|s.role == "outbound"));
    }

    #[test]
    fn nearby_ends_do_not_hold_each_others_empty_chains() {
        let mut l = layout(json!([
            {"path":[{"x":-100.,"y":0.},{"x":200.,"y":0.}],"widths":[6.],"rank":1,"role":"road"},
            {"path":[{"x":0.,"y":0.},{"x":0.,"y":100.}],"widths":[6.],"rank":2,"role":"street"},
            {"path":[{"x":4.2,"y":0.},{"x":4.2,"y":100.}],"widths":[4.],"rank":2,"role":"street"}
        ]));
        prune(&mut l, &[], &[g::rectangle(-20., 1., -3., 20.)]);
        assert!(l.streets.iter().skip(1).flat_map(|s|&s.path).all(|p|p.y<=30.), "mutually supported empty ends: {:?}",l.streets);
    }
    #[test]
    fn v7_strict_prune_keeps_exits_and_country_paths_and_serves_only_own_doors() {
        let streets = json!([
            {"path":[{"x":0.,"y":0.},{"x":100.,"y":0.}],"widths":[4.],"rank":3,"role":"street"},
            {"path":[{"x":100.,"y":0.},{"x":100.,"y":30.}],"widths":[2.],"rank":4,"role":"track"},
            {"path":[{"x":0.,"y":0.},{"x":0.,"y":-200.}],"widths":[2.],"rank":4,"role":"track"},
            {"path":[{"x":100.,"y":0.},{"x":300.,"y":0.}],"widths":[3.],"rank":3,"role":"outbound"},
            {"path":[{"x":50.,"y":0.},{"x":50.,"y":8.}],"widths":[3.],"rank":3,"role":"street"}
        ]);
        let mut l = layout(streets);
        l.config = Some(LayoutConfig {street_frontage:true,..Default::default()});
        l.blocks = serde_json::from_value(json!([{"shape":{"outer":[{"x":5.,"y":3.},{"x":110.,"y":3.},{"x":110.,"y":40.},{"x":5.,"y":40.}],"holes":[]},"quarter":0,"kind":"block","axis":{"x":1.,"y":0.}}])).unwrap();
        // Doors only on the first street, all along it (the stub at x=50 is within reach of them).
        let mut doors = vec![vec![]; 5];
        doors[0] = vec![[Point{x:5.,y:2.},Point{x:95.,y:2.}]];
        prune_with(&mut l, &[false], &LotFrontageIndex::new(), Some((&doors, &doors)), None);
        let has = |role: &str, f: &dyn Fn(&Point)->bool| l.streets.iter().any(|s| s.role == role && s.path.iter().any(|p| f(p)));
        assert!(has("street", &|p| p.x == 0.), "served street stays");
        assert!(!has("track", &|p| p.y == 30.), "in-town stray track goes: {:?}", l.streets);
        assert!(has("track", &|p| p.y == -200.), "a path into the open country stays");
        assert!(has("outbound", &|p| p.x == 300.), "village exits never go");
        assert!(!has("street", &|p| p.y == 8.), "a stub served only by the crossing street's doors goes");
    }

    #[test]
    fn village_streets_trim_an_exit_leading_nowhere_but_keep_one_joined_to_a_road() {
        let streets = json!([
            {"path":[{"x":0.,"y":0.},{"x":100.,"y":0.}],"widths":[4.],"rank":3,"role":"street"},
            {"path":[{"x":100.,"y":0.},{"x":300.,"y":0.}],"widths":[3.],"rank":3,"role":"outbound"},
            {"path":[{"x":0.,"y":0.},{"x":0.,"y":-150.}],"widths":[3.],"rank":3,"role":"outbound"},
            {"path":[{"x":-100.,"y":-150.},{"x":100.,"y":-150.}],"widths":[6.],"rank":0,"role":"regional"}
        ]);
        let programme = json!({"version":1,"population":500,"context":{},"cultures":[],"demands":[],"reservations":[],
            "allocations":[],"adjacency":[],"environment":[],"reconciliationPasses":0,"warnings":[]});
        let mut doors = vec![vec![]; 4];
        doors[0] = vec![[Point{x:5.,y:2.},Point{x:95.,y:2.}]];
        for (on, population) in [(true, 500), (false, 500), (true, 5000)] {
            let mut l = layout(streets.clone());
            l.config = Some(LayoutConfig { street_frontage: true, village_streets: on, ..Default::default() });
            let mut p = programme.clone();
            p["population"] = json!(population);
            l.programme = Some(serde_json::from_value(p).unwrap());
            prune_with(&mut l, &[], &LotFrontageIndex::new(), Some((&doors, &doors)), None);
            let has = |role: &str, f: &dyn Fn(&Point)->bool| l.streets.iter().any(|s| s.role == role && s.path.iter().any(|p| f(p)));
            assert!(has("street", &|p| p.x == 0.), "served street stays");
            assert!(has("outbound", &|p| p.y == -150.), "an exit joined to the road stays: {:?}", l.streets);
            assert!(has("regional", &|p| p.x == 100.));
            assert_eq!(has("outbound", &|p| p.x > 150.), !(on && population < 1000), "exit leading nowhere, on={on} pop={population}: {:?}", l.streets);
        }
    }

}
