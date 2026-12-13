//! Remove retired branches of the approach network at their last useful junction.

use super::bridge_leads::carved;
use super::parallel::MIN_LAND;
use super::reservations::{remap_reservations, reserved_streets};
use super::site_options::different_level;
use super::spatial::{BoxGrid, EPS, Key, Segment, crossings, distance, key, lerp, segment_box};
use super::street::width;
use crate::urban::{Layout, LayoutConfig, Point, Shape, Street, Surface, geometry as g, routing};
use std::collections::{BTreeMap, BTreeSet, HashSet};

const FRONTAGE: f64 = 3.5;

fn deck(s: &Street) -> bool {
    matches!(s.role.as_str(), "bridge" | "ford" | "causeway" | "boardwalk")
}

#[derive(Clone, Copy)]
struct Edge {
    street: usize,
    a: Point,
    b: Point,
    wa: f64,
    wb: f64,
}

impl Edge {
    fn ends(self) -> [Key; 2] { [key(self.a), key(self.b)] }
    fn half(self) -> f64 { self.wa.max(self.wb) * 0.5 }
}

/// Run after the gate plan is settled. Preserve the landings of every live deck
/// and the junctions of the remaining network, then remove loose approach branches
/// and duplicate routes within the same corridor. Rebuild only the affected runs.
pub(in crate::urban) fn finish_bridge_access(layout: &mut Layout, roads: &[Street], surface: Surface<'_>) {
    if !layout.streets.iter().any(|s| s.role == "approach") {
        return;
    }
    let reservations = reserved_streets(layout);
    let reserved: BTreeSet<usize> = layout.programme.iter().flat_map(|p| &p.reservations).map(|r| r.street).collect();
    seat_bank_streets(layout, surface, &reserved);
    let streets = &layout.streets;
    let approach = |i: usize| streets[i].role == "approach";
    let segments: Vec<_> = streets.iter().enumerate().filter(|(_, s)| !deck(s)).flat_map(|(street, s)| {
        s.path.windows(2).enumerate().filter_map(move |(offset, w)| (key(w[0]) != key(w[1])).then_some(Segment {
            street, offset, a: w[0], b: w[1],
        }))
    }).collect();
    let grid = BoxGrid::new(&segments.iter().map(|s| segment_box(s.a, s.b, 0.0)).collect::<Vec<_>>(), 32.0);
    let at = |a: Point, b: Point, pad| {
        let (x0, y0, x1, y1) = segment_box(a, b, pad);
        grid.query(x0, y0, x1, y1)
    };
    let mut cuts: Vec<_> = segments.iter().map(|s| vec![(0.0, s.a), (1.0, s.b)]).collect();
    for (i, &s) in segments.iter().enumerate().filter(|(_, s)| approach(s.street)) {
        for j in at(s.a, s.b, 0.0) {
            let t = segments[j];
            if j == i || approach(t.street) && j < i || s.street == t.street && s.offset.abs_diff(t.offset) <= 1 {
                continue;
            }
            for (p, q, hit) in crossings(s, t) {
                if !surface.wet(hit) {
                    cuts[i].push((p, hit));
                    cuts[j].push((q, hit));
                }
            }
        }
    }
    let landings: BTreeSet<Key> = streets.iter().filter(|s| deck(s))
        .flat_map(|s| s.path.first().into_iter().chain(s.path.last())).map(|&p| key(p)).collect();
    let mut anchors = landings.clone();
    for p in streets.iter().filter(|s| deck(s)).flat_map(|s| s.path.first().into_iter().chain(s.path.last())) {
        for i in at(*p, *p, EPS) {
            let s = segments[i];
            let (d, t, _) = g::distance(*p, s.a, s.b);
            if d <= EPS {
                cuts[i].push((t, *p));
                anchors.insert(key(*p));
            }
        }
    }
    // The approach can leave the layout directly onto a road of the request.
    for road in roads.iter().filter(|s| !deck(s)) {
        for w in road.path.windows(2).filter(|w| key(w[0]) != key(w[1])) {
            let r = Segment { street: usize::MAX, offset: 0, a: w[0], b: w[1] };
            for i in at(r.a, r.b, 0.0).into_iter().filter(|&i| approach(segments[i].street)) {
                for (t, _, p) in crossings(segments[i], r) {
                    if !surface.wet(p) {
                        cuts[i].push((t, p));
                        anchors.insert(key(p));
                    }
                }
            }
        }
    }
    // Keep both legs of a through approach in an open gate's actual aperture.
    let mut gate_ways = BTreeSet::new();
    for e in &layout.enclosures {
        for (gate, &p) in e.gates.iter().enumerate() {
            let half = e.gatehouses.iter().find(|h| h.gate == gate).map_or(2.0, |h| 0.5 * h.passage_width_m);
            for w in e.path.windows(2).filter(|w| g::distance(p, w[0], w[1]).0 <= half) {
                let wall = Segment { street: usize::MAX, offset: 0, a: w[0], b: w[1] };
                for i in at(wall.a, wall.b, 0.0).into_iter().filter(|&i| approach(segments[i].street)) {
                    let s = segments[i];
                    if crossings(s, wall).into_iter().any(|(_, _, q)| distance(p, q) <= half) {
                        anchors.extend([key(s.a), key(s.b)]);
                        gate_ways.insert(s.street);
                    }
                }
            }
        }
    }
    let mut edges = vec![];
    let mut runs = vec![vec![]; streets.len()];
    let mut incident: BTreeMap<Key, Vec<usize>> = BTreeMap::new();
    let mut seen = BTreeSet::new();
    let mut keep = vec![];
    let mut order: Vec<_> = (0..segments.len()).collect();
    // Prefer a regular road or a reserved frontage when two lines coincide.
    order.sort_by_key(|&i| (approach(segments[i].street), !reserved.contains(&segments[i].street), i));
    for i in order {
        let s = segments[i];
        let wa = width(&streets[s.street], s.offset);
        let wb = width(&streets[s.street], s.offset + 1);
        let w = |t| wa + (wb - wa) * t;
        cuts[i].sort_by(|a, b| a.0.total_cmp(&b.0));
        cuts[i].dedup_by(|a, b| key(a.1) == key(b.1));
        for pair in cuts[i].windows(2) {
            let [(t, a), (u, b)] = [pair[0], pair[1]];
            let edge = Edge { street: s.street, a, b, wa: w(t), wb: w(u) };
            let [a, b] = edge.ends();
            if a == b {
                continue;
            }
            let axis = (a.min(b), a.max(b));
            let first = seen.insert(axis);
            let duplicate = approach(s.street) && !reserved.contains(&s.street) && !first;
            let id = edges.len();
            for p in [a, b] {
                incident.entry(p).or_default().push(id);
                if !approach(s.street) || reserved.contains(&s.street) {
                    anchors.insert(p);
                }
            }
            runs[s.street].push(id);
            edges.push(edge);
            keep.push(!duplicate);
        }
    }

    let exact = keep.clone();
    prune(&incident, &edges, &anchors, &mut keep);
    let boxes: Vec<_> = edges.iter().map(|e| segment_box(e.a, e.b, e.half())).collect();
    let grid = BoxGrid::new(&boxes, 32.0);
    // A block that would lose its only street keeps a branch to that frontage.
    let mut frontages = vec![];
    for block in layout.blocks.iter().filter(|b| matches!(b.kind.as_str(), "block" | "place")) {
        let (x0, y0, x1, y1) = g::bbox(&block.shape);
        let beside: Vec<_> = grid.query(x0 - FRONTAGE, y0 - FRONTAGE, x1 + FRONTAGE, y1 + FRONTAGE).into_iter()
            .filter(|&i| exact[i] && fronts(edges[i], &block.shape)).collect();
        if !beside.iter().any(|&i| keep[i]) && let Some(&i) = beside.first() {
            anchors.extend(edges[i].ends());
        }
        frontages.push(beside);
    }
    keep.clone_from(&exact);
    prune(&incident, &edges, &anchors, &mut keep);

    let walls: Vec<_> = layout.enclosures.iter().flat_map(|e| e.path.windows(2).map(|w| (w[0], w[1]))).collect();
    let priority: Vec<_> = streets.iter().enumerate().map(|(i, s)| (
        !s.path.iter().any(|&p| landings.contains(&key(p))),
        s.rank,
        std::cmp::Reverse((1000.0 * s.widths.iter().copied().fold(0.0, f64::max)).round() as i64),
        i,
    )).collect();
    let mut candidates: Vec<_> = (0..streets.len())
        .filter(|&i| approach(i) && !reserved.contains(&i) && !gate_ways.contains(&i)).collect();
    candidates.sort_by_key(|&i| std::cmp::Reverse(priority[i]));
    for i in candidates {
        let mine: Vec<_> = runs[i].iter().copied().filter(|&id| keep[id]).collect();
        let length: f64 = mine.iter().map(|&id| distance(edges[id].a, edges[id].b)).sum();
        if length <= EPS {
            continue;
        }
        let mut covered = BTreeMap::<usize, f64>::new();
        for &id in &mine {
            let e = edges[id];
            let len = distance(e.a, e.b);
            let count = (len / 2.0).ceil() as usize;
            for k in 0..count {
                let p = lerp(e.a, e.b, (k as f64 + 0.5) / count as f64);
                let reach = e.half() + MIN_LAND;
                let mut hosts = BTreeSet::new();
                for j in grid.query(p.x - reach, p.y - reach, p.x + reach, p.y + reach) {
                    let h = edges[j];
                    if !keep[j] || priority[h.street] >= priority[i] {
                        continue;
                    }
                    let (d, _, q) = g::distance(p, h.a, h.b);
                    if d <= reach + h.half() && (d < EPS || !different_level(surface, p, q)
                        && !walls.iter().any(|&(a, b)| g::segment_hit(p, q, a, b).is_some()))
                    {
                        hosts.insert(h.street);
                    }
                }
                for j in hosts { *covered.entry(j).or_default() += len / count as f64; }
            }
        }
        if covered.values().any(|&len| len >= 0.9 * length)
            && !frontages.iter().any(|ids| {
                ids.iter().any(|&id| keep[id] && edges[id].street == i)
                    && !ids.iter().any(|&id| keep[id] && edges[id].street != i)
            })
            && alternate(i, &mine, &incident, &edges, &anchors, &keep)
        {
            for id in mine { keep[id] = false; }
        }
    }
    prune(&incident, &edges, &anchors, &mut keep);
    let active: BTreeSet<_> = edges.iter().zip(&keep).filter(|(e, k)| **k && approach(e.street))
        .flat_map(|(e, _)| e.ends()).collect();
    let mut output = vec![];
    for (i, s) in streets.iter().enumerate() {
        if !approach(i) {
            // Record an actual T junction on the original road only where a ramp remains.
            let original: BTreeSet<_> = s.path.iter().copied().map(key).collect();
            if !runs[i].iter().any(|&id| edges[id].ends().iter().any(|k| active.contains(k) && !original.contains(k))) {
                output.push(s.clone());
                continue;
            }
        }
        let mut result = Street { path: vec![], widths: vec![], rank: s.rank, role: s.role.clone() };
        for &id in &runs[i] {
            let e = edges[id];
            if !keep[id] || result.path.last().is_some_and(|&p| key(p) != key(e.a)) {
                if result.path.len() >= 2 { output.push(result.clone()); }
                result.path.clear();
                result.widths.clear();
            }
            if keep[id] {
                if result.path.is_empty() {
                    result.path.push(e.a);
                    result.widths.push(e.wa);
                }
                result.path.push(e.b);
                result.widths.push(e.wb);
            }
        }
        if result.path.len() >= 2 { output.push(result); }
    }
    layout.streets = output;
    remap_reservations(layout, &reservations);
}

