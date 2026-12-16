//! Modest changes within a public lane's existing right of way. A new
//! frontage can gain a little space at the curb. Preserve junctions,
//! widths at the ends, and access along every previously served boundary.
use super::{
    Layout, LayoutConfig, Network, Obstacles, Point, Street, Surface, Travel, distance, g, neighbours, parcels,
};
use crate::urban::{ParcelContact, network, programme::Reservation, routing};

/// Look for the full old interval, allowing a new vertex to split it.
fn served(old: &ParcelContact, after: &[ParcelContact]) -> bool {
    if old.length < 1e-6 {
        return true;
    }
    let project = |p: Point| {
        let x = p.x - old.a.x;
        let y = p.y - old.a.y;
        let dx = (old.b.x - old.a.x) / old.length;
        let dy = (old.b.y - old.a.y) / old.length;
        ((x * dx + y * dy).clamp(0., old.length), (x * dy - y * dx).abs())
    };
    let covered: f64 = after
        .iter()
        .filter(|f| f.street == old.street && f.kind == old.kind)
        .map(|f| {
            let (a, u) = project(f.a);
            let (b, v) = project(f.b);
            if u.max(v) < 1e-5 { (b - a).abs() } else { 0. }
        })
        .sum();
    covered + 1e-4 >= old.length
}

/// Never move a crossing even if it is implicit in two drawn polylines.
fn isolated(net: &Network, id: usize, a: Point, b: Point, p: Point, m: Point, q: Point) -> bool {
    let chord = |a, b| network::Segment {
        street: id,
        offset: 0,
        a,
        b,
    };
    net.near(p, q, 2.).into_iter().all(|i| {
        let s = net.segments[i];
        if s.street == id && s.a == a && s.b == b {
            return true;
        }
        let other = network::Segment {
            street: s.street,
            offset: 0,
            a: s.a,
            b: s.b,
        };
        [chord(p, q), chord(p, m), chord(m, q)]
            .into_iter()
            .all(|edge| network::crossings(edge, other).is_empty())
            && [p, m, q].into_iter().all(|x| g::distance(x, s.a, s.b).0 > 1.)
            && [s.a, s.b].into_iter().all(|x| g::distance(x, p, q).0 > 1.)
    })
}

