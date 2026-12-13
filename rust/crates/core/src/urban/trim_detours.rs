//! Only consider removing whole unoccupied stretches. A tessellation sample
//! cannot be the reason to break a road. Search the remaining live graph up
//! to the acceptable detour and stop. No path is a veto, including when the bound is reached.
use super::{Point, Seg, Street};
use crate::urban::network::private;
use std::{cmp::Reverse, collections::BinaryHeap};

struct Run {
    ends: [usize; 2],
    length: u64,
    pieces: Vec<usize>,
    through: bool,
    removable: bool,
    live: bool,
}

fn dist(p: Point, q: Point) -> f64 {
    (p.x - q.x).hypot(p.y - q.y)
}

pub(super) fn prune(
    streets: &[Street],
    segs: &mut [Seg],
    pos: &[Point],
    adj: &[Vec<usize>],
    anchored: &[bool],
    abutment: &[bool],
    contacts: &[Vec<usize>],
    center: Point,
) {
    let n = pos.len();
    let mut stop = vec![false; n];
    let mut useful = vec![false; n];
    let can = |s: &Seg| s.prunable && !s.exit && !s.lined && !s.serves;
    let public = |s: &Seg| {
        !private(&streets[s.street])
            && !matches!(
                streets[s.street].role.as_str(),
                "stairs" | "wall-lane" | "port-stairs" | "pier" | "mole"
            )
    };
    for v in 0..n {
        useful[v] = anchored[v] || abutment[v];
        let mut count = 0;
        let mut mode = None;
        for &k in &adj[v] {
            let s = &segs[k];
            if !s.alive {
                continue;
            }
            count += 1;
            let state = (can(s), public(s));
            if mode.replace(state).is_some_and(|prev| prev != state) {
                stop[v] = true;
            }
            stop[v] |= !contacts[k].is_empty();
            useful[v] |= !can(s) || !contacts[k].is_empty();
        }
        stop[v] |= count != 2 || anchored[v] || abutment[v];
    }
    let mut incident = vec![vec![]; n];
    let mut seen = vec![false; segs.len()];
    let mut runs = Vec::new();
    // Start at real junctions. Process pure cycles in the second pass.
    for start in (0..n).filter(|&v| stop[v]).chain(0..n) {
        for &first in &adj[start] {
            if seen[first] || !segs[first].alive {
                continue;
            }
            let mut pieces = vec![];
            let (mut v, mut k) = (start, first);
            let mut length = 0.;
            let mut removable = can(&segs[k]);
            loop {
                let s = &segs[k];
                seen[k] = true;
                pieces.push(k);
                removable &= contacts[k].is_empty();
                let next = if v == s.a { s.b } else { s.a };
                length += dist(pos[v], pos[next]);
                v = next;
                if stop[v] || v == start {
                    break;
                }
                let Some(&j) = adj[v].iter().find(|&&j| segs[j].alive && !seen[j]) else {
                    break;
                };
                k = j;
            }
            incident[start].push(runs.len());
            incident[v].push(runs.len());
            runs.push(Run {
                ends: [start, v],
                length: (length * 1000.).round() as u64,
                pieces,
                through: public(&segs[first]),
                removable,
                live: true,
            });
        }
    }
    // A disconnected component without any source of demand may disappear.
    let mut stack: Vec<_> = (0..n).filter(|&v| stop[v] && useful[v]).collect();
    while let Some(v) = stack.pop() {
        for &k in &incident[v] {
            for j in runs[k].ends {
                if !useful[j] {
                    useful[j] = true;
                    stack.push(j);
                }
            }
        }
    }
    let mut candidates: Vec<_> = runs
        .iter()
        .enumerate()
        .filter(|(_, r)| r.removable)
        .map(|(i, r)| {
            let [a, b] = r.ends;
            (
                Reverse((dist(center, pos[a]) + dist(center, pos[b])) as u64),
                i,
            )
        })
        .collect();
    candidates.sort_unstable();
    let mut best = vec![u64::MAX; n];
    let mut touched = vec![];
    let mut queue = BinaryHeap::new();
    // Distances are millimetres. Keep a short missing section between useful
    // endpoints even if a nearby parallel alley could take the traffic.
    for (_, i) in candidates {
        let r = &runs[i];
        let [a, b] = r.ends;
        if abutment[a] || abutment[b] {
            continue;
        }
        let mut drop = a == b || !useful[a] && !useful[b];
        if !drop {
            // Even a short link may be a second copy of the same axis.
            // In that case the surviving path must cost no more at all.
            let limit = if r.through && r.length <= 15_000 {
                r.length
            } else {
                (2 * r.length + 20_000).min(r.length + 100_000)
            };
            best[a] = 0;
            touched.push(a);
            queue.push(Reverse((0u64, a)));
            while let Some(Reverse((cost, v))) = queue.pop() {
                if v == b {
                    drop = true;
                    break;
                }
                if cost != best[v] {
                    continue;
                }
                for &j in &incident[v] {
                    let t = &runs[j];
                    if i == j || !t.live || r.through && !t.through {
                        continue;
                    }
                    let to = if t.ends[0] == v { t.ends[1] } else { t.ends[0] };
                    let d = cost + t.length;
                    if d <= limit && d < best[to] {
                        if best[to] == u64::MAX {
                            touched.push(to);
                        }
                        best[to] = d;
                        queue.push(Reverse((d, to)));
                    }
                }
            }
            for v in touched.drain(..) {
                best[v] = u64::MAX;
            }
            queue.clear();
        }
        if drop {
            runs[i].live = false;
            for &k in &runs[i].pieces {
                segs[k].alive = false;
            }
        }
    }
}
