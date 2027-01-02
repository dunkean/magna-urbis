//! Trim and square street ends, and seat or weld them onto adjoining streets.

use super::analysis::Graph;
use super::site_options::different_level;
use super::spatial::{BoxGrid, EPS, Key, PointGrid, distance, key, lerp, segment_box};
use super::street::{CROSSINGS, private, protected, width};
use crate::urban::{Point, Shape, Street, Surface};
use std::collections::{BTreeMap, BTreeSet};

/// Invariant (square dead end): a dead-end street's land stops on the line
/// square to its last segment through its end. The round joint of the
/// vertex before a short last segment would otherwise bulge past the end
/// and bite a round notch into the block it points at.
pub(in crate::urban) fn square_ends(
    pieces: Vec<Shape>,
    path: &[Point],
    widths: &[f64],
    dead: [bool; 2],
) -> Vec<Shape> {
    use crate::urban::geometry as g;
    let n = path.len();
    if n < 3 {
        return pieces;
    }
    let reach = 2.0 * widths.iter().copied().fold(1.0, f64::max);
    let mut beyond = vec![];
    for (on, end, prev) in [
        (dead[0], path[0], path[1]),
        (dead[1], path[n - 1], path[n - 2]),
    ] {
        let l = distance(prev, end);
        if !on || l < EPS {
            continue;
        }
        let (dx, dy) = ((end.x - prev.x) / l, (end.y - prev.y) / l);
        let at = |a: f64, b: f64| Point {
            x: end.x + dx * a - dy * b,
            y: end.y + dy * a + dx * b,
        };
        beyond.push(g::normalized(Shape {
            outer: vec![
                at(0.0, -reach),
                at(reach, -reach),
                at(reach, reach),
                at(0.0, reach),
            ],
            holes: vec![],
        }));
    }
    if beyond.is_empty() {
        return pieces;
    }
    pieces
        .into_iter()
        .flat_map(|p| {
            beyond.iter().fold(vec![p], |acc, b| {
                acc.iter().flat_map(|p| g::difference(p, b)).collect()
            })
        })
        .filter(|p| g::area(p) > 1e-3)
        .collect()
}

/// Invariant (clean ends), asserted on the final network once every stage that
/// adds or trims streets (access lanes, trim, walls, regional spans) has run.
/// It only shortens or removes (the blocks are cut): a loose tail running past its last junction by no
/// more than it takes to leave that junction's widest road (half its width,
/// half its own, 1.5 m) is cut back to the junction; a spur that never leaves
/// its host road that way is removed. Protected roads, crossings, private
/// access ways and gate passages (`keep`) keep their ends. Returns whether
/// anything changed.
pub(in crate::urban) fn polish_ends(streets: &mut Vec<Street>, keep: &[Point], remnants: bool) -> bool {
    let mut changed = straighten_retraced_ends(streets) > 0;
    let keep_grid = PointGrid::new(keep.to_vec(), 4.0);
    let kept = |p: Point| keep_grid.any_within(p, 1.0);
    // Ends left loose by a removed crossing stub: what led to it goes too (`remnants`).
    let mut orphaned: BTreeSet<Key> = BTreeSet::new();
    for _ in 0..if remnants { 6 } else { 3 } {
        let graph = Graph::new(streets);
        let mut wide: std::collections::HashMap<Key, f64> = Default::default();
        for s in streets.iter() {
            for (i, &p) in s.path.iter().enumerate() {
                let w = wide.entry(key(p)).or_insert(0.0);
                *w = w.max(width(s, i));
            }
        }
        let mut pass = false;
        // A bridge approach is protected, but one left with a loose end is the
        // remnant of a deck moved to its abutments (`snap_to_abutments`).
        let fixed = |s: &Street| (protected(s) && s.role != "approach") || private(s) || CROSSINGS.contains(&s.role.as_str()) || s.path.len() < 2;
        for s in streets.iter_mut().filter(|s| !fixed(s)) {
            for last in [false, true] {
                if last {
                    s.path.reverse();
                    s.widths.reverse();
                }
                // From the loose end (index 0) to the first junction.
                if graph.degree(s.path[0]) == 1
                    && !kept(s.path[0])
                    && let Some(j) = (1..s.path.len()).find(|&i| graph.degree(s.path[i]) >= 3)
                    && j + 1 < s.path.len()
                {
                    let tail: f64 = s.path[..=j].windows(2).map(|p| distance(p[0], p[1])).sum();
                    if tail <= 0.5 * wide[&key(s.path[j])] + 0.5 * width(s, j) + 1.5 {
                        s.path.drain(..j);
                        let n = s.widths.len().min(j);
                        s.widths.drain(..n);
                        pass = true;
                    }
                }
                if last {
                    s.path.reverse();
                    s.widths.reverse();
                }
            }
        }
        let graph = Graph::new(streets);
        let before = streets.len();
        // A spur lying within another street's ribbon all along (the remnant of a
        // moved crossing beside the road) adds no access.
        let bbox = |s: &Street, pad: f64| s.path.iter().fold((f64::MAX, f64::MAX, f64::MIN, f64::MIN), |b, p|
            (b.0.min(p.x - pad), b.1.min(p.y - pad), b.2.max(p.x + pad), b.3.max(p.y + pad)));
        // The hosts' grown boxes; only those meeting the spur's box can hold it.
        let host_boxes: Vec<_> = streets.iter().map(|h| bbox(h, 15.0)).collect();
        let host_grid = BoxGrid::new(&host_boxes, 64.0);
        let shadowed = |index: usize, s: &Street| {
            let samples: Vec<(Point, f64)> = s.path.windows(2).enumerate().flat_map(|(k, w)| {
                let n = (distance(w[0], w[1]) / 2.0).ceil().max(1.0) as usize;
                (0..=n).map(move |t| (lerp(w[0], w[1], t as f64 / n as f64), k))
            }).map(|(p, k)| (p, width(s, k))).collect();
            let own = bbox(s, 0.0);
            host_grid.query(own.0, own.1, own.2, own.3).into_iter()
                .filter(|&j| j != index && !private(&streets[j]) && streets[j].path.len() >= 2).filter(|&j| {
                // The host's box must hold the whole spur (its ribbon reaches at most ~15 m).
                let b = host_boxes[j];
                b.0 <= own.0 && b.1 <= own.1 && b.2 >= own.2 && b.3 >= own.3
            }).map(|j| &streets[j]).any(|h| {
                samples.iter().all(|&(p, own)| h.path.windows(2).enumerate().any(|(k, w)| {
                    let (d, t, _) = crate::urban::geometry::distance(p, w[0], w[1]);
                    d <= 0.5 * (width(h, k) + (width(h, k + 1) - width(h, k)) * t) + 0.5 * own + 0.5
                }))
            })
        };
        // Two short streets joining the same two points: the less important goes.
        let ends = |s: &Street| { let (a, b) = (key(s.path[0]), key(s.path[s.path.len() - 1])); if a <= b { (a, b) } else { (b, a) } };
        let doubled: BTreeSet<usize> = {
            let mut by: BTreeMap<(Key, Key), Vec<usize>> = BTreeMap::new();
            for (i, s) in streets.iter().enumerate().filter(|(_, s)| s.path.len() >= 2 && key(s.path[0]) != key(s.path[s.path.len() - 1])
                && s.path.windows(2).map(|p| distance(p[0], p[1])).sum::<f64>() < 12.0) {
                by.entry(ends(s)).or_default().push(i);
            }
            by.values().filter(|v| v.len() >= 2).flat_map(|v| {
                let best = *v.iter().min_by_key(|&&i| (streets[i].rank, i)).unwrap();
                v.iter().copied().filter(move |&i| i != best).collect::<Vec<_>>()
            }).collect()
        };
        let keep: Vec<bool> = streets.iter().enumerate().map(|(index, s)| {
            if remnants && doubled.contains(&index) && !s.path.iter().any(|&p| kept(p)) {
                return false;
            }
            let n = s.path.len();
            let loose = n >= 2 && (graph.degree(s.path[0]) == 1 || graph.degree(s.path[n - 1]) == 1);
            if s.path.iter().any(|&p| kept(p)) {
                return true;
            }
            // A ford or causeway stub shorter than its width with a loose end crosses nothing.
            if remnants && matches!(s.role.as_str(), "ford" | "causeway") && loose
                && s.path.windows(2).map(|p| distance(p[0], p[1])).sum::<f64>() < width(s, 0) {
                return false;
            }
            if fixed(s) {
                return true;
            }
            // An approach whose loose end reaches no crossing (the crossing moved) leads nowhere.
            if remnants && loose && s.path.iter().any(|&p| orphaned.contains(&key(p)))
                && s.path.windows(2).map(|p| distance(p[0], p[1])).sum::<f64>() < 30.0 {
                return false;
            }
            if remnants && loose && !(graph.degree(s.path[0]) == 1 && graph.degree(s.path[n - 1]) == 1) && shadowed(index, s) {
                return false;
            }
            let length: f64 = s.path.windows(2).map(|p| distance(p[0], p[1])).sum();
            let (a, b) = (graph.degree(s.path[0]), graph.degree(s.path[n - 1]));
            let host = match (a, b) {
                (1, 1) => return length >= width(s, 0),
                (1, _) => wide.get(&key(s.path[n - 1])).copied().unwrap_or(0.0),
                (_, 1) => wide.get(&key(s.path[0])).copied().unwrap_or(0.0),
                _ => return true,
            };
            length > 0.5 * host + 0.5 * width(s, 0) + 1.5 && !(s.role == "approach" && length < 8.0)
        }).collect();
        // A removed street's ends become orphaned (only remnants follow them).
        for (index, (s, &k)) in streets.iter().zip(&keep).enumerate() {
            if !k && remnants && s.path.len() >= 2 && (matches!(s.role.as_str(), "ford" | "causeway") || doubled.contains(&index)
                || s.path.iter().any(|&p| orphaned.contains(&key(p)))) {
                orphaned.extend(s.path.iter().map(|&p| key(p)));
            }
        }
        let mut keep = keep.into_iter();
        streets.retain(|_| keep.next().unwrap_or(true));
        pass |= streets.len() != before;
        changed |= pass;
        if !pass {
            break;
        }
    }
    changed
}