#[allow(clippy::too_many_arguments)]
pub(in crate::urban::transition) fn adjust(
    l: &mut Layout,
    travel: &Travel,
    prefix: usize,
    cfg: &LayoutConfig,
    surface: Surface<'_>,
    mask: Option<&neighbours::Mask>,
    roads: &[Street],
    dense: &[usize],
    reserved: &[Reservation],
    adjusted: &mut std::collections::BTreeSet<usize>,
) {
    let mut lanes = vec![vec![]; prefix];
    let mut frontage = parcels::FrontageIndex::new(l);
    for &block in dense {
        if cfg
            .overrides
            .quarters
            .contains_key(&l.blocks[block].quarter.to_string())
        {
            continue;
        }
        let shape = &l.blocks[block].shape;
        for f in parcels::block_contacts_indexed(shape, l, &frontage) {
            if f.street < prefix && f.kind == "public" && f.length > 1. {
                let s = &l.streets[f.street];
                if matches!(s.role.as_str(), "lane" | "faubourg-lane") && s.rank >= 3 && s.path.len() == s.widths.len()
                {
                    lanes[f.street].push(f);
                }
            }
        }
    }
    if lanes.iter().all(Vec::is_empty) {
        return;
    }
    let mut fixed = vec![];
    fixed.extend(
        l.enclosures
            .iter()
            .flat_map(crate::urban::fortification::circuit_ground),
    );
    fixed.extend(roads.iter().flat_map(|s| g::ribbon(&s.path, &s.widths)));
    fixed.extend(reserved.iter().map(|r| r.shape.clone()));
    fixed.extend(l.blocks.iter().filter(|b| b.kind != "block").map(|b| b.shape.clone()));
    for id in cfg.overrides.quarters.keys().filter_map(|s| s.parse::<usize>().ok()) {
        if let Some(q) = l.quarters.get(id) {
            fixed.push(q.shape.clone());
        }
    }
    let fixed = Obstacles::new(fixed);
    let blocks = g::BoxGrid::new(l.blocks.iter().map(|b| g::bbox(&b.shape)).collect());
    let mut net = Network::default();
    for (i, s) in l.streets.iter().enumerate() {
        net.insert(i, s);
    }
    let mut budget = (1 + prefix / 150).min(4);
    let mut trials = budget * 3;
    'street: for (id, contacts) in lanes.iter().enumerate() {
        if contacts.is_empty() || adjusted.contains(&id) || reserved.iter().any(|r| r.street == id) {
            continue;
        }
        for k in 0..l.streets[id].path.len() - 1 {
            let s = &l.streets[id];
            let (a, b) = (s.path[k], s.path[k + 1]);
            let run = distance(a, b);
            if run < 7. || travel.at(id, a).is_none() {
                continue;
            }
            let point = |t: f64| Point {
                x: a.x + t * (b.x - a.x),
                y: a.y + t * (b.y - a.y),
            };
            let width = |t: f64| s.widths[k] + t * (s.widths[k + 1] - s.widths[k]);
            let (p, mid, q) = (point(0.18), point(0.5), point(0.82));
            let offset = (run * 0.027).min(0.30).min((width(0.5) - 2.2) * 0.4);
            if offset < 0.10 {
                continue;
            }
            let Some(f) = contacts
                .iter()
                .find(|f| g::distance(mid, f.a, f.b).0 < width(0.5) * 0.5 + 0.8)
            else {
                continue;
            };
            let sign = ((b.x - a.x) * (f.a.y - a.y) - (b.y - a.y) * (f.a.x - a.x)).signum();
            // Move away from the new frontage to leave room beside the
            // entrance. Its side of the bend remains continuously served.
            let m = Point {
                x: mid.x + sign * offset * (b.y - a.y) / run,
                y: mid.y - sign * offset * (b.x - a.x) / run,
            };
            let path = [p, m, q];
            // Taper the width so the whole bend stays inside the old strip.
            let widths = [width(0.18) - 0.04, width(0.5) - 2. * offset - 0.05, width(0.82) - 0.04];
            if widths.iter().any(|w| *w < 2.1)
                || !isolated(&net, id, a, b, p, m, q)
                || !routing::path_clear(surface, &path, cfg.max_lane_grade)
            {
                continue;
            }
            if g::ribbon(&[p, q], &[width(0.18) + 1.6, width(0.82) + 1.6])
                .iter()
                .any(|r| fixed.overlaps(r))
            {
                continue;
            }
            let original = Obstacles::new(g::ribbon(&[a, b], &[width(0.), width(1.)]));
            let band = g::ribbon(&path, &widths);
            if band.is_empty()
                || band.iter().any(|r| {
                    fixed.overlaps(r)
                        || mask.is_some_and(|mask| mask.refuses(&r.outer))
                        || original.subtract(r).iter().any(|s| g::area(s) > 0.001)
                })
            {
                continue;
            }
            let near = blocks.query((a.x.min(b.x), a.y.min(b.y), a.x.max(b.x), a.y.max(b.y)), 15.);
            let mut candidate = s.clone();
            candidate.path.splice(k + 1..k + 1, path);
            candidate.widths.splice(k + 1..k + 1, widths);
            let previous = std::mem::replace(&mut l.streets[id], candidate);
            let updated = parcels::FrontageIndex::new(l);
            let valid = near.iter().all(|&i| {
                let shape = &l.blocks[i].shape;
                let before = parcels::block_contacts_indexed(shape, l, &frontage);
                let after = parcels::block_contacts_indexed(shape, l, &updated);
                before.iter().all(|old| served(old, &after))
            });
            trials -= 1;
            if valid {
                frontage = updated;
                adjusted.insert(id);
                // Keep both alignments as obstacles for the next lane.
                net.insert(id, &l.streets[id]);
                budget -= 1;
                if budget == 0 || trials == 0 {
                    return;
                }
                continue 'street;
            }
            l.streets[id] = previous;
            if trials == 0 {
                return;
            }
        }
    }
}
