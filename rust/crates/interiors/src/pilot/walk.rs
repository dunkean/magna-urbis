//! Reuse MU's independent bare-floor walk after a workshop edit. The
//! application separately checks which doors lead to a usable courtyard
//! and which rooms are suitable for public circulation.
use crate::geometry::signed_area;
use crate::{Fault, Plan, Skew, Storey};

/// Indices in the editor, including negative-floor layouts before ground.
/// Decline unbounded drawings before allocating the walker's 15 cm grid.
pub fn check_edit(mut floors: Vec<Storey>, ground: usize) -> Result<Vec<(usize, usize)>, String> {
    if ground >= floors.len() || floors.len() > 24 {
        return Err("Invalid ground floor or too many levels".into());
    }
    let mut budget = 12000.0;
    for s in &mut floors {
        if s.rooms.is_empty() || s.rooms.len() > 128 || s.doors.len() > 256 {
            return Err("Empty floor or too many rooms or doors".into());
        }
        let mut bounds = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
        let mut vertices = 0;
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
    let upper = floors.split_off(ground);
    let mut below = floors;
    if ground > 0 {
        below.push(upper[0].clone());
        below.reverse();
        for f in below.iter_mut().flat_map(|s| &mut s.stairs) {
            std::mem::swap(&mut f.head, &mut f.foot);
        }
    }
    let mut issues = Vec::new();
    for (down, storeys) in [(false, upper), (true, below)] {
        if storeys.is_empty() {
            continue;
        }
        let plan = Plan {
            storeys,
            recipe: "workshop",
            attic: false,
            skew: Skew::Axis,
            fallback: 0,
            score: 0.,
            faults: vec![],
        };
        for fault in crate::check::walk(&plan) {
            if let Fault::Unreached { storey, room } = fault {
                if !down {
                    issues.push((ground + storey, room));
                } else if storey > 0 {
                    issues.push((ground - storey, room));
                }
            }
        }
    }
    Ok(issues)
}