/// Invariant (seated mouths): an access way (close, derb, hutong…) whose loose
/// end lies inside a street's ribbon starts on that street's axis, so the two
/// meet at a junction instead of a cap floating in the road. Only the access
/// way's own end vertex moves, within the street's land (the blocks are cut);
/// a way that then does not leave its street by its own width is removed.
/// Returns how many mouths were seated.
pub(in crate::urban) fn seat_mouths(streets: &mut Vec<Street>) -> usize {
    use crate::urban::geometry as g;
    // Ends shared only by access ways (several derbs from one root) still float.
    let public: Vec<Street> = streets.iter().filter(|s| !private(s)).cloned().collect();
    let graph = Graph::new(&public);
    let mut seated = 0;
    for i in 0..streets.len() {
        if !private(&streets[i]) || streets[i].path.len() < 2 {
            continue;
        }
        for last in [false, true] {
            let mut s = streets[i].clone();
            if last {
                s.path.reverse();
                s.widths.reverse();
            }
            let p = s.path[0];
            if graph.degree(p) != 0 {
                continue;
            }
            // The nearest street segment whose ribbon holds the end.
            // In the ribbon, or past its edge by at most half the way's width (0.75 m).
            let reach = (0.5 * width(&s, 0)).min(0.75);
            let inside = |q: Point, h: &Street, k: usize| {
                let (d, t, _) = g::distance(q, h.path[k], h.path[k + 1]);
                d <= 0.5 * (width(h, k) + (width(h, k + 1) - width(h, k)) * t) + reach
            };
            let Some((_, hi, k)) = streets.iter().enumerate()
                .filter(|&(j, h)| j != i && !private(h) && h.path.len() >= 2 && !CROSSINGS.contains(&h.role.as_str()))
                .flat_map(|(j, h)| (0..h.path.len() - 1).map(move |k| (j, h, k)))
                .filter(|&(_, h, k)| inside(p, h, k))
                .map(|(j, h, k)| (g::distance(p, h.path[k], h.path[k + 1]).0, j, k))
                .min_by(|a, b| a.0.total_cmp(&b.0))
            else {
                continue;
            };
            let h = &streets[hi];
            let (a, b) = (h.path[k], h.path[k + 1]);
            // Crossing the axis from inside the ribbon: the part past the axis goes.
            let crossing = (0..s.path.len() - 1)
                .take_while(|&j| inside(s.path[j], h, k))
                .find_map(|j| g::segment_hit(s.path[j], s.path[j + 1], a, b).map(|(_, x)| (j, x)));
            let (_, _, q) = g::distance(p, a, b);
            let inner = s.path[1];
            if let Some((j, x)) = crossing {
                if distance(x, s.path[j + 1]) < 0.05 {
                    s.path.drain(..=j);
                    s.widths.drain(..(j + 1).min(s.widths.len()));
                    s.path[0] = x;
                } else {
                    s.path.drain(..j);
                    s.widths.drain(..j.min(s.widths.len()));
                    s.path[0] = x;
                }
            } else if distance(p, q) > 1e-6 && (inner.x - q.x) * (inner.x - p.x) + (inner.y - q.y) * (inner.y - p.y) > 0.0 {
                s.path[0] = q;
            } else {
                continue;
            }
            if s.path.len() < 2 || s.path.windows(2).map(|w| distance(w[0], w[1])).sum::<f64>() < 1.0 {
                continue;
            }
            // The street takes the mouth as a vertex: a junction, not a touch.
            let mouth = s.path[0];
            if last {
                s.path.reverse();
                s.widths.reverse();
            }
            streets[i] = s;
            let h = &mut streets[hi];
            if distance(h.path[k], mouth) > 0.05 && distance(h.path[k + 1], mouth) > 0.05 && g::distance(mouth, h.path[k], h.path[k + 1]).0 < 0.05 {
                let w = 0.5 * (width(h, k) + width(h, k + 1));
                h.path.insert(k + 1, mouth);
                if h.widths.len() > k + 1 { h.widths.insert(k + 1, w); }
            }
            seated += 1;
        }
    }
    // A seated way that does not leave its street by its own width is a nub.
    streets.retain(|s| {
        if !private(s) || s.path.len() < 2 {
            return true;
        }
        let length: f64 = s.path.windows(2).map(|w| distance(w[0], w[1])).sum();
        let host = [s.path[0], s.path[s.path.len() - 1]].into_iter().filter_map(|p| public.iter()
            .flat_map(|h| (0..h.path.len().saturating_sub(1)).map(move |k| (h, k)))
            .filter(|&(h, k)| g::distance(p, h.path[k], h.path[k + 1]).0 < 0.05)
            .map(|(h, k)| width(h, k))
            .reduce(f64::max)).reduce(f64::max);
        host.is_none_or(|w| length > 0.5 * w + width(s, 0) + 0.5)
    });
    seated
}

/// Reach (m) of a gate or a place that a regional road may end at (the audit's S3 reach).
const REGIONAL_END: f64 = 25.0;

