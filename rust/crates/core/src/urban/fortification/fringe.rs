//! One local proposal per occupied fringe, after the occupancy probe and
//! before settle builds the works. Leave an already served suburb alone.
use super::super::super::{
    geometry::{add, closed, dir},
    wall_audit,
};
use super::*;
use crate::urban::{Enclosure, routing};

const DEPTH: f64 = 52.;
const SHORT: f64 = 115.;
const CLUSTER: f64 = 155.;

struct Pocket {
    center: Point,
    points: Vec<Point>,
    occupied: f64,
}

pub(in crate::urban) fn include_frontages(
    layout: &mut Layout,
    surface: Surface<'_>,
    lots: &[Shape],
    refused: Option<&dyn Fn(&[Point]) -> bool>,
) {
    if lots.is_empty() || layout.enclosures.is_empty() || layout.streets.is_empty() {
        return;
    }
    let grid = g::BoxGrid::new(lots.iter().map(g::bbox).collect());
    for i in 0..layout.enclosures.len() {
        let e = &layout.enclosures[i];
        if !e.purpose.is_empty()
            || e.path.len() < 4
            || e.path.first() != e.path.last()
            || !e.inner_gates.is_empty()
            || layout
                .config
                .as_ref()
                .is_some_and(|c| c.overrides.walls.contains_key(&e.edit_key))
            || e.gate_records.iter().any(|r| r.origin == GateOrigin::User)
        {
            continue;
        }
        let c = Curtain::new(i, e, layout.streets.len());
        let near = c.near(DEPTH);
        // Only the band just beyond the wall can move the trace. In particular
        // a long street crossing the band must not masquerade as an orphan.
        let exterior = Exterior::new(layout, &c, surface);
        let mut pockets = BTreeMap::<usize, Vec<Point>>::new();
        let mut held = HashSet::new();
        for (j, part) in exterior.parts.iter().enumerate() {
            let group = exterior.labels[j];
            if exterior.lengths[group] > SHORT || held.contains(&group) {
                continue;
            }
            let s = &layout.streets[exterior.sources[j]];
            if !matches!(
                s.role.as_str(),
                "street" | "lane" | "radial" | "ring" | "track"
            ) || part.path.iter().any(|&p| near.distance(p, p) > DEPTH)
                || part
                    .path
                    .iter()
                    .any(|&p| e.gates.iter().any(|&q| dist(p, q) < 20.))
                || layout
                    .structure
                    .as_ref()
                    .and_then(|s| s.backbone.as_ref())
                    .is_some_and(|b| b.carries(part.path[0], part.path[1]))
            {
                held.insert(group);
                continue;
            }
            pockets.entry(group).or_default().extend(&part.path);
        }
        let mut pending = vec![];
        for (label, mut points) in pockets {
            if held.contains(&label) {
                continue;
            }
            let center = pt(
                points.iter().map(|p| p.x).sum::<f64>() / points.len() as f64,
                points.iter().map(|p| p.y).sum::<f64>() / points.len() as f64,
            );
            let mut occupied = 0.;
            for k in grid.query((center.x, center.y, center.x, center.y), SHORT) {
                let b = &lots[k];
                if !c.contains(g::interior_point(b))
                    && b.outer.iter().any(|&p| {
                        exterior.grid.around(p, FRONTAGE).any(|s| {
                            exterior.labels[s.street] == label
                                && g::distance(p, s.a, s.b).0 <= FRONTAGE
                        })
                    })
                {
                    occupied += g::area(b);
                    points.extend_from_slice(&b.outer);
                }
            }
            if occupied >= 40. {
                pending.push(Pocket {
                    center,
                    points,
                    occupied,
                });
            }
        }
        // Keep the original gates and the two ends of each accepted stretch
        // fixed. Overlapping repairs wait for a later generation.
        let mut path = e.path.clone();
        let mut changed = false;
        while let Some(mut group) = pending.pop() {
            let mut centers = vec![group.center];
            pending.retain(|p| {
                if dist(p.center, group.center) > CLUSTER {
                    return true;
                }
                centers.push(p.center);
                group.points.extend(&p.points);
                group.occupied += p.occupied;
                false
            });
            // Try the closest shoulders first. A bend may require one
            // wider pair. Never search combinations across the circuit.
            for reach in [126., 160.] {
                if let Some(next) = proposal(
                    layout, i, &path, &centers, &group, surface, lots, &grid, reach,
                ) && refused.is_none_or(|reject| !reject(&next))
                {
                    path = next;
                    changed = true;
                    break;
                }
            }
        }
        if changed {
            let (gates, gate_records) = gates::carried(e, &path, "enclose_frontages");
            layout.enclosures[i] = Enclosure {
                path,
                gates,
                gate_records,
                kind: e.kind.clone(),
                edit_key: e.edit_key.clone(),
                ..Default::default()
            };
        }
    }
}

