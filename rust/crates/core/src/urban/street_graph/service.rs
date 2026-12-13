//! Retained travel network. Its geometry refers to the original drawing, so a
//! later trim or gate edit can split and reorder streets without transferring
//! the protection to an unrelated street. No original position can create a
//! junction in a revised drawing.
use super::{StreetGraph, distance, private};
use crate::urban::{Layout, Point, geometry as g, network::Key};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap};
use std::sync::Arc;

#[derive(Debug)]
pub struct Backbone {
    // Compressed graph. Only junctions, terminals and changes of chain are
    // nodes. Geometric samples contribute their arclength, not routing nodes.
    nodes: Vec<Point>,
    links: Vec<Vec<(usize, u64, usize)>>,
    trunk: HashMap<Key, Vec<(Point, Point)>>,
}

fn cell(p: Point) -> Key {
    ((p.x / 16.).floor() as i64, (p.y / 16.).floor() as i64)
}

fn midpoint(a: Point, b: Point) -> Point {
    Point {
        x: (a.x + b.x) * 0.5,
        y: (a.y + b.y) * 0.5,
    }
}

impl Backbone {
    fn nearest(&self, p: Point) -> Option<usize> {
        (0..self.nodes.len())
            .filter(|&i| !self.links[i].is_empty())
            .min_by(|&a, &b| distance(p, self.nodes[a]).total_cmp(&distance(p, self.nodes[b])))
    }

    /// One shared search from the centre(s), or from all arterial connections.
    fn paths(&self, sources: impl IntoIterator<Item = usize>) -> Vec<Option<(usize, usize)>> {
        let mut via = vec![None; self.nodes.len()];
        let mut d = vec![u64::MAX; via.len()];
        let mut queue = BinaryHeap::new();
        for i in sources {
            if d[i] == 0 {
                continue;
            }
            d[i] = 0;
            queue.push(Reverse((0, i)));
        }
        while let Some(Reverse((cost, i))) = queue.pop() {
            if d[i] != cost {
                continue;
            }
            for &(j, metres, edge) in &self.links[i] {
                let next = cost.saturating_add(metres);
                if next < d[j] {
                    d[j] = next;
                    via[j] = Some((i, edge));
                    queue.push(Reverse((next, j)));
                }
            }
        }
        via
    }

    fn keep(&mut self, a: Point, b: Point) {
        let n = (distance(a, b) / 8.).ceil().max(1.) as usize;
        let mut last = None;
        for i in 0..=n {
            let at = cell(super::lerp(a, b, i as f64 / n as f64));
            if last != Some(at) {
                self.trunk.entry(at).or_default().push((a, b));
                last = Some(at);
            }
        }
    }

    /// Only protect the same alignment. A short street across the corridor
    /// or an adjacent private entrance cannot inherit a through journey.
    pub(in crate::urban) fn carries(&self, a: Point, b: Point) -> bool {
        let m = midpoint(a, b);
        let (x, y) = cell(m);
        let length = distance(a, b);
        if length < 0.001 {
            return false;
        }
        for u in x - 1..=x + 1 {
            for v in y - 1..=y + 1 {
                if let Some(spans) = self.trunk.get(&(u, v))
                    && spans.iter().any(|&(p, q)| {
                        let cross = ((b.x - a.x) * (q.y - p.y) - (b.y - a.y) * (q.x - p.x)).abs();
                        cross < 0.01 * length * distance(p, q) && g::distance(m, p, q).0 < 0.02
                    })
                {
                    return true;
                }
            }
        }
        false
    }
}

pub(in crate::urban) fn prepare(layout: &mut Layout) {
    let Some(structure) = &layout.structure else {
        return;
    };
    let relevant = |role: &str| {
        matches!(
            role,
            "bridge" | "ford" | "causeway" | "regional" | "outbound"
        )
    };
    if layout.streets.is_empty()
        || layout.enclosures.is_empty() && !layout.streets.iter().any(|s| relevant(&s.role))
    {
        return;
    }
    let raw = StreetGraph::load(&layout.streets, 160.);
    let mut plan = Backbone {
        nodes: raw.nodes.iter().map(|n| n.p).collect(),
        links: vec![vec![]; raw.nodes.len()],
        trunk: HashMap::new(),
    };
    let mut entrances = vec![];
    let mut landings = vec![];
    let mut artery = vec![];
    for (i, e) in raw.edges.iter().enumerate() {
        let chain = &raw.chains[e.chain as usize];
        let street = &layout.streets[chain.source as usize];
        if private(street)
            || matches!(
                street.role.as_str(),
                "wall-lane" | "stairs" | "port-stairs" | "pier" | "mole"
            )
        {
            continue;
        }
        let [a, b] = e.ends.map(|n| n as usize);
        let mut prev = plan.nodes[a];
        let mut length = 0.;
        for p in e.shape.iter().copied().chain([plan.nodes[b]]) {
            length += distance(prev, p);
            prev = p;
        }
        if relevant(&chain.role) || chain.rank <= 1 {
            artery.extend([a, b]);
        }
        // A bridge cannot prove its own access. Start a land journey on
        // each bank, and never route through the middle of a deck.
        if chain.level != 0 {
            landings.extend([a, b]);
            continue;
        }
        if matches!(
            chain.role.as_str(),
            "regional" | "outbound" | "ford" | "causeway"
        ) {
            entrances.extend([a, b]);
        }
        let cost = (length * 1000.).round() as u64;
        plan.links[a].push((b, cost, i));
        plan.links[b].push((a, cost, i));
    }
    let mut hubs = vec![layout.center];
    hubs.extend(structure.centers.iter().map(|c| c.point));
    let centers: Vec<_> = hubs.iter().filter_map(|&p| plan.nearest(p)).collect();
    let mut kept = vec![false; raw.edges.len()];
    let trace = |via: &[Option<(usize, usize)>], mut i: usize, seen: &mut [bool]| {
        while let Some((j, e)) = via[i] {
            if seen[e] {
                break;
            }
            seen[e] = true;
            i = j;
        }
    };
    let via = plan.paths(centers.iter().copied());
    for i in entrances {
        trace(&via, i, &mut kept);
    }
    // A gate only gets structural status if there is an actual arterial
    // junction at the aperture. An isolated lane cannot justify a gate.
    for &p in layout.enclosures.iter().flat_map(|e| &e.gates) {
        if let Some(&i) = artery
            .iter()
            .filter(|&&i| distance(p, plan.nodes[i]) < 8.)
            .min_by(|&&i, &&j| distance(p, plan.nodes[i]).total_cmp(&distance(p, plan.nodes[j])))
        {
            trace(&via, i, &mut kept);
        }
    }
    if !landings.is_empty() {
        let mut bank = vec![false; kept.len()];
        let mut on_deck = vec![false; plan.nodes.len()];
        for &i in &landings {
            on_deck[i] = true;
        }
        // Bridge nodes alone must not qualify as destinations.
        let via = plan.paths(
            centers
                .into_iter()
                .chain(artery.into_iter().filter(|&i| !on_deck[i])),
        );
        for i in landings {
            trace(&via, i, &mut bank);
        }
        for (used, b) in kept.iter_mut().zip(bank) {
            *used |= b;
        }
    }
    for (e, keep) in raw.edges.iter().zip(kept) {
        if !keep {
            continue;
        }
        let [a, b] = e.ends.map(|n| plan.nodes[n as usize]);
        let mut prev = a;
        for p in e.shape.iter().copied().chain([b]) {
            plan.keep(prev, p);
            prev = p;
        }
    }
    if let Some(s) = &mut layout.structure {
        s.backbone = Some(Arc::new(plan));
    }
}