/// Invariant (regional roads lead somewhere): a regional road ends at a town
/// entrance (a gate, or the edge of the built quarters), at a place, or on
/// another regional road or the territory road (`roads`) it continues. The
/// stretch of one that runs on into the town and stops away from all of them is
/// a town street: from its last such anchor to its end it takes the role
/// `street` (its path and widths stay). Returns how many stretches changed.
pub(in crate::urban) fn stop_regional_ends(layout: &mut crate::urban::Layout, roads: &[Street]) -> usize {
    use crate::urban::geometry as g;
    let places: Vec<&Shape> = layout.blocks.iter().filter(|b| b.kind == "place" && b.shape.outer.len() >= 3).map(|b| &b.shape).collect();
    let gates: Vec<[Point; 2]> = layout.enclosures.iter().flat_map(|e| e.gates.iter().map(|&q| [q, q]).chain(e.gatehouses.iter().map(|h| h.passage))).collect();
    let quarters: Vec<&Shape> = layout.quarters.iter().filter(|q| q.shape.outer.len() >= 3).map(|q| &q.shape).collect();
    let near_ring = |s: &Shape, p: Point| s.outer.iter().zip(s.outer.iter().cycle().skip(1)).any(|(&a, &b)| g::distance(p, a, b).0 < REGIONAL_END);
    let near_path = |path: &[Point], p: Point, reach: f64| path.windows(2).any(|w| g::distance(p, w[0], w[1]).0 < reach);
    let mut changed = 0;
    let mut i = 0;
    while i < layout.streets.len() {
        if layout.streets[i].role != "regional" || layout.streets[i].path.len() < 2 {
            i += 1;
            continue;
        }
        let streets = &layout.streets;
        let anchored = |p: Point| {
            !quarters.iter().any(|q| g::contains(q, p))
                || gates.iter().any(|&[a, b]| g::distance(p, a, b).0 < REGIONAL_END)
                || places.iter().any(|s| g::contains(s, p) || near_ring(s, p))
                || streets.iter().enumerate().any(|(j, o)| j != i && o.role == "regional" && near_path(&o.path, p, 2.0))
                || roads.iter().any(|r| near_path(&r.path, p, 2.0))
        };
        let path = &streets[i].path;
        let n = path.len();
        // The first loose end (the road is turned to start there), the first anchor along the road from it, and
        // the point between that anchor and the vertex before it where the anchoring begins (bisection).
        let Some(last) = [false, true].into_iter().find(|&last| !anchored(if last { path[n - 1] } else { path[0] })) else {
            i += 1;
            continue;
        };
        let at = |k: usize| if last { path[n - 1 - k] } else { path[k] };
        let split = (1..n).find(|&k| anchored(at(k))).map(|k| {
            let (mut lo, mut hi) = (0.0, 1.0);
            for _ in 0..12 {
                let t = 0.5 * (lo + hi);
                if anchored(lerp(at(k - 1), at(k), t)) { hi = t } else { lo = t }
            }
            (k, lerp(at(k - 1), at(k), hi))
        });
        changed += 1;
        let s = &mut layout.streets[i];
        if last {
            s.path.reverse();
            s.widths.reverse();
        }
        // The regional part keeps a metre at least, else all of it is the town's.
        let split = split.filter(|&(k, x)| distance(x, s.path[k]) + s.path[k..].windows(2).map(|w| distance(w[0], w[1])).sum::<f64>() >= 1.0);
        let mut town = s.clone();
        town.role = "street".into();
        town.rank = town.rank.max(1);
        let Some((k, x)) = split else {
            if last {
                town.path.reverse();
                town.widths.reverse();
            }
            *s = town;
            continue;
        };
        let wk = width(s, k);
        town.path.truncate(k);
        town.widths.truncate(k);
        if distance(x, town.path[k - 1]) > 0.05 {
            town.path.push(x);
            town.widths.push(wk);
        }
        s.path.drain(..k);
        s.widths.drain(..k.min(s.widths.len()));
        if distance(x, s.path[0]) > 0.05 {
            s.path.insert(0, x);
            s.widths.insert(0, wk);
        }
        let mut regional = s.clone();
        for part in [&mut town, &mut regional] {
            if last {
                part.path.reverse();
                part.widths.reverse();
            }
        }
        // The town part takes `i` (a bare point goes); the regional part is checked again at the end of the list.
        if town.path.len() >= 2 {
            *s = town;
            i += 1;
        } else {
            layout.streets.remove(i);
        }
        layout.streets.push(regional);
    }
    changed
}

