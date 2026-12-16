//! Travel from the occupied centre, on the inherited network only. Both
//! extension strategies use this one source of costs. Retain the identity of
//! the original streets even where loading the graph inserted a crossing.
use super::{Point, Street, StreetGraph, distance, foot, lerp, private};
use crate::urban::{Layout, Surface};
use std::cmp::Reverse;
use std::collections::BinaryHeap;

struct Span {
    a: Point,
    b: Point,
    cost: f64,
    left: f64,
    right: f64,
}

impl Span {
    fn at(&self, t: f64) -> f64 {
        (self.left + t * self.cost).min(self.right + (1.0 - t) * self.cost)
    }
}

pub(in crate::urban) struct Travel(Vec<Vec<Span>>);

fn rate(s: &Street) -> f64 {
    match s.role.as_str() {
        "regional" | "road" | "outbound" | "approach" | "gate-street" => 0.34,
        "bridge" | "causeway" | "ford" => 1.4,
        _ if s.rank <= 1 => 0.52,
        _ if s.rank == 2 => 0.84,
        _ => 1.18,
    }
}

impl Travel {
    pub(in crate::urban) fn new(layout: &Layout, surface: Surface<'_>) -> Self {
        let graph = StreetGraph::load(&layout.streets, 160.);
        let mut links = vec![vec![]; graph.nodes.len()];
        let mut spans = vec![];
        // Split the edge nearest the centre at its projection. Starting at
        // the nearer end would favour one end of a long through road.
        let mut seed = None;
        let mut best = f64::INFINITY;
        for e in &graph.edges {
            let host = graph.chains[e.chain as usize].source as usize;
            let s = &layout.streets[host];
            if private(s)
                || matches!(
                    s.role.as_str(),
                    "wall-lane" | "stairs" | "port-stairs" | "pier" | "mole"
                )
            {
                continue;
            }
            let mut u = e.ends[0] as usize;
            for k in 0..=e.shape.len() {
                let v = if k == e.shape.len() {
                    e.ends[1] as usize
                } else {
                    links.push(vec![]);
                    links.len() - 1
                };
                let (a, b) = (graph.point(e, k), graph.point(e, k + 1));
                let rise = if s.role == "bridge" {
                    0.
                } else {
                    (surface.height_at(a) - surface.height_at(b)).abs()
                };
                let cost = distance(a, b) * rate(s) + 2. * rise;
                let metres = (cost * 1000.).round() as u64;
                links[u].push((v, metres));
                links[v].push((u, metres));
                let (d, t, _) = foot(layout.center, a, b);
                // Prefer a main street to an adjacent minor cul-de-sac.
                let score = d + 6. * rate(s);
                if score < best && s.role != "bridge" {
                    best = score;
                    seed = Some((spans.len(), t));
                }
                spans.push((host, u, v, a, b, cost));
                u = v;
            }
        }
        let mut result = Self((0..layout.streets.len()).map(|_| vec![]).collect());
        let Some((root, t)) = seed else { return result };
        let (_, i, j, _, _, cost) = spans[root];
        let mut arrival = vec![u64::MAX; links.len()];
        let mut queue = BinaryHeap::new();
        for (u, length) in [(i, t * cost), (j, (1. - t) * cost)] {
            let at = (length * 1000.).round() as u64;
            arrival[u] = arrival[u].min(at);
            queue.push(Reverse((at, u)));
        }
        while let Some(Reverse((at, u))) = queue.pop() {
            if at != arrival[u] {
                continue;
            }
            for &(v, run) in &links[u] {
                let next = at.saturating_add(run);
                if next < arrival[v] {
                    arrival[v] = next;
                    queue.push(Reverse((next, v)));
                }
            }
        }
        for (id, (host, u, v, a, b, cost)) in spans.into_iter().enumerate() {
            if arrival[u] == u64::MAX {
                continue;
            }
            let left = arrival[u] as f64 / 1000.;
            let right = arrival[v] as f64 / 1000.;
            if id == root {
                let p = lerp(a, b, t);
                result.0[host].push(Span {
                    a,
                    b: p,
                    left,
                    right: 0.,
                    cost: t * cost,
                });
                result.0[host].push(Span {
                    a: p,
                    b,
                    left: 0.,
                    right,
                    cost: (1. - t) * cost,
                });
            } else {
                result.0[host].push(Span {
                    a,
                    b,
                    left,
                    right,
                    cost,
                });
            }
        }
        result
    }

    pub(in crate::urban) fn at(&self, host: usize, p: Point) -> Option<f64> {
        self.0[host]
            .iter()
            .filter_map(|s| {
                let (d, t, _) = foot(p, s.a, s.b);
                (d < 0.01).then(|| s.at(t))
            })
            .min_by(f64::total_cmp)
    }

    /// The flood receives samples from actual, reachable structural
    /// alignments only. It still pays to walk the last metres to a dry cell.
    pub(in crate::urban) fn spines(&self, layout: &Layout) -> Vec<(Point, f64)> {
        let mut seeds = vec![];
        for (s, spans) in layout.streets.iter().zip(&self.0) {
            if !matches!(
                s.role.as_str(),
                "regional" | "road" | "outbound" | "approach" | "gate-street" | "ring"
            ) && !(s.rank <= 1 && (layout.archetype == "street-village" || !layout.enclosures.is_empty()))
            {
                continue;
            }
            for span in spans {
                let n = (distance(span.a, span.b) / 24.).ceil().max(1.) as usize;
                for k in 0..=n {
                    let t = k as f64 / n as f64;
                    seeds.push((lerp(span.a, span.b, t), span.at(t)));
                }
            }
        }
        seeds
    }
}
