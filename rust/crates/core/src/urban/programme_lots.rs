//! Spare cadastral cells belong to an occupied property, not to nobody.
use crate::urban::{Layout, Parcel, Partition, Shape, geometry as g, roles};
use std::collections::{BTreeMap, BTreeSet, HashMap};

use super::adjacency::{graph, shared};

pub(super) fn consolidate(layout: Option<&Layout>, part: &mut Partition) {
    consolidate_cadastre(layout, part, &BTreeSet::new());
}

pub(super) fn consolidate_cadastre(layout: Option<&Layout>, part: &mut Partition, kept: &BTreeSet<String>) {
    let Some(mut pr) = part.programme.take() else { return };
    if roles::is_isolated(&pr.context.intent) {
        part.programme = Some(pr);
        return;
    }
    let allocations: HashMap<_, _> = pr.allocations.iter().map(|a| (a.parcel_id.as_str(), a)).collect();
    // Circuits indexed by ordinate (same even/odd arithmetic as `contains`): a town wall has thousands of vertices.
    let rings: Vec<_> = layout.into_iter().flat_map(|l| &l.enclosures).map(|e|g::ContainmentIndex::new(&Shape { outer:e.path.clone(),holes:vec![] })).collect();
    let inside = |p: &Parcel| rings.iter().any(|r|r.contains(g::interior_point(&p.shape)));
    let wall_land: Vec<_> = part.parcels.iter().map(|p|p.use_kind == "reserve" && p.reason == "reserve" && inside(p)).collect();
    let ids: HashMap<_, _> = part.parcels.iter().enumerate().map(|(i,p)| (p.id.as_str(), i)).collect();
    let mut neighbours = vec![vec![]; part.parcels.len()];
    for edge in &pr.adjacency {
        if let (Some(&a), Some(&b)) = (ids.get(edge.a.as_str()), ids.get(edge.b.as_str())) {
            // A wall remnant may cross a block boundary. It can only change
            // its owner within the same side of a structural redraw.
            if part.parcels[a].block != part.parcels[b].block && kept.contains(&edge.a) != kept.contains(&edge.b) {
                continue;
            }
            neighbours[a].push(b);
            neighbours[b].push(a);
        }
    }
    let spare: Vec<bool> = part.parcels.iter().enumerate().map(|(i,p)| {
        let locked = part.config.as_ref().is_some_and(|c| c.overrides.parcels.contains_key(&p.id));
        let owned = p.use_kind == "garden" && p.access.as_ref().is_some_and(|a| a.kind == "attached")
            && p.parent_ids.iter().any(|id| allocations.get(id.as_str()).is_some_and(|a| !a.role.starts_with("open.")));
        !locked && !owned && (p.family != "reserve" || wall_land[i]) && !matches!(p.reason.as_str(), "camp-open" | "camp-centre" | "intentional-garden")
            && allocations.get(p.id.as_str()).map_or(
                wall_land[i] || matches!(p.use_kind.as_str(), "plot" | "compound" | "garden" | "residual"),
                |a| a.role == "open.garden")
    }).collect();
    let mut owners: Vec<Option<usize>> = part.parcels.iter().enumerate().map(|(i,p)| {
        allocations.get(p.id.as_str()).filter(|a| !a.role.starts_with("open.")
            && !matches!(a.function.as_str(), "market" | "common")).map(|_| i).or_else(|| {
                if !p.access.as_ref().is_some_and(|a|a.kind == "attached") { return None; }
                p.parent_ids.iter().find_map(|id| allocations.get(id.as_str()).filter(|a| !a.role.starts_with("open.")
                    && !matches!(a.function.as_str(),"market"|"common")).and_then(|_|ids.get(id.as_str()).copied()))
            })
    }).collect();
    // A wall remnant may extend an existing public place along a real edge.
    for i in 0..owners.len() {
        if wall_land[i] && owners[i].is_none() {
            owners[i] = neighbours[i].iter().copied().find(|&j|allocations.get(part.parcels[j].id.as_str()).is_some_and(|a|a.role != "open.garden"));
        }
    }
    let eligible: Vec<_> = part.parcels.iter().zip(&spare)
        .map(|(p, &spare)| spare || matches!(p.use_kind.as_str(), "court" | "path")).collect();
    propagate_owners(&mut owners, &neighbours, &eligible,
        |i, j| part.parcels[i].block == part.parcels[j].block || wall_land[i] || wall_land[j],
        |i, j| shared(&part.parcels[i].shape, &part.parcels[j].shape));
    let fields: BTreeSet<_> = (0..spare.len()).filter(|&i|layout.is_some() && spare[i] && owners[i].is_none() && !inside(&part.parcels[i]))
        .map(|i|part.parcels[i].id.clone()).collect();
    drop(allocations);
    let mut groups: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for i in 0..spare.len() {
        if spare[i] && let Some(owner) = owners[i] { groups.entry(owner).or_default().push(i); }
    }
    let mut removed = BTreeSet::new();
    let mut redirects = HashMap::new();
    // An owner is never a spare cell, so every group reads only lots no other
    // group changes: the unions are computed up front, in parallel, in group order.
    let groups: Vec<(usize, Vec<usize>)> = groups.into_iter().collect();
    let unions: Vec<Vec<Shape>> = super::super::par::map(&groups, |_, (owner, cells)| {
        // Final reconciliation attaches new yards without re-cutting the house.
        if layout.is_none() || cells.iter().any(|&i|wall_land[i]) {
            let shapes: Vec<_> = std::iter::once(part.parcels[*owner].shape.clone())
                .chain(cells.iter().map(|&i| part.parcels[i].shape.clone())).collect();
            g::union(&shapes)
        } else { vec![] }
    });
    for ((owner, cells), merged) in groups.into_iter().zip(unions) {
        if merged.len() == 1 {
            let ids: Vec<_> = cells.iter().map(|&i| part.parcels[i].id.clone()).collect();
            let root = &mut part.parcels[owner];
            // Keep the house's access and admission witness at their original place.
            root.shape = merged.into_iter().next().unwrap();
            root.parent_ids.extend(ids.iter().cloned());
            root.provenance.push("occupied-yard-merge".into());
            for id in ids {
                redirects.insert(id.clone(), root.id.clone());
                removed.insert(id);
            }
        } else {
            let id = part.parcels[owner].id.clone();
            for i in cells {
                let p = &mut part.parcels[i];
                p.use_kind = "garden".into();
                p.reason = "attached-rear-land".into();
                p.parent_ids = vec![id.clone()];
                p.access = Some(super::super::ParcelAccess { kind:"attached".into(), street:None, front_length:0. });
            }
        }
    }
    part.parcels.retain(|p| !removed.contains(&p.id));
    pr.allocations.retain(|a| !removed.contains(&a.parcel_id));
    for p in &mut part.parcels {
        if p.reason == "attached-rear-land" {
            p.front = None;
            p.contacts.clear();
            p.access = Some(super::super::ParcelAccess { kind:"attached".into(), street:None, front_length:0. });
            for id in &mut p.parent_ids {
                if let Some(owner) = redirects.get(id) { *id = owner.clone(); }
            }
        }
    }
    // A fringe row that the bounded programme cannot build stays whole field.
    let mut open: BTreeMap<usize,Vec<Parcel>> = BTreeMap::new();
    part.parcels.retain(|p| {
        if fields.contains(&p.id) { open.entry(p.block).or_default().push(p.clone()); false } else { true }
    });
    pr.allocations.retain(|a|!fields.contains(&a.parcel_id));
    // Each block's field union is its own: in parallel, kept in block order.
    let open: Vec<Vec<Parcel>> = open.into_values().collect();
    let fields_shapes: Vec<Vec<Shape>> = super::super::par::map(&open, |_, cells| {
        let shapes = g::union(&cells.iter().map(|p|p.shape.clone()).collect::<Vec<_>>());
        if shapes.is_empty() { cells.iter().map(|p|p.shape.clone()).collect() } else { shapes }
    });
    for (cells, shapes) in open.iter().zip(fields_shapes) {
        for (i,shape) in shapes.into_iter().enumerate() {
            let mut p = cells[0].clone();
            p.id = format!("{}/field/{i}",p.id);
            p.parent_ids = cells.iter().map(|p|p.id.clone()).collect();
            p.shape = shape;
            p.use_kind = "reserve".into();
            p.family = "reserve".into();
            p.reason = "fringe-field".into();
            p.front = None;
            p.contacts.clear();
            p.envelope = None;
            p.rank = 99;
            p.access = Some(super::super::ParcelAccess {kind:"reserved".into(),street:None,front_length:0.});
            p.provenance.push("unparcelled-fringe".into());
            part.parcels.push(p);
        }
    }
    // Disconnected open land is a declared garden, not an unused housing plot.
    let gardens: BTreeSet<_> = pr.allocations.iter().filter(|a| a.role == "open.garden").map(|a|a.parcel_id.as_str()).collect();
    for p in &mut part.parcels {
        if gardens.contains(p.id.as_str()) {
            p.use_kind = "garden".into();
            if p.reason != "attached-rear-land" { p.reason = "public-garden".into(); }
        }
    }
    // The open land a circuit keeps as a common reads as one.
    let commons: BTreeSet<_> = pr.allocations.iter()
        .filter(|a| a.role == "open.common" && a.demand_id.ends_with("/demand/enclosed-open")).map(|a| a.parcel_id.as_str()).collect();
    for p in &mut part.parcels {
        if commons.contains(p.id.as_str()) {
            p.use_kind = "common".into();
            p.reason = "enclosed-common".into();
        }
    }
    for d in pr.demands.iter_mut().filter(|d| d.role == "open.garden") {
        d.requested = pr.allocations.iter().filter(|a| a.demand_id == d.id).map(|a| a.capacity).sum();
        d.target_area = d.requested;
        d.parcel_capacity = d.requested;
        d.deficit = d.requested;
    }
    pr.adjacency = graph(part).0;
    part.programme = Some(pr);
}