/// Invariant (joined ends), behind `roadEndJoins`: a loose street end whose
/// ribbon reaches another street (its axis within both half widths and 1 m)
/// is carried onto that axis, which takes the junction as a vertex. Run before
/// the blocks are cut, so they follow. Regional roads, crossings and access
/// ways keep their ends; one join per street. Returns how many ends joined.
pub(in crate::urban) fn weld_ends(streets: &mut Vec<Street>, surface: Surface<'_>,
    enclosures: &[crate::urban::Enclosure], grade: f64, extend: bool) -> usize {
    let barriers = super::curtains::Curtains::new(enclosures);
    let mut total = node_ends(streets);
    // A street moves or hosts once per round; a few rounds join the rest.
    for _ in 0..4 {
        let joined = weld_round(streets, surface, &barriers, grade, extend);
        total += joined;
        if joined == 0 {
            break;
        }
    }
    total
}
/// Street ends lying on another street's segment (a T without a shared
/// vertex): that street takes them as vertices, so the junction is one.
fn node_ends(streets: &mut [Street]) -> usize {
    use crate::urban::geometry as g;
    const CELL: f64 = 16.0;
    let cell = |p: Point| ((p.x / CELL).floor() as i64, (p.y / CELL).floor() as i64);
    let mut grid: BTreeMap<(i64, i64), Vec<(usize, usize)>> = BTreeMap::new();
    for (j, h) in streets.iter().enumerate().filter(|(_, h)| !private(h)) {
        for (k, w) in h.path.windows(2).enumerate() {
            let (a, b) = (cell(Point { x: w[0].x.min(w[1].x), y: w[0].y.min(w[1].y) }), cell(Point { x: w[0].x.max(w[1].x), y: w[0].y.max(w[1].y) }));
            for x in a.0..=b.0 { for y in a.1..=b.1 { grid.entry((x, y)).or_default().push((j, k)); } }
        }
    }
    // (host, segment, point), inserted back to front per host.
    let mut cuts: Vec<(usize, usize, Point)> = vec![];
    // The cut points already taken by each host.
    let mut taken: BTreeMap<usize, Vec<Point>> = BTreeMap::new();
    for (i, s) in streets.iter().enumerate().filter(|(_, s)| !private(s) && s.path.len() >= 2) {
        for p in [s.path[0], s.path[s.path.len() - 1]] {
            for &(j, k) in grid.get(&cell(p)).into_iter().flatten() {
                let h = &streets[j];
                if j == i || CROSSINGS.contains(&h.role.as_str()) && h.role != "wall-lane" {
                    continue;
                }
                let (a, b) = (h.path[k], h.path[k + 1]);
                if g::distance(p, a, b).0 <= 0.05 && distance(p, a) > 0.05 && distance(p, b) > 0.05
                    && !taken.get(&j).is_some_and(|v| v.iter().any(|&q| distance(q, p) <= 0.05)) {
                    cuts.push((j, k, p));
                    taken.entry(j).or_default().push(p);
                }
            }
        }
    }
    cuts.sort_by(|a, b| b.0.cmp(&a.0).then(b.1.cmp(&a.1)).then_with(|| {
        // Within one segment, farther from its start first.
        let (s, k) = (&streets[a.0], a.1);
        distance(b.2, s.path[k]).total_cmp(&distance(a.2, s.path[k]))
    }));
    for &(j, k, p) in &cuts {
        let h = &mut streets[j];
        let w = 0.5 * (width(h, k) + width(h, k + 1));
        h.path.insert(k + 1, p);
        if h.widths.len() > k + 1 { h.widths.insert(k + 1, w); }
    }
    cuts.len()
}
fn weld_round(streets: &mut [Street], surface: Surface<'_>, walls: &super::curtains::Curtains,
    grade: f64, extend: bool) -> usize {
    use crate::urban::geometry as g;
    let graph = Graph::new(streets);
    let crossing = |s: &Street| private(s) || s.path.len() < 2
        || matches!(s.role.as_str(), "bridge" | "ford" | "causeway" | "approach") || CROSSINGS.contains(&s.role.as_str());
    // (street, at its last vertex, host, host segment, junction, carried onto the axis)
    let mut joins: Vec<(usize, bool, usize, usize, Point, bool)> = vec![];
    let mut used = BTreeSet::new();
    // Host segments in (street, segment) order, by box grown by their half
    // width: an end reaches a host within that half width plus its own half
    // width and a metre, so only the boxes within that reach are tested.
    let hosts: Vec<(usize, usize)> = streets
        .iter()
        .enumerate()
        .filter(|(_, h)| !private(h) && h.path.len() >= 2 && (h.role == "wall-lane" || !CROSSINGS.contains(&h.role.as_str())))
        .flat_map(|(j, h)| (0..h.path.len() - 1).map(move |k| (j, k)))
        .collect();
    let host_grid = BoxGrid::new(
        &hosts
            .iter()
            .map(|&(j, k)| {
                let h = &streets[j];
                segment_box(h.path[k], h.path[k + 1], 0.5 * width(h, k).max(width(h, k + 1)))
            })
            .collect::<Vec<_>>(),
        32.0,
    );
    for (i, s) in streets.iter().enumerate() {
        if crossing(s) || used.contains(&i) {
            continue;
        }
        for last in [false, true] {
            let n = s.path.len();
            let (p, inner, own) = if last { (s.path[n - 1], s.path[n - 2], width(s, n - 1)) } else { (s.path[0], s.path[1], width(s, 0)) };
            if graph.degree(p) != 1 {
                continue;
            }
            // A short missing piece of a continuous public street is eligible
            // before lots are cut. A camp, private way or stairs retain their form.
            let continuation = extend && matches!(s.role.as_str(), "street"|"ring"|"radial"|"lane");
            let reach = (0.5 * own + 1.0).max(if continuation { 12.0 } else { 0.0 });
            let best = host_grid.query(p.x - reach, p.y - reach, p.x + reach, p.y + reach).into_iter()
                .map(|n| hosts[n])
                .filter(|&(j, _)| j != i && !used.contains(&j))
                .filter_map(|(j, k)| {
                    let h = &streets[j];
                    let (a, b) = (h.path[k], h.path[k + 1]);
                    let (d, t, q) = g::distance(p, a, b);
                    let half = 0.5 * (width(h, k) + (width(h, k + 1) - width(h, k)) * t);
                    if d > half + 0.5 * own + 1.0 {
                        if !continuation || d > 12. || h.role == "wall-lane" { return None; }
                        let dot = (p.x-inner.x)*(q.x-p.x)+(p.y-inner.y)*(q.y-p.y);
                        if dot < 0.97 * distance(inner,p).max(EPS) * d { return None; }
                        // Either a receiving T, or two facing ends. A parallel
                        // street beside the tip is not a continuation.
                        let tangent = ((b.x-a.x)*(q.x-p.x)+(b.y-a.y)*(q.y-p.y))
                            / (distance(a,b).max(EPS) * d);
                        if tangent.abs() > 0.6 && !(k == 0 && t <= EPS && tangent > 0.97
                            || k+2 == h.path.len() && t >= 1.-EPS && tangent < -0.97) { return None; }
                    }
                    Some((d, half, j, k, q))
                })
                .min_by(|a, b| a.0.total_cmp(&b.0));
            let Some((d, half, j, k, q)) = best else { continue };
            // Inside the host's ribbon the end is carried onto its axis; outside
            // it runs on to it, ahead or across, never back; same level.
            let carried = d <= half;
            // A regional road only closes a gap of a metre (two pieces of one road).
            if s.role == "regional" && d > 1.0 {
                continue;
            }
            // On the other street already: it takes the junction as a vertex.
            if d <= 0.05 {
                let h = &streets[j];
                if distance(h.path[k], q) > 0.05 && distance(h.path[k + 1], q) > 0.05 {
                    joins.push((i, last, j, k, q, true));
                    used.insert(i);
                    used.insert(j);
                }
                break;
            }
            let (u, v) = ((p.x - inner.x, p.y - inner.y), (q.x - p.x, q.y - p.y));
            let lu = u.0.hypot(u.1).max(1e-9);
            if (!carried && (u.0 * v.0 + u.1 * v.1) / (lu * d) < -0.2) || different_level(surface, p, q) {
                continue;
            }
            let start = if carried { inner } else { p };
            if !walls.segment_clear(start,q,own*0.5)
                || !crate::urban::routing::segment_clear(surface,start,q,grade) { continue; }
            joins.push((i, last, j, k, q, carried));
            used.insert(i);
            used.insert(j);
            break;
        }
    }
    for &(i, last, j, k, q, carried) in &joins {
        let h = &mut streets[j];
        let q = match [h.path[k], h.path[k + 1]].into_iter().find(|&v| distance(v, q) < 0.05) {
            Some(v) => v,
            None => {
                let w = 0.5 * (width(h, k) + width(h, k + 1));
                h.path.insert(k + 1, q);
                if h.widths.len() > k + 1 { h.widths.insert(k + 1, w); }
                q
            }
        };
        let s = &mut streets[i];
        let n = s.path.len();
        match (last, carried) {
            (true, true) => s.path[n - 1] = q,
            (false, true) => s.path[0] = q,
            (true, false) => { let w = width(s, n - 1); s.path.push(q); s.widths.push(w); }
            (false, false) => { let w = width(s, 0); s.path.insert(0, q); s.widths.insert(0, w); }
        }
    }
    joins.len()
}

/// No V streets (S4): a street laid or redrawn turns by at most `VEE_TURN`°, measured as the audit does,
/// over `VEE_ARM` m on each side. A sharper turn that folds the street back on itself (over `FOLD`°) is
/// never laid; one between the two stays for a seeded share `improvisation` of them (`vee:x,y`), the
/// share of the network left as drawn. A V whose arms close a small loop is a fault the draw never keeps
/// (`drop_street_loops`).
const VEE_TURN: f64 = 110.0;
const VEE_ARM: f64 = 5.0;
const FOLD: f64 = 150.0;

/// The turn (°) at `b` from `a` to `c`.
fn turn(a: Point, b: Point, c: Point) -> f64 {
    let (u, v) = ((b.x - a.x, b.y - a.y), (c.x - b.x, c.y - b.y));
    if u.0.hypot(u.1) < EPS || v.0.hypot(v.1) < EPS {
        return 0.0;
    }
    (u.0 * v.1 - u.1 * v.0).atan2(u.0 * v.0 + u.1 * v.1).abs().to_degrees()
}

/// A turn of `degrees` at `p` is a V to open: over `VEE_TURN`, and not one of the share `improvisation`
/// left as drawn.
fn vee(p: Point, degrees: f64, improvisation: f64) -> bool {
    degrees > VEE_TURN && (degrees > FOLD || crate::rng::Rng::new(&format!("vee:{:.1},{:.1}", p.x, p.y)).float() >= improvisation)
}

/// The turn (°) at the last point of `path` of a way on to `to`.
fn end_turn(path: &[Point], to: Point) -> f64 {
    let Some(&p) = path.last() else { return 0.0 };
    let mut back = p;
    let mut left = VEE_ARM;
    for &q in path.iter().rev().skip(1) {
        let l = distance(back, q);
        if l >= left {
            back = lerp(back, q, left / l);
            break;
        }
        left -= l;
        back = q;
    }
    turn(back, p, to)
}

