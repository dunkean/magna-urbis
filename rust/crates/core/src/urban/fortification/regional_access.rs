//! Share a nearby regional entrance when its two roads already meet outside the curtain.

use super::super::{
    crossings::fixed_gates,
    gates,
    geometry::{Box2, dist, overlaps},
    reserve,
    wall_index::{Curtain, CurtainOpenings, WallIndex, tol},
};
use super::{DETOUR, GATE_SPACING, ROAD_MATCH, arc_of, cumulated, reach_hit};
use crate::urban::{GateKind, GateOrigin, Layout, Point, Shape, Street, Surface, geometry as g, routing};

const REACH: f64 = GATE_SPACING * DETOUR;

struct Leg {
    street: usize,
    gate: usize,
    // Way inward from the common exterior junction. Vertices beyond the next crossing
    // (for example the continuation to a deck) are never candidates for the new junction.
    path: Vec<Point>,
    arc: Vec<f64>,
    enter: f64,
    exit: f64,
    reversed: bool,
}

impl Leg {
    fn new(street: usize, s: &Street, c: &Curtain, openings: &CurtainOpenings, reversed: bool) -> Option<Self> {
        let mut path = s.path.clone();
        if reversed {
            path.reverse();
        }
        if c.contains(path[0]) {
            return None;
        }
        let wall = c.near(tol::CROSSING_CELL);
        let arc = cumulated(&path);
        let mut hits = path
            .windows(2)
            .enumerate()
            .take_while(|(k, _)| arc[*k] <= 2.0 * REACH)
            .flat_map(|(k, w)| {
                wall.crossed(w[0], w[1])
                    .into_iter()
                    .filter_map(|j| {
                        let (_, p) = reach_hit(w[0], w[1], c.path[j], c.path[j + 1])?;
                        Some((arc[k] + dist(w[0], p), j, k, p))
                    })
                    .collect::<Vec<_>>()
            })
            .collect::<Vec<_>>();
        hits.sort_by(|a, b| a.0.total_cmp(&b.0));
        hits.dedup_by(|a, b| (a.0 - b.0).abs() < 1e-5);
        let &(enter, j, k, p) = hits.first()?;
        if enter >= REACH {
            return None;
        }
        let width = |i| s.widths[if reversed { s.widths.len() - 1 - i } else { i }];
        let n = path.len();
        let widths = (0..n).map(width).collect::<Vec<_>>();
        let gate = openings.fitting_gate(j, c.path[j], p, &path, &widths, k)?;
        let exit = hits.get(1).map_or(f64::INFINITY, |h| h.0);
        Some(Self {
            street,
            gate,
            path,
            arc,
            enter,
            exit,
            reversed,
        })
    }

    fn inside<'a>(&'a self, c: &'a Curtain) -> impl Iterator<Item = (usize, Point)> + 'a {
        self.path.iter().copied().enumerate().filter(|&(i, p)| {
            self.arc[i] > self.enter + tol::GATE_REACH && self.arc[i] < (self.exit - tol::GATE_REACH).min(self.enter + REACH) && c.contains(p)
        })
    }
}

fn bounds(a: Point, b: Point) -> Box2 {
    (a.x.min(b.x), a.y.min(b.y), a.x.max(b.x), a.y.max(b.y))
}

// Find junctions, including unsplit T joints and crossings. A connection at the
// common exterior vertex stays on the kept road. Anything else needs its own leg.
fn attached(prefix: &[Point], road: &[Point], kept_junctions: &[Point]) -> bool {
    prefix.windows(2).any(|w| {
        road.windows(2).any(|r| {
            if !overlaps(bounds(w[0], w[1]), bounds(r[0], r[1]), tol::T_JOIN) {
                return false;
            }
            let away = |p| kept_junctions.iter().all(|&q| dist(p, q) > tol::T_JOIN);
            reach_hit(w[0], w[1], r[0], r[1]).is_some_and(|(_, p)| away(p))
                || r.iter().any(|&p| {
                    let (d, _, foot) = g::distance(p, w[0], w[1]);
                    d < tol::T_JOIN && away(foot)
                })
                || w.iter().any(|&p| away(p) && g::distance(p, r[0], r[1]).0 < tol::T_JOIN)
        })
    })
}