/// Shared courts can carry a compound's owner into its rear land. An
/// unassigned lot only becomes reachable when a neighbour gets an owner.
/// Advance one frontier per original synchronous round, retaining the same
/// neighbour tie-breaks, including which of two owners first reaches a lot.
fn propagate_owners(
    owners: &mut [Option<usize>],
    neighbours: &[Vec<usize>],
    eligible: &[bool],
    connected: impl Fn(usize, usize) -> bool + Sync,
    overlap: impl Fn(usize, usize) -> f64 + Sync,
) {
    let mut frontier: Vec<_> = (0..eligible.len()).filter(|&i| eligible[i] && owners[i].is_none()
        && neighbours[i].iter().any(|&j| owners[j].is_some() && connected(i, j))).collect();
    let mut queued = vec![false; eligible.len()];
    for &i in &frontier { queued[i] = true; }
    while !frontier.is_empty() {
        let snapshot = &*owners;
        let next = super::super::par::map(&frontier, |_, &i| {
            let mut candidates = neighbours[i].iter().copied().filter(|&j| snapshot[j].is_some() && connected(i, j));
            let first = candidates.next().expect("frontier lots reach an owner");
            let best = if let Some(second) = candidates.next() {
                [first, second].into_iter().chain(candidates).map(|j| (j, overlap(i, j)))
                    .max_by(|(a, x), (b, y)| x.total_cmp(y).then_with(|| b.cmp(a))).unwrap().0
            } else { first };
            snapshot[best]
        });
        for (&i, owner) in frontier.iter().zip(next) { owners[i] = owner; }

        let mut later = Vec::new();
        for &j in &frontier {
            for &i in &neighbours[j] {
                if eligible[i] && !queued[i] && owners[i].is_none() && connected(i, j) {
                    queued[i] = true;
                    later.push(i);
                }
            }
        }
        later.sort_unstable();
        frontier = later;
    }
}