/// A way from the last point of `path` on to `to` forms no V (`VEE_TURN`), or is one of the share
/// `improvisation` left as drawn.
pub(in crate::urban) fn runs_on(path: &[Point], to: Point, improvisation: f64) -> bool {
    !vee(path[path.len() - 1], end_turn(path, to), improvisation)
}

/// A lane's width (m): a way that folds back to within this of a street's own ribbon runs beside it.
const BESIDE_ITSELF: f64 = 4.0;

/// A way from the last point of `path` (a street `half` m wide each side) on to `to` folds back beside
/// the street itself: it turns by over `VEE_TURN`° and `to` lies within the street's ribbon and
/// `BESIDE_ITSELF` m of it. The street already runs there: such a way doubles it and is no link.
pub(in crate::urban) fn folds_on_itself(path: &[Point], to: Point, half: f64) -> bool {
    end_turn(path, to) > VEE_TURN && path.windows(2).any(|w| crate::urban::geometry::distance(to, w[0], w[1]).0 < half + BESIDE_ITSELF)
}

/// How far (m, `reach` at most) back from its last point `path` runs free: no point of it within that
/// arc meets another street (`joined`, sampled every half metre). A tail cut there leaves no street.
pub(in crate::urban) fn free_tail(path: &[Point], reach: f64, joined: impl Fn(Point) -> bool) -> f64 {
    let mut back = 0.0;
    for k in (0..path.len().saturating_sub(1)).rev() {
        let (a, b) = (path[k], path[k + 1]);
        let l = distance(a, b);
        let steps = (l / 0.5).ceil().max(1.0) as usize;
        for m in 1..=steps {
            let d = back + l * m as f64 / steps as f64;
            if d >= reach {
                return reach;
            }
            if joined(lerp(b, a, m as f64 / steps as f64)) {
                return (d - 0.5).max(0.0);
            }
        }
        back += l;
    }
    reach.min(back)
}

/// Where a way from `path`, walked to its loose end, on to `to` leaves it with no V: its end when the way
/// runs on from there (`runs_on`), else the first point back along the street, within `reach` m, from
/// which it turns by at most `VEE_TURN`° (a T before the apex; the tail beyond goes). Each point is taken
/// only where `clear` (the way from it). Returns the segment of `path` the point lies on and the point.
pub(in crate::urban) fn leave_for(path: &[Point], to: Point, reach: f64, improvisation: f64, clear: impl Fn(Point) -> bool) -> Option<(usize, Point)> {
    let n = path.len();
    if n < 2 {
        return None;
    }
    if runs_on(path, to, improvisation) {
        return clear(path[n - 1]).then_some((n - 1, path[n - 1]));
    }
    let mut back = 0.0;
    let mut walked: Vec<Point> = path.to_vec();
    for k in (0..n - 1).rev() {
        let (a, b) = (path[k], path[k + 1]);
        let l = distance(a, b);
        let steps = l.ceil().max(1.0) as usize;
        for m in 1..=steps {
            let d = back + l * m as f64 / steps as f64;
            if d > reach {
                return None;
            }
            let r = lerp(b, a, m as f64 / steps as f64);
            walked.truncate(k + 1);
            walked.push(r);
            if end_turn(&walked, to) <= VEE_TURN && clear(r) {
                return Some((k, r));
            }
        }
        back += l;
    }
    None
}

/// A V is opened on a chord `CHAMFER` m from its vertex along both arms, longer by `CHAMFER_STEP` m up to
/// `MAX_CHAMFER` m until neither end of the chord is a V, and `CHORD` of each side at most. A V that
/// no chord opens, with a loose end within `FOLD_TAIL` m of it, folds that end back on the street: the
/// tail goes.
const CHAMFER: f64 = 6.0;
const CHAMFER_STEP: f64 = 2.0;
const MAX_CHAMFER: f64 = 24.0;
const CHORD: f64 = 0.8;
const FOLD_TAIL: f64 = 12.0;

/// The point `d` m from vertex `k` of `path`, walked forward or back, and the segment it lies on (the
/// lower vertex index); none past the end.
fn walk(path: &[Point], k: usize, forward: bool, d: f64) -> Option<(usize, Point)> {
    let (mut at, mut left, mut i) = (path[k], d, k);
    loop {
        let j = if forward { (i + 1 < path.len()).then_some(i + 1) } else { i.checked_sub(1) }?;
        let l = distance(at, path[j]);
        if l >= left {
            return Some((i.min(j), lerp(at, path[j], left / l)));
        }
        left -= l;
        at = path[j];
        i = j;
    }
}

/// The point `VEE_ARM` m from vertex `k` of `path`, walked forward or back (its end, on a shorter path).
fn arm(path: &[Point], k: usize, forward: bool) -> Point {
    walk(path, k, forward, VEE_ARM).map_or(if forward { path[path.len() - 1] } else { path[0] }, |w| w.1)
}

fn bent(path: &[Point], k: usize) -> f64 {
    turn(arm(path, k, false), path[k], arm(path, k, true))
}

/// Opens the Vs (`vee`) of a street at its vertices `from..=last`, where `open` allows (the vertices it
/// removes and the end it drops): on a chord across the V, a |_| in its place; else, at a fold short of a
/// loose end, by dropping the tail. `widths` (one per vertex) follows. Returns how many it opened.
pub(in crate::urban) fn open_vees(path: &mut Vec<Point>, widths: &mut Vec<f64>, from: usize, last: usize, improvisation: f64, open: impl Fn(Point) -> bool) -> usize {
    let mut last = last;
    let mut opened = 0;
    let mut k = from.max(1);
    while k <= last && k + 1 < path.len() {
        let p = path[k];
        if !vee(p, bent(path, k), improvisation) || !open(p) {
            k += 1;
            continue;
        }
        let back: f64 = path[..=k].windows(2).map(|w| distance(w[0], w[1])).sum();
        let ahead: f64 = path[k..].windows(2).map(|w| distance(w[0], w[1])).sum();
        let mut r = CHAMFER;
        let mut cut: Option<(usize, usize, Vec<Point>)> = None;
        while cut.is_none() && r <= MAX_CHAMFER && r <= CHORD * back.min(ahead) {
            if let (Some((sa, a)), Some((sb, b))) = (walk(path, k, false, r), walk(path, k, true, r))
                && (sa + 1..=sb).all(|v| open(path[v]))
            {
                let mut candidate: Vec<Point> = path[..=sa].to_vec();
                candidate.extend([a, b]);
                candidate.extend_from_slice(&path[sb + 1..]);
                if bent(&candidate, sa + 1) <= VEE_TURN && bent(&candidate, sa + 2) <= VEE_TURN {
                    cut = Some((sa, sb, candidate));
                }
            }
            r += CHAMFER_STEP;
        }
        if let Some((sa, sb, candidate)) = cut {
            let (wa, wb) = (widths[sa], widths[(sb + 1).min(widths.len() - 1)]);
            widths.splice(sa + 1..=sb, [wa, wb]);
            *path = candidate;
            last = (last + 2 + sa).saturating_sub(sb);
            opened += 1;
            k = sa + 3;
        } else if back <= FOLD_TAIL && back < ahead && open(path[0]) {
            path.drain(..k);
            widths.drain(..k);
            last -= k;
            opened += 1;
            k = 1;
        } else if ahead <= FOLD_TAIL && ahead < back && open(path[path.len() - 1]) {
            path.truncate(k + 1);
            widths.truncate(k + 1);
            opened += 1;
            break;
        } else {
            k += 1;
        }
    }
    opened
}

/// Ground steeper than this (rise over run) keeps its Vs: hairpins climb it.
const STEEP: f64 = 0.10;
/// Another street within this distance (m) of a vertex makes it a junction, not a V.
const AT_JUNCTION: f64 = 3.0;

