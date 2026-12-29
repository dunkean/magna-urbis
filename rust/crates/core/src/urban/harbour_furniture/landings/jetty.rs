//! A small sea berth. Use the actual land outline, before river ribbons
//! are added to the water. A river mouth is not a second coastline.

use super::*;
use magna_urbis_geom::{boxes_meet, segment_hit};

const ROOT: f64 = 1.6;
const HALF: f64 = 1.2;
/// A hillside footpath can pass through a narrower gap than a cart track.
const WALK: f64 = 1.5;

fn nearest(p: Point, a: Point, b: Point) -> Point {
    let d = Point { x: b.x - a.x, y: b.y - a.y };
    let t = ((p.x - a.x) * d.x + (p.y - a.y) * d.y) / (d.x * d.x + d.y * d.y).max(1e-12);
    add(a, d, t.clamp(0.0, 1.0))
}

/// Keep the entire walk and working space off blocks (including their
/// fences), defensive works, and crossings. A gap at a gate stays usable.
pub(super) fn clear(layout: &Layout, a: Point, b: Point, radius: f64, corridor: &[bool], from_bridge: Option<usize>) -> bool {
    let hits = |path: &[Point], extra: f64, closed: bool| {
        let r = radius + extra;
        if path.len() < 2 || !boxes_meet(bbox(path), (a.x.min(b.x) - r, a.y.min(b.y) - r, a.x.max(b.x) + r, a.y.max(b.y) + r)) {
            return false;
        }
        let edge = |p, q| {
            segment_hit(a, b, p, q).is_some()
                || shore::segment_distance(p, a, b) < r
                || shore::segment_distance(q, a, b) < r
                || shore::segment_distance(a, p, q) < r
                || shore::segment_distance(b, p, q) < r
        };
        path.windows(2).any(|w| edge(w[0], w[1])) || closed && (edge(path[path.len() - 1], path[0]) || inside(path, a))
    };
    !layout.blocks.iter().enumerate().any(|(i, block)| !corridor.get(i).copied().unwrap_or(false) && hits(&block.shape.outer, 0.0, true))
        && !layout.enclosures.iter().any(|e| {
            hits(&e.path, e.curtain_width_m * 0.5, false)
                || e.reserve.iter().chain(e.ditch.iter().map(|d| &d.shape)).any(|s| hits(&s.outer, 0.0, true))
        })
        && !layout
            .streets
            .iter()
            .enumerate()
            .filter(|(i, s)| Some(*i) != from_bridge && matches!(s.role.as_str(), "bridge" | "causeway" | "ford"))
            .any(|(_, s)| hits(&s.path, s.widths.iter().copied().fold(0.0, f64::max) * 0.5, false))
}

/// A routed path is known before parcel division. Leave its full width and
/// the jetty foot out of future lots. Keep block indices for reservations.
fn reserve_walk(layout: &mut Layout, corridor: &[bool], path: &[Point], deck: &Shape) -> bool {
    use magna_urbis_geom::{area, difference_many, ribbon};
    let mut cuts = ribbon(path, &vec![WALK + 0.4; path.len()]);
    cuts.push(deck.clone());
    let mut changes = vec![];
    for (i, b) in layout.blocks.iter().enumerate().filter(|(i, _)| corridor[*i]) {
        let bb = bbox(&b.shape.outer);
        if !cuts.iter().any(|s| boxes_meet(bb, bbox(&s.outer))) { continue; }
        let mut pieces = difference_many(&b.shape, &cuts);
        pieces.retain(|p| area(p) >= 4.0);
        pieces.sort_by(|a, b| area(b).total_cmp(&area(a)));
        let mut pieces = pieces.into_iter();
        let Some(first) = pieces.next() else { return false };
        changes.push((i, first, pieces));
    }
    for (i, first, pieces) in changes {
        layout.blocks[i].shape = first;
        let block = layout.blocks[i].clone();
        layout.blocks.extend(pieces.map(|shape| crate::urban::Block { shape, ..block.clone() }));
    }
    true
}