fn proposal(
    layout: &Layout,
    i: usize,
    path: &[Point],
    centers: &[Point],
    group: &Pocket,
    surface: Surface<'_>,
    lots: &[Shape],
    grid: &g::BoxGrid,
    reach: f64,
) -> Option<Vec<Point>> {
    let e = &layout.enclosures[i];
    let ring = &path[..path.len() - 1];
    let n = ring.len();
    let local = |p| centers.iter().any(|&q| dist(p, q) < reach);
    let start = (0..n).find(|&j| local(ring[j]) && !local(ring[(j + n - 1) % n]))?;
    let old: Vec<_> = ring
        .iter()
        .cycle()
        .skip(start)
        .copied()
        .take_while(|&p| local(p))
        .collect();
    if old.len() < 2
        || old.len() >= n
        || e.gates
            .iter()
            .any(|&p| old.windows(2).any(|w| g::distance(p, w[0], w[1]).0 < 18.))
    {
        return None;
    }
    let width = e.curtain_width_m.max(6.);
    let pad = width + 5.;
    let mut pts = old.clone();
    for p in &group.points {
        for x in [-pad, pad] {
            for y in [-pad, pad] {
                pts.push(pt(p.x + x, p.y + y));
            }
        }
    }
    let mut hull = wall_audit::hull(&pts);
    if g::signed(ring) < 0. {
        hull.reverse();
    }
    let a = hull.iter().position(|&k| k == 0)?;
    let b = hull.iter().position(|&k| k == old.len() - 1)?;
    let run: Vec<_> = hull
        .iter()
        .cycle()
        .skip(a)
        .take((b + hull.len() - a) % hull.len() + 1)
        .map(|&k| pts[k])
        .collect();
    let arc = g::simplify(&run, 1., |_| false);
    let len = |s: &[Point]| s.windows(2).map(|w| dist(w[0], w[1])).sum::<f64>();
    let original = len(&old);
    if len(&arc) > original * 1.12 + 6. || arc.windows(2).any(|w| dist(w[0], w[1]) < 5.) {
        return None;
    }
    let next = Shape {
        outer: arc
            .iter()
            .copied()
            .chain(
                ring.iter()
                    .cycle()
                    .skip(start + old.len())
                    .take(n - old.len())
                    .copied(),
            )
            .collect(),
        holes: vec![],
    };
    let added = g::area(&next) - g::signed(ring).abs();
    if added <= 1.
        || added > (group.occupied * 5. + 1200.).min(original * 36.)
        || !g::simple(&next)
        || group.points.iter().any(|&p| !g::contains(&next, p))
        || old.iter().any(|&p| {
            !g::contains(&next, p) && !arc.windows(2).any(|w| g::distance(p, w[0], w[1]).0 < JOIN)
        })
    {
        return None;
    }
    let grade = layout
        .config
        .as_ref()
        .map_or(0.25, |c| c.max_street_grade.max(0.15));
    for w in arc.windows(2) {
        let (p, q) = (w[0], w[1]);
        let u = dir(p, q);
        let normal = (-u.1, u.0);
        if [-width, 0., width]
            .into_iter()
            .any(|v| !routing::segment_clear(surface, add(p, normal, v), add(q, normal, v), grade))
            || grid
                .query(
                    (p.x.min(q.x), p.y.min(q.y), p.x.max(q.x), p.y.max(q.y)),
                    width,
                )
                .into_iter()
                .any(|k| {
                    let b = &lots[k];
                    g::contains(b, p)
                        || b.outer
                            .iter()
                            .zip(b.outer.iter().cycle().skip(1))
                            .any(|(&r, &s)| junction(p, q, r, s).2 < width * 0.5)
                })
            || layout.streets.iter().any(|s| {
                s.role != "wall-lane"
                    && s.path.windows(2).enumerate().any(|(k, t)| {
                        junction(p, q, t[0], t[1]).2 < width + network::width(s, k) * 0.5
                    })
            })
            || layout.enclosures.iter().enumerate().any(|(j, o)| {
                j != i
                    && o.path
                        .windows(2)
                        .any(|w| junction(p, q, w[0], w[1]).2 < width + o.curtain_width_m)
            })
            || layout
                .programme
                .iter()
                .flat_map(|p| &p.reservations)
                .filter_map(|r| layout.blocks.get(r.block))
                .any(|b| {
                    g::contains(&b.shape, p)
                        || b.shape
                            .outer
                            .iter()
                            .zip(b.shape.outer.iter().cycle().skip(1))
                            .any(|(&r, &s)| junction(p, q, r, s).2 < width)
                })
        {
            return None;
        }
    }
    Some(closed(&next.outer))
}