fn on_road(p: Point, s: &Street, reach: f64) -> bool {
    s.path.windows(2).any(|w| g::distance(p, w[0], w[1]).0 < reach)
}

struct Share {
    enclosure: usize,
    gate: usize,
    street: usize,
    cut: usize,
    reversed: bool,
    to: Point,
}

fn finds_share(layout: &Layout, roads: &[Street], surface: Surface<'_>, walls: &WallIndex) -> Option<Share> {
    let grade = layout
        .config
        .as_ref()
        .map_or_else(|| crate::urban::LayoutConfig::default().max_street_grade, |cfg| cfg.max_street_grade);
    let built = layout
        .blocks
        .iter()
        .filter(|b| matches!(b.kind.as_str(), "block" | "place" | "compound"))
        .map(|b| &b.shape);
    let built: Vec<_> = built
        .chain(layout.structure.iter().flat_map(|s| &s.quays).map(|q| &q.shape))
        .map(|s| (g::bbox(s), s))
        .collect();
    let barriers: Vec<_> = layout
        .enclosures
        .iter()
        .flat_map(|e| {
            e.gatehouses
                .iter()
                .flat_map(|h| &h.masses)
                .chain(e.towers_detail.iter().map(|t| &t.footprint))
                .chain(e.bastions.iter().chain(&e.outworks).chain(&e.ditch).map(|w| &w.shape))
                .chain(e.attached.iter().map(|a| &a.shape))
        })
        .map(|s| (g::bbox(s), s))
        .collect();
    let decks: Vec<_> = layout
        .streets
        .iter()
        .chain(roads)
        .filter(|s| matches!(s.role.as_str(), "bridge" | "causeway" | "ford" | "boardwalk"))
        .flat_map(|s| g::ribbon(&s.path, &s.widths))
        .collect();
    let decks: Vec<_> = decks.iter().map(|s| (g::bbox(s), s)).collect();
    let free = |strip: &Shape| {
        let b = g::bbox(strip);
        built
            .iter()
            .chain(&barriers)
            .chain(&decks)
            .all(|(bbox, s)| !g::boxes_meet(b, *bbox) || g::intersection(strip, s).is_empty())
            && g::dry_clip(&surface, strip).iter().map(g::area).sum::<f64>() >= g::area(strip) - 0.01
    };

    for c in &walls.curtains {
        let e = &layout.enclosures[c.enclosure];
        if e.gates.len() < 2 || fixed_gates(e, layout.config.as_ref()) {
            continue;
        }
        let on_wall = cumulated(&e.path);
        let loop_length = *on_wall.last().unwrap();
        let openings = &CurtainOpenings::new(e);
        let mut legs: Vec<_> = layout
            .streets
            .iter()
            .enumerate()
            .filter(|(_, s)| s.role == "regional" && s.path.len() >= 2 && s.widths.len() == s.path.len())
            .flat_map(|(i, s)| [false, true].into_iter().filter_map(move |rev| Leg::new(i, s, c, openings, rev)))
            .collect();
        legs.sort_by_key(|l| (layout.streets[l.street].rank, l.street));
        for (i, keep) in legs.iter().enumerate() {
            let a = e.gates[keep.gate];
            for drop in &legs[i + 1..] {
                let b = e.gates[drop.gate];
                let j = drop.path[0];
                let arc = (arc_of(&e.path, &on_wall, b) - arc_of(&e.path, &on_wall, a)).abs();
                if keep.street == drop.street
                    || keep.gate == drop.gate
                    || dist(j, keep.path[0]) > 1e-5
                    || arc.min(loop_length - arc) > GATE_SPACING
                    || e.inner_gates.contains(&drop.gate)
                    || openings.land(drop.gate).is_none()
                    || gates::placed(e, b)
                    || gates::record_at(e, b).is_some_and(|r| {
                        r.origin == GateOrigin::User || r.purpose.is_some() || matches!(r.kind, GateKind::Water | GateKind::PassageEnd)
                    })
                {
                    continue;
                }

                let s = &layout.streets[drop.street];
                let width = |k| s.widths[if drop.reversed { s.path.len() - 1 - k } else { k }];
                let arms = |range: std::ops::Range<usize>| {
                    range
                        .map(|k| (drop.path[k], drop.path[k + 1], width(k).max(width(k + 1)) * 0.5))
                        .collect::<Vec<_>>()
                };
                let request = roads
                    .iter()
                    .filter(|r| !(r.role == "regional" && on_road(j, r, ROAD_MATCH) && on_road(b, r, tol::GATE_REACH)))
                    .collect::<Vec<_>>();
                let mut links = Vec::new();
                for (k, from) in drop.inside(c) {
                    let prefix = &drop.path[..=k];
                    let tail = &drop.path[k..];
                    let removed_fronts = arms(0..k);
                    let retained_fronts = arms(k..drop.path.len() - 1);
                    let crosses_another = walls.curtains.iter().filter(|w| w.enclosure != c.enclosure).any(|wall| {
                        let near = wall.near(tol::CROSSING_CELL);
                        prefix.windows(2).any(|w| near.distance(w[0], w[1]) < tol::GATE_LINE)
                    });
                    if layout
                        .streets
                        .iter()
                        .enumerate()
                        .any(|(i, r)| i != drop.street && attached(prefix, &r.path, &[j]))
                        || request.iter().any(|r| attached(prefix, &r.path, &[j]))
                        || crosses_another
                        || built.iter().any(|(bb, shape)| {
                            overlaps(*bb, bounds(j, from), REACH)
                                && reserve::fronted(shape, &removed_fronts)
                                && !reserve::fronted(shape, &retained_fronts)
                        })
                    {
                        // Every longer cut would also remove this junction or frontage.
                        break;
                    }
                    if attached(prefix, tail, &[j, from]) || tail.windows(2).any(|w| g::distance(b, w[0], w[1]).0 < tol::GATE_LINE) {
                        continue;
                    }
                    links.extend(keep.inside(c).filter_map(|(_, to)| {
                        let d = dist(from, to);
                        (d > tol::T_JOIN && d <= REACH).then_some((d, k, from, to))
                    }));
                }
                links.sort_by(|a, b| a.0.total_cmp(&b.0));
                for (_, cut, from, to) in links {
                    let wide = width(cut);
                    if walls.curtains.iter().any(|wall| {
                        let clear = wall.body_half + wide * 0.5 + 1.0;
                        wall.near(clear).distance(from, to) < clear
                    }) || !routing::segment_clear(surface, from, to, grade)
                        || attached(&[from, to], &drop.path[cut..], &[from])
                    {
                        continue;
                    }
                    let ribbon = g::ribbon(&[from, to], &[wide]);
                    if ribbon.is_empty() || !ribbon.iter().all(&free) {
                        continue;
                    }
                    return Some(Share {
                        enclosure: c.enclosure,
                        gate: drop.gate,
                        street: drop.street,
                        cut,
                        reversed: drop.reversed,
                        to,
                    });
                }
            }
        }
    }
    None
}