/// A deck sometimes moves out onto its abutments after a bank street was laid.
/// A short link that doubles back into the deck can be replaced by a single
/// junction on dry land: carry the bank street through the actual landing.
fn seat_bank_streets(layout: &mut Layout, surface: Surface<'_>, reserved: &BTreeSet<usize>) {
    let cfg = layout.config.clone().unwrap_or_else(LayoutConfig::default);
    let blocks: HashSet<_> = layout.programme.iter().flat_map(|p| &p.reservations).map(|r| r.block).collect();
    let mut removed = BTreeSet::new();
    for i in 0..layout.streets.len() {
        let s = &layout.streets[i];
        if s.role != "approach" || s.path.len() != 2 || reserved.contains(&i) {
            continue;
        }
        let [a, b] = [s.path[0], s.path[1]];
        let Some((span, head, joint)) = layout.streets.iter().enumerate().filter(|(_, s)| s.role == "bridge" && s.path.len() >= 2).find_map(|(d, s)| {
            let n = s.path.len();
            [(s.path[0], s.path[1]), (s.path[n - 1], s.path[n - 2])].into_iter().find_map(|(head, inner)| {
                let joint = if key(head) == key(a) { b } else if key(head) == key(b) { a } else { return None };
                let (gap, t, _) = g::distance(joint, head, inner);
                (t > 0.0 && distance(head, joint) <= 0.5 * width(s, 0) && gap <= 0.1 * distance(head, joint))
                    .then_some((d, head, joint))
            })
        }) else { continue };
        let Some((bank, k)) = layout.streets.iter().enumerate()
            .filter(|(j, s)| *j != i && !reserved.contains(j) && matches!(s.role.as_str(), "approach" | "street" | "lane"))
            .find_map(|(j, s)| (1..s.path.len().saturating_sub(1)).find(|&k| key(s.path[k]) == key(joint)).map(|k| (j, k)))
        else { continue };
        let bank_street = &layout.streets[bank];
        let reach = width(bank_street, k) * 0.5;
        let Some(left) = (0..k).rev().find(|&j| distance(bank_street.path[j], joint) >= reach) else { continue };
        let Some(right) = (k + 1..bank_street.path.len()).find(|&j| distance(bank_street.path[j], joint) >= reach) else { continue };
        let a = bank_street.path[left];
        let b = bank_street.path[right];
        let limit = if bank_street.rank >= 3 { cfg.max_lane_grade } else { cfg.max_street_grade };
        let new = vec![a, head, b];
        if !routing::path_clear(surface, &new, limit) { continue; }
        let old = &bank_street.path[left..=right];
        let crosses = |path: &[Point], c: Point, d: Point| path.windows(2).any(|w| {
            g::segment_hit(w[0], w[1], c, d).is_some_and(|(_, p)| key(p) != key(a) && key(p) != key(b))
        });
        if layout.streets.iter().enumerate().filter(|(j, _)| ![i, bank, span].contains(j) && !removed.contains(j))
            .any(|(_, s)| s.path.windows(2).any(|w| crosses(old, w[0], w[1]) || crosses(&new, w[0], w[1])))
            || layout.enclosures.iter().any(|e| e.path.windows(2).any(|w| crosses(&new, w[0], w[1])))
        {
            continue;
        }
        let Some(shapes) = carved(layout, &[(new, reach, limit)], &blocks) else { continue };
        let mut widths: Vec<_> = (0..bank_street.path.len()).map(|j| width(bank_street, j)).collect();
        widths.splice(left + 1..right, [2.0 * reach]);
        let s = &mut layout.streets[bank];
        s.path.splice(left + 1..right, [head]);
        s.widths = widths;
        for (i, shape) in shapes {
            layout.blocks[i].shape = shape;
        }
        removed.insert(i);
    }
    // Keep indexes stable until the reservation remap in the caller.
    for (i, s) in layout.streets.iter_mut().enumerate() {
        if removed.contains(&i) { s.path.clear(); }
    }
}