/// With a routed approach search only around the path's shore end. Keep
/// the original street search for direct approaches and working quays.
pub(super) fn place(seed: &str, layout: &mut Layout, population: u32, surface: Surface<'_>, reach: f64, via: &[Point]) -> bool {
    let (Some(geo), Some(_)) = (surface.geometry, layout.structure.as_ref()) else { return false };
    let centre = via.first().copied().unwrap_or(layout.center);
    let edges = geo.coast_edges((centre.x - reach, centre.y - reach, centre.x + reach, centre.y + reach));
    if edges.is_empty() {
        return false;
    }
    let Some((class, length, beam)) = small_craft(&layout.culture) else { return false };
    let (run, count) = match population {
        0..150 => (10.0, 1),
        150..400 => (14.0, 2),
        _ => (18.0, 3),
    };
    // Sample long straight beaches too. Shorter traced segments already
    // follow the local curvature and give the exact outward normal.
    let mut banks = vec![];
    for (a, b) in edges {
        let len = dist(a, b);
        if len < 1e-6 || shore::segment_distance(centre, a, b) > reach {
            continue;
        }
        let t = Point { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
        let start = dist(a, nearest(centre, a, b));
        let lo = (start - reach).max(0.0);
        let span = (start + reach).min(len) - lo;
        let steps = (span / 5.0).ceil().max(1.0) as usize;
        for i in 0..steps {
            let bank = add(a, t, lo + (i as f64 + 0.5) * span / steps as f64);
            if dist(bank, centre) > reach {
                continue;
            }
            let n = if geo.at_sea(add(bank, left(t), 0.5)) { left(t) } else { neg(left(t)) };
            if geo.at_sea(add(bank, n, 0.5)) && [-HALF, 0.0, HALF].iter().all(|&s| !surface.wet(add(add(bank, n, -ROOT), t, s))) {
                banks.push((bank, n));
            }
        }
    }
    if banks.is_empty() {
        return false;
    }
    let mut corridor = vec![];
    if !via.is_empty() {
        corridor = layout.blocks.iter().enumerate().map(|(i, block)| {
            matches!(block.kind.as_str(), "block" | "reserve")
                && !layout.programme.iter().flat_map(|p| &p.reservations).any(|r| r.block == i)
        }).collect();
        if via.windows(2).any(|w| !geo.segment_dry(w[0], w[1]) || !clear(layout, w[0], w[1], WALK * 0.5, &corridor, None)) {
            return false;
        }
    }
    let main = if via.is_empty() { crate::urban::fortification::on_main_network(&layout.streets, &[]) } else { vec![] };
    let streets: Vec<_> = layout
        .streets
        .iter()
        .zip(main)
        .filter(|(s, linked)| *linked && !OFF_BANK.contains(&s.role.as_str()))
        .flat_map(|(s, _)| s.path.windows(2))
        .collect();
    let mut ranked = vec![];
    for &(bank, n) in banks.iter().step_by(banks.len().div_ceil(200)) {
        let foot = add(bank, n, -ROOT);
        if let Some(&start) = via.first() {
            ranked.push((dist(foot, start), bank, n, start));
            continue;
        }
        // The nearest street can be behind a parcel. Try approaches from
        // both sides as well as straight inland (within about 20 degrees).
        let mut approaches = [(f64::INFINITY, foot); 3];
        for w in &streets {
            let p = nearest(foot, w[0], w[1]);
            let d = (p.x - foot.x).powi(2) + (p.y - foot.y).powi(2);
            let along = (p.x - foot.x) * n.y - (p.y - foot.y) * n.x;
            let slot = if along * along <= d * 0.12 {
                0
            } else if along > 0.0 {
                1
            } else {
                2
            };
            if d < approaches[slot].0 {
                approaches[slot] = (d, p);
            }
        }
        for (d, p) in approaches {
            if d.is_finite() {
                ranked.push((d.sqrt() + 0.15 * dist(bank, centre), bank, n, p));
            }
        }
    }
    ranked.sort_by(|a, b| a.0.total_cmp(&b.0));
    // A skiff draws little water. Prefer a short approach to a berth
    // with 40 cm under the centre of each hull. Extend across a shoal
    // before comparing the shallower alternatives along the front.
    let mut best = None;
    let mut best_score = f64::NEG_INFINITY;
    'front: for (_, bank, n, street) in ranked {
        let foot = add(bank, n, -ROOT);
        if !clear(layout, foot, bank, HALF + 0.3, &corridor, None)
            || !clear(layout, street, foot, 0.85, &corridor, None)
            || !geo.segment_dry(street, foot)
            || !crate::urban::routing::segment_clear(surface, street, foot, FOOTPATH_GRADE)
        {
            continue;
        }
        let t = left(n);
        for d in [run, run + 5.0, run + 10.0] {
            let tip = add(bank, n, d);
            if !clear(layout, add(bank, n, 4.0), add(tip, n, beam), HALF + 1.0 + beam, &corridor, None)
                || !(1..=d as usize).all(|k| [-HALF, HALF].iter().all(|&s| geo.at_sea(add(add(bank, n, k as f64), t, s))))
            {
                break;
            }
            let mooring = add(tip, n, -0.5 * length - 0.5);
            let side = HALF + 0.6 + beam * 0.5;
            let berths = [(add(mooring, t, side), n), (add(mooring, t, -side), neg(n)), (add(tip, n, 0.6 + 0.5 * beam), t)];
            let mut boats = vec![];
            let mut depth = f64::INFINITY;
            for (p, u) in berths {
                let hull = Obb { c: p, u, hl: length * 0.5, hw: beam * 0.5 };
                if hull.samples().iter().all(|&q| geo.at_sea(q)) {
                    depth = depth.min(-surface.raw_height_at(p));
                    boats.push(hull);
                    if boats.len() == count {
                        break;
                    }
                }
            }
            if boats.is_empty() {
                continue;
            }
            let score = depth.min(0.4) + boats.len() as f64;
            if score > best_score {
                best_score = score;
                best = Some((foot, street, n, d + ROOT, boats));
                if score >= count as f64 + 0.4 {
                    break 'front;
                }
            }
        }
    }
    let Some((foot, street, n, length, boats)) = best else { return false };
    let mut builder = landing_builder(seed, surface, Stage::new(length, count), "timber");
    builder.level_at = Some(0.0);
    let deck = Obb { c: add(foot, n, length * 0.5), u: n, hl: length * 0.5, hw: HALF };
    builder.push("landing", "timber", deck.shape(), LANDING_DECK);
    for d in [ROOT, length * 0.5, length - 0.4] {
        for side in [-HALF, HALF] {
            let post = Obb { c: add(add(foot, n, d), left(n), side), u: n, hl: 0.17, hw: 0.17 };
            builder.push("post", "timber", post.shape(), LANDING_DECK - 0.1);
        }
    }
    for hull in boats {
        builder.boat("boat", class, hull);
    }
    if !via.is_empty() {
        let mut path = vec![foot];
        path.extend_from_slice(via);
        if !reserve_walk(layout, &corridor, &path, &deck.shape()) { return false; }
        layout.streets.push(Street { widths: vec![WALK; path.len()], path, rank: 4, role: "track".into() });
    } else if dist(street, foot) > 0.5 {
        layout.streets.push(Street { path: vec![street, foot], widths: vec![LEAD_WIDTH; 2], rank: 4, role: "track".into() });
    }
    let Some(structure) = layout.structure.as_mut() else { return false };
    structure.quays.extend(builder.items);
    true
}
