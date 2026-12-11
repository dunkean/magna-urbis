//! Index curtain segments and build street ribbons for clearance and causeways.

use super::wall_index::Near;
use crate::urban::{Point, Shape, Street, geometry as g, par};

/// Width a street will have once the network hierarchy has re-ranked it
/// (`network::hierarchy` widens through routes after this stage): a street
/// crossing the curtain becomes an arterial gate street.
pub(super) fn final_width(s: &Street, i: usize, crossing: bool, predicted: &Predicted) -> f64 {
    let w = s.widths.get(i).or(s.widths.first()).copied().unwrap_or(4.0);
    if !matches!(
        s.role.as_str(),
        "street" | "lane" | "radial" | "ring" | "market" | "gate-street" | "processional"
    ) {
        return w;
    }
    let rank = if crossing {
        s.rank.min(predicted.arterial)
    } else {
        s.rank
    };
    w.max(predicted.widths[rank.min(4)])
}
/// Rank widths the later hierarchy applies (`network::rank_widths` × the
/// gate-street factor) and the arterial rank for this population.
#[derive(Clone, Copy)]
pub(in super::super) struct Predicted {
    pub widths: [f64; 5],
    pub arterial: usize,
    /// Smallest dwelling lot the culture admits (frontage, depth, m): a
    /// faubourg lean-to is laid at least this size, so it can be built.
    pub dwelling: [f64; 2],
}
/// Street ribbons (+1 m) within `reach` of the curtain.
pub(super) fn street_clear(
    path: &[Point],
    streets: &[Street],
    reach: f64,
    predicted: &Predicted,
) -> Vec<Shape> {
    let queries = streets.iter().map(|s| s.path.len().saturating_sub(1)).sum();
    let near = Near::with_queries(path, reach, queries);
    let runs: Vec<(Vec<Point>, Vec<f64>)> = streets
        .iter()
        .filter(|s| s.role != "wall-lane")
        .flat_map(|s| {
            let mut runs = vec![];
            let (mut pts, mut ws): (Vec<Point>, Vec<f64>) = (vec![], vec![]);
            let crossing = s.path.windows(2).any(|w| near.distance(w[0], w[1]) == 0.0);
            let w = |i: usize| final_width(s, i, crossing, predicted) + 1.0;
            for i in 0..s.path.len().saturating_sub(1) {
                if near.distance(s.path[i], s.path[i + 1]).is_finite() {
                    if pts.is_empty() {
                        pts.push(s.path[i]);
                        ws.push(w(i));
                    }
                    pts.push(s.path[i + 1]);
                    ws.push(w(i + 1));
                } else if !pts.is_empty() {
                    runs.push((std::mem::take(&mut pts), std::mem::take(&mut ws)));
                }
            }
            if pts.len() >= 2 {
                runs.push((pts, ws));
            }
            runs
        })
        .collect();
    par::map(&runs, |_, (p, w)| g::ribbon(p, w))
        .into_iter()
        .flatten()
        .collect()
}

type StreetSegment = (Point, Point, f64);

/// Near-curtain street segments (with half widths) and their clearance
/// ribbons. An inside segment is omitted from the ribbons when its width
/// cannot reach the curtain. Both consumers share the distance measurement.
pub(super) fn near_streets(
    path: &[Point],
    streets: &[&Street],
    reach: f64,
    inner: &Shape,
) -> (Vec<Shape>, Vec<StreetSegment>) {
    let queries = streets.iter().map(|s| s.path.len().saturating_sub(1)).sum();
    let near = Near::with_queries(path, reach, queries);
    let measured = par::map(streets, |_, s| {
        let mut runs = vec![];
        let mut segments = vec![];
        let (mut pts, mut ws): (Vec<Point>, Vec<f64>) = (vec![], vec![]);
        let width = |i| s.widths.get(i).or(s.widths.first()).copied().unwrap_or(4.0);
        for (i, w) in s.path.windows(2).enumerate() {
            let (a, b) = (w[0], w[1]);
            let d = near.distance(a, b);
            let mut wanted = false;
            if d.is_finite() {
                segments.push((a, b, width(i) * 0.5));
                wanted = d <= (width(i) + 1.0).max(width(i + 1) + 1.0) * 0.5 + 1.0
                    || !g::contains(inner, a)
                    || !g::contains(inner, b);
            }
            if wanted {
                if pts.is_empty() {
                    pts.push(a);
                    ws.push(width(i) + 1.0);
                }
                pts.push(b);
                ws.push(width(i + 1) + 1.0);
            } else if !pts.is_empty() {
                runs.push((std::mem::take(&mut pts), std::mem::take(&mut ws)));
            }
        }
        if pts.len() >= 2 {
            runs.push((pts, ws));
        }
        (runs, segments)
    });
    let mut runs = Vec::new();
    let mut segments = Vec::new();
    for (street_runs, street_segments) in measured {
        runs.extend(street_runs);
        segments.extend(street_segments);
    }
    let ribbons = par::map(&runs, |_, (p, w)| g::ribbon(p, w))
        .into_iter()
        .flatten()
        .collect();
    (ribbons, segments)
}