#[cfg(test)]
#[test]
fn yard_frontiers_match_synchronous_scans_with_ambiguous_and_unreachable_lots() {
    let mut neighbours = vec![Vec::new(); 80];
    for (a, b) in (0..73).map(|i| (i, i + 1)).chain([(12, 14), (42, 45), (7, 21), (15, 16), (75, 76), (76, 77)]) {
        neighbours[a].push(b);
        neighbours[b].push(a);
    }
    let connected = |a: usize, b: usize| !(a < 60 && b >= 60 || b < 60 && a >= 60);
    let overlap = |a: usize, b: usize| (((a + 2 * b) % 7) + 1) as f64;
    let eligible: Vec<_> = (0..neighbours.len()).map(|i| i != 62 && i != 23).collect();
    let mut expected = vec![None; neighbours.len()];
    expected[0] = Some(0);
    expected[61] = Some(61);
    expected[40] = Some(40);
    let mut actual = expected.clone();
    loop {
        let next: Vec<_> = (0..expected.len()).filter(|&i| eligible[i] && expected[i].is_none())
            .filter_map(|i| neighbours[i].iter().copied().filter(|&j| expected[j].is_some() && connected(i, j))
                .max_by(|&a, &b| overlap(i, a).total_cmp(&overlap(i, b)).then_with(|| b.cmp(&a)))
                .map(|j| (i, expected[j]))).collect();
        if next.is_empty() { break; }
        for (i, owner) in next { expected[i] = owner; }
    }
    propagate_owners(&mut actual, &neighbours, &eligible, connected, overlap);
    assert_eq!(actual, expected);
    assert_eq!(actual[8], Some(0));
    assert_eq!(actual[77], None);
}
