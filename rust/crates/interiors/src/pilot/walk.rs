//! Reuse MU's independent bare-floor walk after a workshop edit. The
//! application separately checks which doors lead to a usable courtyard
//! and which rooms are suitable for public circulation.
use crate::geometry::signed_area;
use crate::{Fault, OUTER_WALL, PARTITION, Storey};

/// Indices in the editor, including negative-floor layouts before ground.
/// Decline unbounded drawings before allocating the walker's 15 cm grid.
pub fn check_edit(
    mut floors: Vec<Storey>,
    ground: usize,
    partitions: &[f64],
) -> Result<Vec<(usize, usize)>, String> {
    if ground >= floors.len() || floors.len() > 24 {
        return Err("Invalid ground floor or too many levels".into());
    }
    let mut budget = 12000.0;
    let mut thickness = Vec::new();
    for (i, s) in floors.iter_mut().enumerate() {
        let outer = s.wall.unwrap_or(OUTER_WALL);
        let inner = partitions.get(i).copied().unwrap_or(PARTITION);
        if !(0.08..=1.5).contains(&outer) || !(0.04..=0.8).contains(&inner) {
            return Err("Invalid wall thickness".into());
        }
        thickness.push((outer, inner));
        if s.rooms.is_empty() || s.rooms.len() > 128 || s.doors.len() > 256 {
            return Err("Empty floor or too many rooms or doors".into());
        }
        let mut bounds = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        let mut vertices: usize = s
            .stairs
            .iter()
            .map(|f| f.outline.len())
            .chain(s.hearths.iter().map(|h| h.outline.len()))
            .sum();
        for r in &mut s.rooms {
            if r.outline.len() < 3 {
                return Err("Invalid room outline".into());
            }
            vertices += r.outline.len();
            for p in &r.outline {
                if !p.x.is_finite() || !p.y.is_finite() {
                    return Err("Non-finite room coordinates".into());
                }
                bounds.0 = bounds.0.min(p.x);
                bounds.1 = bounds.1.min(p.y);
                bounds.2 = bounds.2.max(p.x);
                bounds.3 = bounds.3.max(p.y);
            }
            // The walker's wall test probes the right side of each edge.
            if signed_area(&r.outline) < 0. {
                r.outline.reverse();
            }
        }
        let w = bounds.2 - bounds.0;
        let h = bounds.3 - bounds.1;
        budget -= (w + 1.) * (h + 1.);
        if vertices > 1024 || w.max(h) > 120. || budget < 0. {
            return Err("Drawing exceeds the walk grid budget".into());
        }
    }

    // The native checker starts at floor zero and follows ascending
    // flights. For the cellar walk the ground is the same, runs reverse.
    let mut issues = Vec::new();
    for fault in crate::check::walk_floors(&floors[ground..], &thickness[ground..]) {
        if let Fault::Unreached { storey, room } = fault {
            issues.push((ground + storey, room));
        }
    }
    if ground > 0 {
        floors[..=ground].reverse();
        thickness[..=ground].reverse();
        for f in floors[..=ground].iter_mut().flat_map(|s| &mut s.stairs) {
            std::mem::swap(&mut f.head, &mut f.foot);
        }
        for fault in crate::check::walk_floors(&floors[..=ground], &thickness[..=ground]) {
            if let Fault::Unreached { storey, room } = fault {
                if storey > 0 {
                    issues.push((ground - storey, room));
                }
            }
        }
    }
    Ok(issues)
}