/// Retire the redundant gate only after a replacement through route has been found.
pub(super) fn share(layout: &mut Layout, roads: &[Street], surface: Surface<'_>) -> bool {
    let walls = WallIndex::new(&layout.enclosures, &layout.streets);
    let mut changed = false;
    while let Some(Share {
        enclosure,
        gate,
        street,
        cut,
        reversed,
        to,
    }) = finds_share(layout, roads, surface, &walls)
    {
        let old_masses = reserve::gate_masses(layout);
        gates::remove(
            &mut layout.enclosures[enclosure],
            gate,
            "share_regional_access",
            "regional roads share their exterior junction and the neighbouring gate",
        );
        reserve::release_gate_reserve(layout, old_masses);
        let s = &mut layout.streets[street];
        if reversed {
            s.path.reverse();
            s.widths.reverse();
        }
        s.path.splice(..cut, [to]);
        s.widths.drain(..cut);
        s.widths.insert(0, s.widths[0]);
        if reversed {
            s.path.reverse();
            s.widths.reverse();
        }
        changed = true;
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::super::super::geometry::{closed, pt};
    use super::*;
    use crate::urban::{Enclosure, GateState, Gatehouse};

    fn road(path: &[(f64, f64)], rank: usize, role: &str) -> Street {
        Street {
            path: path.iter().map(|&(x, y)| pt(x, y)).collect(),
            widths: vec![6.0; path.len()],
            rank,
            role: role.into(),
        }
    }

    fn flat() -> Surface<'static> {
        Surface {
            geometry: None,
            width: 2048.0,
            n: 16,
            height: &[10.0; 256],
            water: &[0; 256],
            interpolation: Default::default(),
        }
    }

    fn town() -> Layout {
        let mut layout: Layout = serde_json::from_value(serde_json::json!({
            "key": "regional-access", "culture": "european-organic", "center": {"x": 1000.0, "y": 1000.0},
            "streets": [], "quarters": [], "blocks": [], "warnings": []
        }))
        .unwrap();
        let mut wall = Enclosure {
            path: closed(&g::rectangle(600.0, 600.0, 1400.0, 1400.0).outer),
            style: "curtain".into(),
            kind: "wall".into(),
            curtain_width_m: 3.0,
            gates: vec![pt(1000.0, 600.0), pt(1065.0, 600.0), pt(1400.0, 720.0)],
            ..Default::default()
        };
        for gate in wall.gates.clone() {
            gates::opened(&mut wall, gate, GateOrigin::Budget, "test", "");
        }
        wall.gatehouses.push(Gatehouse {
            gate: 1,
            kind: "postern".into(),
            shape: g::rectangle(1060.0, 597.0, 1070.0, 603.0),
            masses: vec![g::rectangle(1069.0, 597.0, 1070.0, 603.0)],
            passage: [pt(1065.0, 605.0), pt(1065.0, 595.0)],
            passage_width_m: 8.0,
            height_m: 3.0,
        });
        layout.enclosures.push(wall);
        layout.streets = vec![
            road(
                &[
                    (1030.0, 520.0),
                    (1000.0, 570.0),
                    (1000.0, 600.0),
                    (1000.0, 620.0),
                    (1000.0, 650.0),
                    (1000.0, 720.0),
                ],
                1,
                "regional",
            ),
            road(
                &[
                    (1030.0, 520.0),
                    (1065.0, 570.0),
                    (1065.0, 600.0),
                    (1065.0, 615.0),
                    (1065.0, 630.0),
                    (1065.0, 670.0),
                    (1360.0, 720.0),
                    (1400.0, 720.0),
                    (1420.0, 720.0),
                ],
                2,
                "regional",
            ),
            road(&[(1030.0, 520.0), (1030.0, 450.0)], 1, "regional"),
            road(&[(1420.0, 720.0), (1440.0, 720.0)], 2, "bridge"),
            road(&[(1065.0, 630.0), (1120.0, 650.0)], 2, "street"),
        ];
        layout
    }

    #[test]
    fn shared_entrance_preserves_the_main_road_inner_junction_and_bridge() {
        for reversed in [false, true] {
            let mut l = town();
            if reversed {
                l.streets[1].path.reverse();
            }
            let roads = vec![l.streets[1].clone()];
            let main = l.streets[0].path.clone();
            let bridge = l.streets[3].path.clone();
            assert!(share(&mut l, &roads, flat()));
            let e = &l.enclosures[0];
            assert_eq!(e.gates, vec![pt(1000.0, 600.0), pt(1400.0, 720.0)]);
            assert_eq!(e.gate_records[1].state, GateState::Closed);
            assert!(e.gatehouses.is_empty());
            assert_eq!(l.streets[0].path, main);
            assert_eq!(l.streets[3].path, bridge);
            let mut path = l.streets[1].path.clone();
            if reversed {
                path.reverse();
            }
            assert!(main.contains(&path[0]));
            assert!(path.contains(&l.streets[4].path[0]));
            assert!(path.contains(&e.gates[1]));
            assert_eq!(path.last(), bridge.first());
            assert_eq!(path.len(), l.streets[1].widths.len());
            assert!(!share(&mut l, &roads, flat()));
        }
    }

    #[test]
    fn a_manual_gate_or_an_independent_exterior_branch_stays() {
        let mut l = town();
        l.enclosures[0].gate_records[1].origin = GateOrigin::User;
        assert!(!share(&mut l, &[], flat()));
        let side_road = road(&[(1051.0, 550.0), (1100.0, 530.0)], 2, "regional");
        let mut l = town();
        assert!(!share(&mut l, std::slice::from_ref(&side_road), flat()));
        l.streets.push(side_road);
        assert!(!share(&mut l, &[], flat()));
    }
}