/// An out-and-back spike: at most `SPIKE` m long, it leaves a vertex and comes back to within the
/// street's half width (`SPIKE_GAP` m at least) of it.
const SPIKE: f64 = 30.0;
const SPIKE_GAP: f64 = 1.0;

/// A street that leaves a vertex (an end or an inner one) on a spike and comes back past it runs on from
/// the vertex where it passes it: the spike goes, the vertex and its junctions stay. Only a spike `free`
/// of other streets goes (given the stretch from the vertex to where the street runs on, and the path
/// left without it, and whether it leaves an inner vertex). `widths` (one per vertex) follows. Returns
/// how many spikes it dropped.
fn drop_spikes(path: &mut Vec<Point>, widths: &mut Vec<f64>, free: impl Fn(&[Point], &[Point], bool) -> bool) -> usize {
    let mut dropped = 0;
    for _ in 0..2 {
        let mut k = 0;
        while k + 2 < path.len() {
            let gap = (0.5 * widths[k]).max(SPIKE_GAP);
            let mut walked = 0.0;
            let mut spike = None;
            for m in k + 1..path.len() - 1 {
                walked += distance(path[m - 1], path[m]);
                if walked > SPIKE {
                    break;
                }
                if crate::urban::geometry::distance(path[k], path[m], path[m + 1]).0 < gap && (k + 1..=m).any(|v| distance(path[k], path[v]) > gap) {
                    spike = Some(m);
                    break;
                }
            }
            if let Some(m) = spike {
                let rest: Vec<Point> = path[..=k].iter().chain(&path[m + 1..]).copied().collect();
                if free(&path[k..=m + 1], &rest, k > 0) {
                    path.drain(k + 1..=m);
                    widths.drain(k + 1..=m);
                    dropped += 1;
                }
            }
            k += 1;
        }
        path.reverse();
        widths.reverse();
    }
    dropped
}

/// An end whose last leg only goes back over the leg before it: the street already lies there, and its
/// true end is where it turned. The point it came back to stays as a vertex on the way, for the streets
/// that meet it there. Returns how many ends it put straight.
pub(in crate::urban) fn straighten_retraced_ends(streets: &mut [Street]) -> usize {
    const ON_ITS_LINE: f64 = 0.05;
    let mut straightened = 0;
    for s in streets.iter_mut().filter(|s| s.path.len() >= 3) {
        for _ in 0..2 {
            s.path.reverse();
            s.widths.reverse();
            let (p, turned, before) = (s.path[0], s.path[1], s.path[2]);
            let (u, v) = ((turned.x - before.x, turned.y - before.y), (p.x - turned.x, p.y - turned.y));
            if u.0 * v.0 + u.1 * v.1 < 0.0 && crate::urban::geometry::distance(p, before, turned).0 < ON_ITS_LINE {
                let per_vertex = s.widths.len() == s.path.len();
                s.path.swap(0, 1);
                if per_vertex { s.widths.swap(0, 1); }
                if distance(p, before) < ON_ITS_LINE && s.path.len() > 3 {
                    s.path.remove(1);
                    if per_vertex { s.widths.remove(1); }
                }
                straightened += 1;
            }
        }
    }
    straightened
}

/// A street within this distance (m) of a spike meets it.
const SPIKE_JOIN: f64 = 0.6;
/// A street end meeting another street within `GLANCE`° of it, measured over `GLANCE_ARM` m as the audit
/// does (S2), with a junction of its own within `GLANCE_TAIL` m back, only runs into that street beside
/// the junction.
const GLANCE: f64 = 20.0;
const GLANCE_ARM: f64 = 10.0;
const GLANCE_TAIL: f64 = 15.0;

/// The direction from `path[0]` to the point `GLANCE_ARM` m along `path` (its end, on a shorter path).
fn arm_from_start(path: &[Point]) -> (f64, f64) {
    let p = walk(path, 0, true, GLANCE_ARM).map_or(path[path.len() - 1], |w| w.1);
    let l = distance(path[0], p).max(EPS);
    ((p.x - path[0].x) / l, (p.y - path[0].y) / l)
}

/// Invariant (no spikes, S4), on the final network, for every street but the crossings and the regional
/// roads:
/// - a spike (`drop_spikes`) goes when another street meets it only where it passes through it (no
///   other street ends on it) and the street still meets another one without it (a spike off an inner
///   vertex only when it touches one: a visit); a street the spikes
///   leave shorter than its width, on one street at both ends and met by nothing between them, goes;
/// - an end that runs into the side of another street at a glancing angle (`GLANCE`, the audit's acute
///   junction) past a junction of its own within `GLANCE_TAIL` m is cut back to that junction, when no
///   other street meets the tail (streets of rank 2 and over, gate streets and protected roads aside).
///
/// Returns how many spikes and tails went.
pub(in crate::urban) fn drop_street_spikes(streets: &mut Vec<Street>) -> usize {
    use crate::urban::geometry as g;
    let near = |p: Point, line: &[Point]| line.windows(2).any(|w| g::distance(p, w[0], w[1]).0 < SPIKE_JOIN);
    // The streets by segment box, as they stand before any spike goes (a spike only removes vertices, so a
    // street's segments stay within its boxes).
    let owners: Vec<usize> = streets.iter().enumerate().flat_map(|(j, s)| std::iter::repeat_n(j, s.path.len().saturating_sub(1))).collect();
    let boxes: Vec<_> = streets.iter().flat_map(|s| s.path.windows(2).map(|w| segment_box(w[0], w[1], SPIKE_JOIN))).collect();
    let by_box = BoxGrid::new(&boxes, 32.0);
    let streets_at = |p: Point| {
        let mut js: Vec<usize> = by_box.query(p.x, p.y, p.x, p.y).into_iter().map(|n| owners[n]).collect();
        js.sort_unstable();
        js.dedup();
        js
    };
    let mut dropped = 0;
    let mut gone = vec![false; streets.len()];
    for i in 0..streets.len() {
        let s = &streets[i];
        if s.path.len() < 3 || s.role == "regional" || CROSSINGS.contains(&s.role.as_str()) {
            continue;
        }
        let (mut path, mut widths) = (s.path.clone(), s.widths.clone());
        widths.resize(path.len(), widths.last().copied().unwrap_or(4.0));
        let others = || streets.iter().enumerate().filter(move |&(j, o)| j != i && o.path.len() >= 2).map(|(_, o)| o);
        // The stretch meets another street only at its two ends, on the way that replaces it, or where that
        // street passes through it (not at its end); that way does not run along another street; and the
        // path left meets another street when the spike did. A spike off an inner vertex is a visit to a
        // street it touches (a narrow V of the street's own is `open_vees`' to judge).
        let free = |stretch: &[Point], rest: &[Point], inner: bool| {
            let (a, b) = (stretch[0], stretch[stretch.len() - 1]);
            let mid = Point { x: 0.5 * (a.x + b.x), y: 0.5 * (a.y + b.y) };
            let off = |p: Point| g::distance(p, a, b).0 >= SPIKE_JOIN;
            let end_of = |o: &Street, p: Point| distance(p, o.path[0]) < SPIKE_JOIN || distance(p, o.path[o.path.len() - 1]) < SPIKE_JOIN;
            let mut touched = false;
            let clear = others().all(|o| {
                let met: Vec<Point> = o.path.iter().copied().filter(|&v| off(v) && near(v, stretch))
                    .chain(stretch[1..stretch.len() - 1].iter().copied().filter(|&v| off(v) && near(v, &o.path))).collect();
                touched |= !met.is_empty();
                met.iter().all(|&p| !end_of(o, p)) && !(distance(a, b) > SPIKE_JOIN && [a, mid, b].iter().all(|&p| near(p, &o.path)))
            });
            clear && (touched || !inner) && (!touched || others().any(|o| o.path.iter().any(|&v| near(v, rest)) || rest.iter().any(|&v| near(v, &o.path))))
        };
        let mut n = drop_spikes(&mut path, &mut widths, free);
        // A remnant shorter than its width, on one street at both ends, met by nothing between them.
        let length: f64 = path.windows(2).map(|w| distance(w[0], w[1])).sum();
        let (first, last) = (path[0], path[path.len() - 1]);
        if n > 0
            && length < widths.iter().copied().fold(0.0, f64::max)
            && others().any(|o| near(first, &o.path) && near(last, &o.path))
            && !path[1..path.len() - 1].iter().any(|&v| others().any(|o| near(v, &o.path)))
        {
            gone[i] = true;
            dropped += n;
            continue;
        }
        if !protected(s) && s.rank >= 2 && s.role != "gate-street" {
            for _ in 0..2 {
                path.reverse();
                widths.reverse();
                // The end (index 0) runs into a street (`h`, segment `c`) at a glancing angle, either way along it.
                let e = path[0];
                let u = arm_from_start(&path);
                let hosts = streets_at(e);
                let glancing = hosts.iter().filter(|&&j| j != i && !gone[j]).map(|&j| &streets[j]).flat_map(|o| (0..o.path.len().saturating_sub(1)).map(move |c| (o, c))).filter(|&(o, c)| g::distance(e, o.path[c], o.path[c + 1]).0 < SPIKE_JOIN).any(|(h, c)| {
                    let foot = g::distance(e, h.path[c], h.path[c + 1]).2;
                    let ways = [
                        (distance(foot, h.path[h.path.len() - 1]) > SPIKE_JOIN).then(|| [foot].into_iter().chain(h.path[c + 1..].iter().copied()).collect::<Vec<_>>()),
                        (distance(foot, h.path[0]) > SPIKE_JOIN).then(|| [foot].into_iter().chain(h.path[..=c].iter().rev().copied()).collect::<Vec<_>>()),
                    ];
                    // Into its side: the street runs on both ways from the foot.
                    ways.iter().all(Option::is_some) && ways.iter().flatten().any(|w| {
                        let v = arm_from_start(w);
                        (u.0 * v.0 + u.1 * v.1).clamp(-1.0, 1.0).acos().to_degrees() < GLANCE
                    })
                });
                if !glancing {
                    continue;
                }
                // The first junction back along the street (a vertex another street shares), the tail before
                // it met by nothing.
                let mut back = 0.0;
                let junction = (1..path.len() - 1).find(|&m| {
                    back += distance(path[m - 1], path[m]);
                    back > GLANCE_TAIL || others().any(|o| o.path.iter().any(|&v| distance(v, path[m]) < SPIKE_JOIN))
                }).filter(|_| back <= GLANCE_TAIL);
                let Some(m) = junction else { continue };
                if path[1..m].iter().any(|&v| others().any(|o| near(v, &o.path))) || others().any(|o| o.path.iter().any(|&v| distance(v, e) >= SPIKE_JOIN && distance(v, path[m]) >= SPIKE_JOIN && near(v, &path[..=m]))) {
                    continue;
                }
                path.drain(..m);
                widths.drain(..m);
                n += 1;
            }
        }
        if n > 0 {
            (streets[i].path, streets[i].widths) = (path, widths);
            dropped += n;
        }
    }
    let mut k = 0;
    streets.retain(|_| {
        k += 1;
        !gone[k - 1]
    });
    dropped
}