fn prune(incident: &BTreeMap<Key, Vec<usize>>, edges: &[Edge], anchors: &BTreeSet<Key>, keep: &mut [bool]) {
    let mut queue: Vec<_> = incident.keys().copied().collect();
    while let Some(p) = queue.pop() {
        if anchors.contains(&p) {
            continue;
        }
        let mut live = incident[&p].iter().copied().filter(|&id| keep[id]);
        if let Some(id) = live.next() && live.next().is_none() {
            keep[id] = false;
            queue.extend(edges[id].ends().into_iter().filter(|&q| q != p));
        }
    }
}

fn fronts(e: Edge, block: &Shape) -> bool {
    let reach = e.half() + FRONTAGE;
    let p = lerp(e.a, e.b, 0.5);
    block.outer.iter().zip(block.outer.iter().cycle().skip(1)).any(|(&a, &b)| {
        g::distance(p, a, b).0 <= reach
    })
}

/// Every live junction of the redundant route must still be served around it.
fn alternate(
    street: usize, mine: &[usize], incident: &BTreeMap<Key, Vec<usize>>,
    edges: &[Edge], anchors: &BTreeSet<Key>, keep: &[bool],
) -> bool {
    let mut contacts: BTreeSet<_> = mine.iter().flat_map(|&id| edges[id].ends())
        .filter(|p| anchors.contains(p) || incident[p].iter().any(|&id| keep[id] && edges[id].street != street))
        .collect();
    let Some(start) = contacts.pop_first() else { return true };
    if !incident[&start].iter().any(|&id| keep[id] && edges[id].street != street) {
        return false;
    }
    let mut visited = BTreeSet::from([start]);
    let mut queue = vec![start];
    while let Some(p) = queue.pop() {
        contacts.remove(&p);
        if contacts.is_empty() {
            return true;
        }
        for id in incident[&p].iter().copied().filter(|&id| keep[id] && edges[id].street != street) {
            queue.extend(edges[id].ends().into_iter().filter(|&q| visited.insert(q)));
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::super::analysis::Graph;
    use super::*;

    fn p(x: f64, y: f64) -> Point { Point { x, y } }

    fn way(role: &str, rank: usize, path: &[(f64, f64)]) -> Street {
        Street {
            role: role.into(),
            rank,
            path: path.iter().map(|&(x, y)| p(x, y)).collect(),
            widths: vec![6.0; path.len()],
        }
    }

    fn layout(streets: Vec<Street>) -> Layout {
        let mut layout: Layout = serde_json::from_value(serde_json::json!({
            "key": "bridge-access", "culture": "bastide", "center": {"x": 64.0, "y": 64.0},
            "streets": [], "quarters": [], "blocks": [], "warnings": []
        })).unwrap();
        layout.streets = streets;
        layout
    }

    fn surface<'a>(height: &'a [f32], water: &'a [u8]) -> Surface<'a> {
        Surface { geometry: None, width: 128.0, n: 128, height, water, interpolation: Default::default() }
    }

    #[test]
    fn trims_a_branch_at_an_interior_junction_and_merges_a_duplicate_access() {
        let height = vec![5.0; 128 * 128];
        let water = (0..128 * 128).map(|i| if (51..70).contains(&(i % 128)) { 3 } else { 0 }).collect::<Vec<_>>();
        let deck = way("bridge", 1, &[(48.0, 60.0), (72.0, 60.0)]);
        let mut layout = layout(vec![
            deck.clone(),
            way("street", 2, &[(20.0, 20.0), (20.0, 100.0)]),
            way("street", 2, &[(105.0, 20.0), (105.0, 100.0)]),
            way("approach", 1, &[(20.0, 60.0), (48.0, 60.0)]),
            way("approach", 3, &[(20.0, 60.0), (33.0, 63.0), (48.0, 60.0)]),
            way("approach", 1, &[(72.0, 60.0), (105.0, 60.0), (119.0, 60.0)]),
            way("approach", 2, &[(48.0, 60.0), (45.0, 85.0)]),
        ]);
        finish_bridge_access(&mut layout, &[], surface(&height, &water));
        assert_eq!(layout.streets[0].path, deck.path);
        assert_eq!(layout.streets[0].widths, deck.widths);
        assert_eq!(layout.streets.iter().filter(|s| s.role == "approach").count(), 2);
        assert!(layout.streets.iter().flat_map(|s| &s.path).all(|&q| q != p(119.0, 60.0) && q != p(45.0, 85.0)));
        let graph = Graph::new(&layout.streets);
        assert_eq!(graph.component.get(&key(p(20.0, 20.0))), graph.component.get(&key(p(105.0, 100.0))));
        assert_eq!(graph.degree(p(105.0, 60.0)), 3);
    }

    #[test]
    fn seats_a_riverbank_street_at_the_abutment() {
        let height = vec![5.0; 128 * 128];
        let water = (0..128 * 128).map(|i| if (51..70).contains(&(i % 128)) { 3 } else { 0 }).collect::<Vec<_>>();
        let deck = way("bridge", 1, &[(46.0, 60.0), (72.0, 60.0)]);
        let mut layout = layout(vec![
            deck.clone(),
            way("street", 2, &[(48.0, 20.0), (48.0, 60.0), (48.0, 100.0)]),
            way("approach", 2, &[(46.0, 60.0), (48.0, 60.0)]),
            way("street", 2, &[(72.0, 60.0), (120.0, 60.0)]),
        ]);
        finish_bridge_access(&mut layout, &[], surface(&height, &water));
        assert_eq!(layout.streets[0].path, deck.path);
        assert_eq!(layout.streets[1].path, [p(48.0, 20.0), p(46.0, 60.0), p(48.0, 100.0)]);
        assert!(layout.streets.iter().all(|s| s.role != "approach"));
        assert_eq!(Graph::new(&layout.streets).degree(p(46.0, 60.0)), 3);
    }

    #[test]
    fn retains_the_only_frontage_of_a_block() {
        let height = vec![5.0; 128 * 128];
        let water = vec![0; 128 * 128];
        let mut layout = layout(vec![
            way("street", 2, &[(20.0, 20.0), (20.0, 100.0)]),
            way("approach", 2, &[(20.0, 60.0), (50.0, 60.0), (75.0, 60.0)]),
        ]);
        layout.blocks.push(crate::urban::Block {
            kind: "block".into(), quarter: 0, zone: "core".into(), phase: None, axis: p(1.0, 0.0),
            shape: Shape { outer: vec![p(52.0, 64.0), p(65.0, 64.0), p(65.0, 72.0), p(52.0, 72.0)], holes: vec![] },
        });
        finish_bridge_access(&mut layout, &[], surface(&height, &water));
        assert_eq!(layout.streets[1].path, [p(20.0, 60.0), p(50.0, 60.0), p(75.0, 60.0)]);
    }

    #[test]
    fn keeps_an_offset_gate_passage_and_a_contact_with_a_request_road() {
        let height = vec![5.0; 128 * 128];
        let water = vec![0; 128 * 128];
        let mut layout = layout(vec![
            way("street", 2, &[(20.0, 20.0), (20.0, 100.0)]),
            way("approach", 2, &[(20.0, 65.0), (41.0, 65.0)]),
            way("approach", 2, &[(20.0, 55.0), (110.0, 55.0)]),
        ]);
        layout.enclosures.push(crate::urban::Enclosure {
            kind: "wall".into(), path: vec![p(37.0, 60.0), p(37.0, 70.0)],
            gates: vec![p(37.0, 65.1)], ..Default::default()
        });
        let roads = [way("regional", 1, &[(100.0, 40.0), (100.0, 70.0)])];
        finish_bridge_access(&mut layout, &roads, surface(&height, &water));
        assert_eq!(layout.streets[1].path.last(), Some(&p(41.0, 65.0)));
        assert_eq!(layout.streets[2].path.last(), Some(&p(100.0, 55.0)));
    }
}
