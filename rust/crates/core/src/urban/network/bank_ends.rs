//! Main roads that stop at a bank where no deck was built.

use super::spatial::distance;
use super::street::{private, width};
use crate::urban::{Layout, Point, Shape, Street, Surface, geometry as g};

/// Ground this far (m) beyond a loose end, along its last direction, is wet: the street stops at a
/// bank (the audit's S5 reach).
const WATER_AHEAD: f64 = 8.0;
/// A deck or a waterside work this near (m) the end takes the street on.
const DECK_NEAR: f64 = 15.0;
/// Two streets meet within this distance (m).
const JOIN: f64 = 0.6;
/// A regional road of the request this near (m) the end carries it on, even slightly off its axis.
const ROAD_NEAR: f64 = 6.0;
/// A gate this near (m) the stretch beyond the last junction leaves it as it is (a wall is cut only by
/// gates, and no gate loses its street).
const GATE_NEAR: f64 = 12.0;
/// Lots front a street within its half width plus this gap (m), sampled every `FRONT_STEP` m.
const FRONT_GAP: f64 = 4.0;
const FRONT_STEP: f64 = 4.0;
/// Width (m) of the lane a main road becomes on its way down to the water.
const LANE: f64 = 3.5;
/// Decks and waterside works: a street that meets one does not stop at the bank.
const WATER_WORKS: [&str; 8] = ["bridge", "ford", "causeway", "quay", "pier", "mole", "landing", "boardwalk"];
/// Roles that lead somewhere whatever their rank: a gate street and the roads of the regional network.
const MAIN_ROLES: [&str; 4] = ["gate-street", "approach", "regional", "outbound"];

fn main_road(s: &Street) -> bool {
    let role = s.role.as_str();
    !WATER_WORKS.contains(&role)
        && !private(s)
        && !matches!(role, "wall-lane" | "stairs" | "port-stairs" | "walkway" | "track" | "trail" | "mill")
        && (s.rank <= 1 || MAIN_ROLES.contains(&role))
}

fn boxed(path: &[Point], pad: f64) -> (f64, f64, f64, f64) {
    path.iter().fold((f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY), |b, p| (b.0.min(p.x - pad), b.1.min(p.y - pad), b.2.max(p.x + pad), b.3.max(p.y + pad)))
}

fn apart(a: (f64, f64, f64, f64), b: (f64, f64, f64, f64)) -> bool {
    a.0 > b.2 || a.2 < b.0 || a.1 > b.3 || a.3 < b.1
}

/// Some segment of `s` lies within `reach` of `p`.
fn passes(s: &Street, p: Point, reach: f64) -> bool {
    s.path.windows(2).any(|w| g::distance(p, w[0], w[1]).0 < reach)
}

/// The last point of `path` (walked to its loose last point) that another street meets: the segment it
/// lies on and the point. A street met only at that last point has none.
fn last_junction<'a>(path: &[Point], others: impl Iterator<Item = &'a Street>) -> Option<(usize, Point)> {
    let n = path.len();
    let end = path[n - 1];
    let own = boxed(path, JOIN);
    let mut best: Option<(usize, f64, Point)> = None;
    let mut offer = |k: usize, t: f64, x: Point| {
        if distance(x, end) >= JOIN && best.is_none_or(|b| (k, t) > (b.0, b.1)) {
            best = Some((k, t, x));
        }
    };
    for o in others.filter(|o| o.path.len() >= 2 && !apart(own, boxed(&o.path, 0.0))) {
        // The other street passes one of this street's vertices, or ends on one of its segments.
        for (m, &p) in path.iter().enumerate().take(n - 1) {
            if passes(o, p, JOIN) {
                offer(m, 0.0, p);
            }
        }
        for &q in &o.path {
            for (k, w) in path.windows(2).enumerate() {
                let (d, t, x) = g::distance(q, w[0], w[1]);
                if d < JOIN {
                    offer(k, t, x);
                }
            }
        }
    }
    best.map(|(k, _, x)| if distance(x, path[k + 1]) < 1e-6 { (k + 1, path[k + 1]) } else { (k, x) })
}