/// A V whose arms close a small loop is a fault, never the mess the improvisation draw keeps (`vee`): its
/// arms, from the V to the street's end on one side and to its first junction (or its other end) on the
/// other, end on the same street, or within `LOOP_GAP` m of each other with one of them loose, and enclose
/// under `LOOP_AREA` m².
const LOOP_GAP: f64 = 15.0;
const LOOP_AREA: f64 = 600.0;
/// The widest half ribbon (m) an arm end is looked for in.
const RIBBON: f64 = 8.0;

/// The loop V nearest the start of `path` (`LOOP_GAP`, `LOOP_AREA`), given the other streets each point
/// meets and those whose ribbon an arm end lies in (an end within a street's ribbon is no loose end): its
/// vertex and the vertex that closes the loop (the first junction past it, else the last).
fn loop_from_start(path: &[Point], meets: impl Fn(Point) -> Vec<usize>, touches: impl Fn(Point) -> Vec<usize>) -> Option<(usize, usize)> {
    let n = path.len();
    let k = (1..n - 1).find(|&k| bent(path, k) > VEE_TURN || !meets(path[k]).is_empty())?;
    if !meets(path[k]).is_empty() {
        return None;
    }
    let j = (k + 1..n).find(|&j| j == n - 1 || !meets(path[j]).is_empty())?;
    let (start, end) = (touches(path[0]), touches(path[j]));
    let closed = start.iter().any(|o| end.contains(o)) || (start.is_empty() || end.is_empty()) && distance(path[0], path[j]) <= LOOP_GAP;
    let area = 0.5 * (0..=j).map(|m| { let (a, b) = (path[m], path[(m + 1) % (j + 1)]); a.x * b.y - b.x * a.y }).sum::<f64>().abs();
    (closed && area < LOOP_AREA).then_some((k, j))
}

/// Invariant (no V closing a loop, S4), on the final network, for every street but the crossings, the
/// regional roads and the private ways (a close or a derb serves its lots in its own shape): a loop V
/// (`loop_from_start`) at a street end goes, whatever rule drew it and whatever its improvisation draw.
/// - From a junction, with the street running on past the loop: it starts at the junction that closes the
///   loop (the spike past it goes).
/// - Both ends on the same street, the street being the loop: the street goes, unless it `carries` a gate
///   or the access to one or to the enclosure.
/// - From a loose end: the loose arm goes; a main road (`protected`) is never left on a loose end, so
///   its loop stays.
///
/// A leftover shorter than its street's width goes (but a street that `carries`). An end within another
/// street's ribbon is on that street, no loose end. Only a loop nothing else meets goes, and an end another
/// street stops on only when a third street meets it there. Returns how many loops went.
pub(in crate::urban) fn drop_street_loops(streets: &mut Vec<Street>, carries: impl Fn(&Street) -> bool) -> usize {
    use crate::urban::geometry as g;
    let mut gone = vec![false; streets.len()];
    let near = |p: Point, line: &[Point]| line.windows(2).any(|w| g::distance(p, w[0], w[1]).0 < SPIKE_JOIN);
    // The streets by segment box, as they stand before any loop goes (a loop only removes vertices).
    let owners: Vec<usize> = streets.iter().enumerate().flat_map(|(j, s)| std::iter::repeat_n(j, s.path.len().saturating_sub(1))).collect();
    let boxes: Vec<_> = streets.iter().flat_map(|s| s.path.windows(2).map(|w| segment_box(w[0], w[1], SPIKE_JOIN))).collect();
    let by_box = BoxGrid::new(&boxes, 32.0);
    let mut dropped = 0;
    for i in 0..streets.len() {
        let s = &streets[i];
        if gone[i] || s.path.len() < 3 || s.role == "regional" || CROSSINGS.contains(&s.role.as_str()) || private(s) {
            continue;
        }
        let (mut path, mut widths) = (s.path.clone(), s.widths.clone());
        widths.resize(path.len(), widths.last().copied().unwrap_or(4.0));
        // The other streets within the box (x0, y0, x1, y1).
        let around = |b: (f64, f64, f64, f64)| {
            let mut js: Vec<usize> = by_box.query(b.0, b.1, b.2, b.3).into_iter().map(|n| owners[n]).filter(|&j| j != i && !gone[j]).collect();
            js.sort_unstable();
            js.dedup();
            js
        };
        let meets = |p: Point| around((p.x, p.y, p.x, p.y)).into_iter().filter(|&j| near(p, &streets[j].path)).collect::<Vec<_>>();
        let touches = |p: Point| {
            around((p.x - RIBBON, p.y - RIBBON, p.x + RIBBON, p.y + RIBBON)).into_iter().filter(|&j| {
                let o = &streets[j];
                (0..o.path.len().saturating_sub(1)).any(|m| g::distance(p, o.path[m], o.path[m + 1]).0 < (0.5 * width(o, m).max(width(o, m + 1))).max(SPIKE_JOIN))
            }).collect::<Vec<_>>()
        };
        let bbox = |line: &[Point]| line.iter().fold((f64::MAX, f64::MAX, f64::MIN, f64::MIN), |q, p| (q.0.min(p.x), q.1.min(p.y), q.2.max(p.x), q.3.max(p.y)));
        // Another street meets `j` away from `p`.
        let met_elsewhere = |j: usize, p: Point| {
            let o = &streets[j].path;
            around(bbox(o)).into_iter().filter(|&k| k != j).any(|k| {
                let q = &streets[k].path;
                q.iter().any(|&v| distance(v, p) >= SPIKE_JOIN && near(v, o)) || o.iter().any(|&v| distance(v, p) >= SPIKE_JOIN && near(v, q))
            })
        };
        // Another street ends at `p`, and no third street meets it there or elsewhere: it hangs on this one.
        let holds = |p: Point| {
            let at = meets(p);
            at.iter().any(|&j| {
                let o = &streets[j].path;
                (distance(p, o[0]) < SPIKE_JOIN || distance(p, o[o.len() - 1]) < SPIKE_JOIN) && !at.iter().any(|&k| k != j) && !met_elsewhere(j, p)
            })
        };
        // No other street meets the stretch but at its two ends.
        let alone = |stretch: &[Point]| {
            let (a, b) = (stretch[0], stretch[stretch.len() - 1]);
            around(bbox(stretch)).into_iter().all(|j| streets[j].path.iter().all(|&v| distance(v, a) < SPIKE_JOIN || distance(v, b) < SPIKE_JOIN || !near(v, stretch)))
        };
        let (main, kept) = (protected(s), carries(s));
        let mut n = 0;
        let mut whole = false;
        for _ in 0..2 {
            path.reverse();
            widths.reverse();
            let Some((k, j)) = loop_from_start(&path, &meets, &touches) else { continue };
            let last = path.len() - 1;
            let (from, onto) = (touches(path[0]), touches(path[j]));
            if !alone(&path[..=j]) || !from.is_empty() && holds(path[0]) {
                continue;
            }
            if !from.is_empty() && j < last {
                // From a junction: the spike past the junction that closes the loop goes.
                path.drain(..j);
                widths.drain(..j);
            } else if !from.is_empty() && !onto.is_empty() {
                // Both ends on the same street: the street is the loop.
                if kept || holds(path[last]) {
                    continue;
                }
                whole = true;
                n += 1;
                break;
            } else if main {
                // A main road is never left on a loose end.
                continue;
            } else if from.is_empty() {
                // A loose start: its arm goes.
                path.drain(..k);
                widths.drain(..k);
            } else {
                // A loose last point: its arm goes.
                path.truncate(k + 1);
                widths.truncate(k + 1);
            }
            n += 1;
        }
        let length = |line: &[Point]| line.windows(2).map(|w| distance(w[0], w[1])).sum::<f64>();
        // A leftover shorter than its street's width goes.
        if n > 0 && !whole && !kept && length(&path) < widths.iter().copied().fold(0.0, f64::max) {
            whole = true;
        }
        // A street that goes cuts the streets it alone held back to their next junction, when that tail is a
        // short minor way (left loose, it would be a stub); a main road, a gate access, a longer tail or a
        // street with no junction of its own keeps it, as drawn.
        let mut held: Vec<(usize, bool, usize)> = vec![];
        if whole {
            let line = &streets[i].path;
            whole = around(bbox(line)).into_iter().all(|j| {
                let o = &streets[j];
                let last = o.path.len() - 1;
                let met = |p: Point| meets(p).iter().any(|&k| k != j);
                let Some(start) = [true, false].into_iter().find(|&start| { let p = o.path[if start { 0 } else { last }]; near(p, line) && !met(p) }) else { return true };
                let walk: Vec<usize> = if start { (1..last).collect() } else { (1..last).rev().collect() };
                let Some(&m) = walk.iter().find(|&&m| met(o.path[m])) else { return false };
                let tail = if start { length(&o.path[..=m]) } else { length(&o.path[m..]) };
                let free = !protected(o) && !carries(o) && tail < LOOP_GAP;
                if free {
                    held.push((j, start, m));
                }
                free
            });
        }
        if whole {
            gone[i] = true;
            for (j, start, m) in held {
                let o = &mut streets[j];
                o.widths.resize(o.path.len(), o.widths.last().copied().unwrap_or(4.0));
                if start {
                    o.path.drain(..m);
                    o.widths.drain(..m);
                } else {
                    o.path.truncate(m + 1);
                    o.widths.truncate(m + 1);
                }
            }
        } else if n > 0 {
            (streets[i].path, streets[i].widths) = (path, widths);
        }
        dropped += n;
    }
    let mut k = 0;
    streets.retain(|_| {
        k += 1;
        !gone[k - 1]
    });
    dropped
}

/// Invariant (no V streets, S4), on the network the blocks are cut from: a street that folds into a V on
/// gentle ground, away from any junction, is opened (`open_vees`); a seeded share `improvisation` stays
/// as drawn. Protected roads, crossings and wall-lanes keep their line. Returns how many it opened.
pub(in crate::urban) fn open_street_vees(streets: &mut [Street], surface: Surface<'_>, improvisation: f64) -> usize {
    open_vees_of(streets, surface, improvisation, |s| protected(s) || CROSSINGS.contains(&s.role.as_str()) || s.role == "wall-lane")
}

/// `open_street_vees` for the field tracks of the final network: a road the trim turned into a track (a
/// peripheral road with no lots along it) lost the protection that kept its line, and no block lines it.
pub(in crate::urban) fn open_track_vees(streets: &mut [Street], surface: Surface<'_>, improvisation: f64) -> usize {
    open_vees_of(streets, surface, improvisation, |s| s.role != "track")
}

fn open_vees_of(streets: &mut [Street], surface: Surface<'_>, improvisation: f64, keep: impl Fn(&Street) -> bool) -> usize {
    let fixed = |s: &Street| keep(s) || s.path.len() < 3;
    let gentle = |p: Point| {
        let h = |dx: f64, dy: f64| surface.height_at(Point { x: p.x + dx, y: p.y + dy });
        (h(2.0, 0.0) - h(-2.0, 0.0)).hypot(h(0.0, 2.0) - h(0.0, -2.0)) / 4.0 < STEEP
    };
    let mut opened = 0;
    for i in 0..streets.len() {
        if fixed(&streets[i]) {
            continue;
        }
        let (mut path, mut widths) = (streets[i].path.clone(), streets[i].widths.clone());
        widths.resize(path.len(), widths.last().copied().unwrap_or(4.0));
        let alone = |p: Point| streets.iter().enumerate().all(|(j, o)| j == i || o.path.windows(2).all(|w| crate::urban::geometry::distance(p, w[0], w[1]).0 >= AT_JUNCTION));
        let last = path.len() - 2;
        let n = open_vees(&mut path, &mut widths, 1, last, improvisation, |p| gentle(p) && alone(p));
        if n > 0 {
            (streets[i].path, streets[i].widths) = (path, widths);
            opened += n;
        }
    }
    opened
}