/// Invariant (a main road reaches water only over a deck): the loose end of a main street (rank 0–1), a
/// gate street or a road of the regional network (`MAIN_ROLES`) that stops on dry ground at a bank
/// (`WATER_AHEAD`), with no deck or waterside work to take it on (`DECK_NEAR`), no gate (`GATE_NEAR`) and
/// no place at its end, does not stay a main road down to the water. The bridge choice ran before and
/// gave it no deck, so the stretch beyond its last junction
/// - goes when no lot fronts it (the street ends at that junction), or
/// - becomes the lane of the lots it serves (a street of rank 2, `LANE` m wide at most): a descent to
///   the water, as the ordinary lanes that end at a bank are.
///
/// A street joined to nothing goes whole, or becomes that lane whole when it serves lots. A stretch that
/// passes a gate (`GATE_NEAR`) stays as it is. A road of the request (`roads`) that passes within
/// `ROAD_NEAR` of the end carries it on: the end is not loose.
/// Returns how many ends changed; street indices change only when it is not 0.
pub(in crate::urban) fn close_bank_ends(layout: &mut Layout, roads: &[Street], surface: Surface<'_>) -> usize {
    let ahead = |p: Point, q: Point| {
        let d = distance(p, q);
        (d > 1e-6).then(|| Point { x: p.x + (p.x - q.x) / d * WATER_AHEAD, y: p.y + (p.y - q.y) / d * WATER_AHEAD })
    };
    let at_bank = |p: Point, q: Point| !surface.wet(p) && ahead(p, q).is_some_and(|a| surface.wet(a));
    // The ends at a bank: (street, at its last point). Two water readings per main street.
    let mut ends: Vec<(usize, bool)> = vec![];
    for (i, s) in layout.streets.iter().enumerate() {
        let n = s.path.len();
        if n < 2 || !main_road(s) {
            continue;
        }
        for (last, p, q) in [(false, s.path[0], s.path[1]), (true, s.path[n - 1], s.path[n - 2])] {
            if at_bank(p, q) {
                ends.push((i, last));
            }
        }
    }
    if ends.is_empty() {
        return 0;
    }
    let gates: Vec<[Point; 2]> = layout.enclosures.iter().flat_map(|e| e.gates.iter().map(|&q| [q, q]).chain(e.gatehouses.iter().map(|h| h.passage))).collect();
    // A segment passes a gate: the gate's passage lies within `GATE_NEAR` of it.
    let near_gate = |p: Point, q: Point| {
        gates.iter().any(|&[a, b]| [g::distance(a, p, q).0, g::distance(b, p, q).0, g::distance(p, a, b).0, g::distance(q, a, b).0].into_iter().fold(f64::INFINITY, f64::min) < GATE_NEAR)
    };
    // Lots and places with their boxes.
    let land: Vec<(&Shape, (f64, f64, f64, f64), bool)> = layout.blocks.iter().filter(|b| matches!(b.kind.as_str(), "block" | "place") && b.shape.outer.len() >= 3).map(|b| (&b.shape, g::bbox(&b.shape), b.kind == "place")).collect();
    let fronts = |p: Point, reach: f64, place: bool| {
        land.iter().any(|(s, b, is_place)| {
            *is_place == place
                && p.x >= b.0 - reach
                && p.x <= b.2 + reach
                && p.y >= b.1 - reach
                && p.y <= b.3 + reach
                && (g::contains(s, p) || (0..s.outer.len()).any(|k| g::distance(p, s.outer[k], s.outer[(k + 1) % s.outer.len()]).0 <= reach))
        })
    };
    let streets = &mut layout.streets;
    let own = streets.len();
    let mut gone = vec![false; own];
    let mut lanes: Vec<Street> = vec![];
    let mut changed = 0;
    for (i, last) in ends {
        if gone[i] || streets[i].path.len() < 2 || !main_road(&streets[i]) {
            continue;
        }
        let s = &streets[i];
        let n = s.path.len();
        // Walked to the end at the bank.
        let mut path = s.path.clone();
        let mut widths: Vec<f64> = (0..n).map(|m| width(s, m)).collect();
        if !last {
            path.reverse();
            widths.reverse();
        }
        let p = path[n - 1];
        if !at_bank(p, path[n - 2]) {
            continue;
        }
        let half = widths[n - 1] * 0.5;
        let alive = &gone;
        let others = || streets.iter().enumerate().filter(move |&(j, _)| j != i && !alive[j]).map(|(_, o)| o).chain(roads);
        // Joined at its end, taken on by a deck or a quay, or come to a place by the water: no loose end.
        if others().any(|o| passes(o, p, if WATER_WORKS.contains(&o.role.as_str()) { DECK_NEAR } else { JOIN }))
            || roads.iter().any(|o| passes(o, p, ROAD_NEAR))
            || path[1..n - 1].iter().any(|&q| distance(q, p) < JOIN) || fronts(p, half + FRONT_GAP, true) {
            continue;
        }
        let junction = last_junction(&path, others());
        // The stretch beyond the junction (the whole street without one), and whether lots front it.
        let (k, x) = junction.unwrap_or((0, path[0]));
        let tail: Vec<Point> = std::iter::once(x).chain(path[k + 1..].iter().copied()).collect();
        if tail.windows(2).any(|w| near_gate(w[0], w[1])) {
            continue;
        }
        let serves = tail.windows(2).any(|w| {
            let steps = (distance(w[0], w[1]) / FRONT_STEP).ceil().max(1.0) as usize;
            (0..=steps).any(|m| {
                let t = m as f64 / steps as f64;
                fronts(Point { x: w[0].x + (w[1].x - w[0].x) * t, y: w[0].y + (w[1].y - w[0].y) * t }, half + FRONT_GAP, false)
            })
        });
        let mut head: Vec<Point> = path[..=k].to_vec();
        let mut head_widths: Vec<f64> = widths[..=k].to_vec();
        if distance(x, path[k]) > 1e-6 {
            head.push(x);
            head_widths.push(widths[k]);
        }
        let whole = junction.is_none() || head.len() < 2;
        if serves {
            let (lane_path, lane_widths): (Vec<Point>, Vec<f64>) = if whole { (path.clone(), widths.clone()) } else { (tail, std::iter::once(widths[k]).chain(widths[k + 1..].iter().copied()).collect()) };
            lanes.push(Street { path: lane_path, widths: lane_widths.into_iter().map(|w| w.min(LANE)).collect(), rank: s.rank.max(2), role: "street".into() });
        }
        changed += 1;
        if whole {
            gone[i] = true;
            continue;
        }
        if !last {
            head.reverse();
            head_widths.reverse();
        }
        let s = &mut streets[i];
        s.path = head;
        s.widths = head_widths;
    }
    if changed > 0 {
        let mut k = 0;
        streets.retain(|_| {
            k += 1;
            k > own || !gone[k - 1]
        });
        streets.extend(lanes);
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::close_bank_ends;
    use crate::urban::{Layout, Point, Street, Surface};

    fn road(points: &[(f64, f64)], role: &str, rank: usize) -> Street {
        Street { path: points.iter().map(|&(x, y)| Point { x, y }).collect(), widths: vec![6.0; points.len()], rank, role: role.into() }
    }

    #[test]
    fn a_main_road_does_not_end_at_a_bank_but_a_lane_may() {
        // A river 20 m wide across x = 200..220 on a 400 m site.
        let h = vec![10.; 10000];
        let water: Vec<u8> = (0..10000).map(|i| if (50..55).contains(&(i % 100)) { 3 } else { 0 }).collect();
        let surface = Surface { geometry: None, width: 400.0, n: 100, height: &h, water: &water, interpolation: Default::default() };
        let mut layout: Layout = serde_json::from_value(serde_json::json!({
            "key":"bank-ends", "culture":"bastide", "center":{"x":100.,"y":100.},
            "quarters":[],"streets":[],"warnings":[],
            "blocks":[{"shape":{"outer":[{"x":150.,"y":64.},{"x":190.,"y":64.},{"x":190.,"y":76.},{"x":150.,"y":76.}],"holes":[]},
                "quarter":0,"kind":"block","axis":{"x":1.,"y":0.}}]
        }))
        .unwrap();
        layout.streets = vec![
            // A gate street with no lot beyond its last junction, and one whose last stretch serves lots.
            road(&[(60., 100.), (140., 100.), (192., 100.)], "gate-street", 1),
            road(&[(60., 60.), (140., 60.), (192., 60.)], "street", 1),
            road(&[(140., 20.), (140., 60.), (140., 100.), (140., 140.)], "street", 2),
            // An ordinary lane down to the water.
            road(&[(140., 140.), (192., 140.)], "lane", 3),
        ];
        assert_eq!(close_bank_ends(&mut layout, &[], surface), 2);
        let ends_at = |x: f64, y: f64| layout.streets.iter().find(|s| s.path.last().is_some_and(|p| (p.x - x).abs() < 1e-6 && (p.y - y).abs() < 1e-6));
        // The gate street goes back to its junction.
        assert!(ends_at(192., 100.).is_none(), "{:?}", layout.streets);
        assert!(ends_at(140., 100.).is_some_and(|s| s.role == "gate-street" && s.rank == 1));
        // The served stretch is a lane now, and the main street ends at the junction.
        assert!(ends_at(192., 60.).is_some_and(|s| s.role == "street" && s.rank == 2 && s.widths.iter().all(|&w| w <= 3.5)));
        assert!(ends_at(140., 60.).is_some_and(|s| s.rank == 1));
        // The ordinary lane keeps its descent.
        assert!(ends_at(192., 140.).is_some_and(|s| s.role == "lane"));
        // Nothing left to do.
        assert_eq!(close_bank_ends(&mut layout, &[], surface), 0);
    }
}
