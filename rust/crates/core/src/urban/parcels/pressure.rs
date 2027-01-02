//! Smooth occupation pressure on the retained pedestrian network. No street,
//! reserve or wall is created or moved by this calculation.

use super::contacts::{Front, FrontageIndex, contact_records, frontages, retain_block_contacts};
use super::cut_geometry::{add, dot, length, scale, sub};
use crate::urban::{Layout, Morph, ParcelContact, Point, Shape};
use crate::urban::geometry::{SQUARE_SLACK, area};

use std::cmp::Reverse;
use std::collections::BinaryHeap;
use std::sync::Arc;

/// Land of all the blocks (m²).
pub(in crate::urban) fn block_land(layout: &Layout) -> f64 {
    layout.blocks.iter().map(|b| area(&b.shape)).sum()
}

fn for_layout(layout: &Layout, block_fronts: &[Vec<Front>]) -> Vec<f64> {
    let mut nodes = Vec::<Point>::new();
    // Node interning only (never iterated): a hash map gives the same ids.
    let mut ids = std::collections::HashMap::<(i64, i64), usize>::new();
    let mut graph = Vec::<Vec<(usize, f64)>>::new();
    let mut paths = Vec::new();
    let mut stations = Vec::new();
    for street in &layout.streets {
        let mut path = Vec::new();
        for &p in &street.path {
            let key = ((p.x * 1000.0).round() as i64, (p.y * 1000.0).round() as i64);
            let id = *ids.entry(key).or_insert_with(|| {
                let id = nodes.len();
                nodes.push(p);
                graph.push(Vec::new());
                id
            });
            path.push(id);
        }
        // A bridge has no building frontage, but carries access between its
        // banks. Excluding it here disconnected the far bank from the town's
        // sources, bypassing even the enclosed-land occupation floor.
        if street.role != "boundary" {
            for pair in path.windows(2) {
                let cost = length(sub(nodes[pair[0]], nodes[pair[1]]))
                    * if street.rank >= 3 { 1.15 } else { 1.0 };
                graph[pair[0]].push((pair[1], cost));
                graph[pair[1]].push((pair[0], cost));
            }
        }
        paths.push(path);
        // Same ascending additions as path[..=k].windows(2).sum(), once per
        // street instead of once per contact and segment (quadratic in a long
        // sampled street). Reusing the prefix does not reorder arithmetic.
        let mut prefix = vec![0.0];
        for pair in street.path.windows(2) {
            prefix.push(prefix.last().copied().unwrap() + length(sub(pair[1], pair[0])));
        }
        stations.push(prefix);
    }
    if nodes.is_empty() {
        return vec![0.0; layout.blocks.len()];
    }
    let mut distances = vec![f64::INFINITY; nodes.len()];
    let mut heap = BinaryHeap::new();
    let centers = layout
        .structure
        .as_ref()
        .map(|s| s.centers.iter().map(|c| c.point).collect::<Vec<_>>())
        .filter(|c| !c.is_empty())
        .unwrap_or_else(|| vec![layout.center]);
    let mut sources = Vec::new();
    for center in centers {
        let mut closest = None;
        for (si, street) in layout.streets.iter().enumerate() {
            if matches!(street.role.as_str(), "boundary" | "bridge") {
                continue;
            }
            for (k, segment) in street.path.windows(2).enumerate() {
                let d = sub(segment[1], segment[0]);
                let len = length(d);
                if len < 1e-7 {
                    continue;
                }
                let t = (dot(sub(center, segment[0]), d) / (len * len)).clamp(0.0, 1.0);
                let cost = length(sub(center, add(segment[0], scale_point(d, t))));
                if closest.is_none_or(|(old, _, _, _, _)| cost < old) {
                    closest = Some((cost, si, k, t, len));
                }
            }
        }
        if let Some((cost, si, k, t, len)) = closest {
            let before = stations[si][k];
            sources.push((si, before + len * t, cost));
            let factor = if layout.streets[si].rank >= 3 {
                1.15
            } else {
                1.0
            };
            for (id, along) in [(paths[si][k], len * t), (paths[si][k + 1], len * (1.0 - t))] {
                let value = cost + along * factor;
                if value < distances[id] {
                    distances[id] = value;
                    heap.push(Reverse((value.to_bits(), id)));
                }
            }
        }
    }
    while let Some(Reverse((bits, id))) = heap.pop() {
        let cost = f64::from_bits(bits);
        if cost > distances[id] {
            continue;
        }
        for &(other, length) in &graph[id] {
            let next = cost + length;
            if next < distances[other] {
                distances[other] = next;
                heap.push(Reverse((next.to_bits(), other)));
            }
        }
    }
    let drawn = layout.structure.as_ref().map_or(0.0, |s| s.metrics.block_area);
    let area = if drawn > 0.0 { drawn } else { block_land(layout) };
    let scale = (area / std::f64::consts::PI).sqrt().clamp(60.0, 600.0);
    // Pure per block: measured in parallel, returned in block order.
    super::super::par::map(&layout.blocks, |i, _| {
            let mut access = f64::INFINITY;
            for &Front { a, b, street, .. } in &block_fronts[i] {
                let midpoint = scale_point(add(a, b), 0.5);
                for (k, segment) in layout.streets[street].path.windows(2).enumerate() {
                    let direction = sub(segment[1], segment[0]);
                    let len = length(direction);
                    if len < 1e-7 {
                        continue;
                    }
                    let along = dot(sub(midpoint, segment[0]), direction) / len;
                    let at = along.clamp(0.0, len);
                    let aside = sub(midpoint, add(segment[0], scale_point(direction, at / len)));
                    // Every other term of the route is positive: a segment farther than
                    // the best access cannot improve it.
                    if dot(aside, aside) > access * access * SQUARE_SLACK {
                        continue;
                    }
                    let lateral = length(aside);
                    let ids = &paths[street];
                    let factor = if layout.streets[street].rank >= 3 {
                        1.15
                    } else {
                        1.0
                    };
                    let before = stations[street][k];
                    let direct = sources
                        .iter()
                        .filter(|&&(si, _, _)| si == street)
                        .map(|&(_, source, cost)| cost + (before + at - source).abs() * factor)
                        .fold(f64::INFINITY, f64::min);
                    let route = (distances[ids[k]] + at * factor)
                        .min(distances[ids[k + 1]] + (len - at) * factor)
                        .min(direct)
                        + lateral;
                    access = access.min(route);
                }
            }
            if !access.is_finite() {
                0.0
            } else {
                (0.12 + 0.88 * (-access / scale).exp()).clamp(0.0, 1.0)
            }
        })
}

// Keep the metric normalizer distinct from the parent's vector scale helper.
fn scale_point(p: Point, s: f64) -> Point {
    scale(p, s)
}

#[cfg(test)]
mod enclosure_tests {
    use crate::urban::Layout;

    #[test]
    fn enclosed_quarters_share_access_across_a_bridge() {
        let mut l: Layout = serde_json::from_value(serde_json::json!({
            "key":"bastide-banks","culture":"bastide","center":{"x":10.,"y":100.},
            "quarters":[],"warnings":[],
            "blocks":[{"shape":super::super::super::geometry::rectangle(10.,104.,80.,180.),"quarter":0,"kind":"block","zone":"middle","axis":{"x":1.,"y":0.}},
                {"shape":super::super::super::geometry::rectangle(140.,104.,210.,180.),"quarter":1,"kind":"block","zone":"middle","axis":{"x":1.,"y":0.}}],
            "streets":[{"path":[{"x":10.,"y":100.},{"x":80.,"y":100.}],"widths":[8.,8.],"rank":1,"role":"street"},
                {"path":[{"x":80.,"y":100.},{"x":140.,"y":100.}],"widths":[8.,8.],"rank":1,"role":"bridge"},
                {"path":[{"x":140.,"y":100.},{"x":210.,"y":100.}],"widths":[8.,8.],"rank":1,"role":"street"}],
            "enclosures":[{"kind":"wall","path":[{"x":0.,"y":80.},{"x":240.,"y":80.},{"x":240.,"y":200.},{"x":0.,"y":200.},{"x":0.,"y":80.}],"gates":[],"towers":[]}]
        })).unwrap();
        // Every supported crossing carries the same pedestrian access.
        for role in ["bridge", "ford", "causeway"] {
            l.streets[1].role = role.into();
            let pressure = super::super::occupation_pressures(&l);
            assert!(pressure[0] > pressure[1] && pressure[1] >= 0.65, "{role}: {pressure:?}");
        }
        l.streets[1].role = "bridge".into();
        l.center.x = 210.0;
        let pressure = super::super::occupation_pressures(&l);
        assert!(pressure[1] > pressure[0] && pressure[0] >= 0.65, "{pressure:?}");
        // The bridge still supplies no building frontage of its own.
        let on_deck = super::super::super::geometry::rectangle(90.,104.,130.,150.);
        assert!(super::super::block_contacts(&on_deck, &l).is_empty());
        let mut deck_block = l.blocks[0].clone();
        deck_block.shape = on_deck;
        l.blocks.push(deck_block);
        let (shared, contacts) = super::pressures_and_contacts(&l, &|_| {});
        assert_eq!(shared, super::occupation_pressures(&l));
        assert!(contacts[2].is_empty());
        assert!(!contacts[0].is_empty());
        for (block, contacts) in l.blocks.iter().zip(contacts) {
            let independent = super::super::block_contacts(&block.shape, &l);
            assert_eq!(serde_json::to_value(contacts).unwrap(), serde_json::to_value(independent).unwrap());
        }
        // A wall boundary is not a crossing; disconnected land must not gain
        // fictitious access merely because it stands inside an enclosure.
        l.center.x = 10.0;
        l.streets[1].role = "boundary".into();
        assert_eq!(super::super::occupation_pressures(&l)[1], 0.0);
    }

    #[test]
    fn serviced_walled_land_keeps_an_urban_gradient() {
        let mut l: Layout = serde_json::from_value(serde_json::json!({
            "key":"enclosed-density","culture":"chinese","center":{"x":10.,"y":0.},
            "quarters":[],"warnings":[],
            "blocks":[{"shape":super::super::super::geometry::rectangle(10.,4.,30.,24.),"quarter":0,"kind":"block","axis":{"x":1.,"y":0.}},
                {"shape":super::super::super::geometry::rectangle(140.,4.,160.,24.),"quarter":0,"kind":"block","axis":{"x":1.,"y":0.}}],
            "streets":[{"path":[{"x":0.,"y":0.},{"x":180.,"y":0.}],"widths":[8.,8.],"rank":1,"role":"street"}]
        })).unwrap();
        let open = super::super::occupation_pressures(&l);
        l.enclosures.push(serde_json::from_value(serde_json::json!({"kind":"wall","path":[
            {"x":0.,"y":-10.},{"x":180.,"y":-10.},{"x":180.,"y":40.},{"x":0.,"y":40.},{"x":0.,"y":-10.}],
            "gates":[],"towers":[]})).unwrap());
        let enclosed = super::super::occupation_pressures(&l);
        assert!(open[0] > open[1] && open[1] > 0., "{open:?}");
        assert!(enclosed[0] > enclosed[1] && enclosed[1] >= 0.65, "{enclosed:?}");
        assert!(enclosed[0]-enclosed[1] < open[0]-open[1]);
        l.enclosures[0].purpose = "citadel".into();
        assert_eq!(super::super::occupation_pressures(&l), open);
    }

    #[test]
    fn network_memo_preserves_raw_order_and_reacts_to_roads_and_outlines() {
        use super::*;

        let mut layout: Layout = serde_json::from_value(serde_json::json!({
            "key": "contact-replay", "culture": "roman", "center": {"x": 50.0, "y": 20.0},
            "quarters": [], "warnings": [],
            "blocks": [{"shape": crate::urban::geometry::rectangle(10.0, 24.0, 70.0, 38.0),
                "quarter": 0, "kind": "block", "zone": "middle", "axis": {"x": 1.0, "y": 0.0}}],
            "streets": [
                {"path": [{"x": 0.0, "y": 20.0}, {"x": 80.0, "y": 20.0}], "widths": [8.0, 8.0], "rank": 2, "role": "bridge"},
                {"path": [{"x": 0.0, "y": 20.0}, {"x": 80.0, "y": 20.0}], "widths": [8.0, 8.0], "rank": 1, "role": "derb"}
            ]
        })).unwrap();
        let _scope = crate::urban::probe_cache::Scope::open();
        let check = |layout: &Layout| {
            let network = network_facts(layout, &|_| {});
            let reference = FrontageIndex::new(layout);
            let fields = |fronts: &[Front]| fronts.iter().map(|f| (
                f.a.x.to_bits(), f.a.y.to_bits(), f.b.x.to_bits(), f.b.y.to_bits(),
                f.street, f.rank, f.gate, f.shared,
            )).collect::<Vec<_>>();
            let independent = frontages(&layout.blocks[0].shape, layout, &reference);
            let actual = fields(&network.fronts[0]);
            assert_eq!(actual, fields(&independent));
            actual
        };
        let first = check(&layout);
        assert!(!first.is_empty());
        layout.blocks[0].kind = "reserve".into();
        assert_eq!(check(&layout), first);
        layout.streets.swap(0, 1);
        assert_ne!(check(&layout), first);
        layout.blocks[0].shape = crate::urban::geometry::rectangle(10.0, 50.0, 70.0, 58.0);
        assert!(check(&layout).is_empty());
    }
}

/// Invariant (« gradient régulier »): density follows the access pressure
/// alone, the same curve in every zone, so no step appears where a core, a
/// ring or a faubourg quarter meets the next. Only a distant but fully urban
/// core (a metropolis, whose pedestrian normalizer is capped at 600 m) keeps
/// a floor, met smoothly by the pressure of an ordinary town's core; with the
/// `gradient` zone density the floor fades across a phase boundary (`zone_blend`).
pub(super) fn local(morph: &Morph, zone: &str, pressure: f64) -> f64 {
    super::super::zone_blend::floored(&morph.value["arch"], zone, pressure)
}

/// A zoned range read along the same gradient: the edge value at no
/// pressure, the core value at full pressure (planned tissues and villages
/// keep their zone's own range).
pub(super) fn graded(morph: &Morph, key: &str, zone: &str, pressure: f64, planned: bool) -> Option<[f64; 2]> {
    let has = |z: &str| morph.value[key][z].is_array();
    if planned || zone == "village" || !has("core") || !has("edge") { return None; }
    let (c, e, t) = (morph.range(key, "core"), morph.range(key, "edge"), local(morph, zone, pressure));
    Some([e[0] + (c[0] - e[0]) * t, e[1] + (c[1] - e[1]) * t])
}

pub(super) fn apply(
    morph: &mut Morph,
    pressure: f64,
    planned: bool,
    admission: Option<&super::super::culture::UrbanAdmissibility>,
) {
    let zone_pressure = super::super::zone_blend::pressure_by_zone(&morph.value["arch"], pressure);
    let variation = if planned { 0.22 } else { 1.0 };
    let adjust = |value: f64, lo: f64, hi: f64, local_pressure: f64| {
        value * (1.0 + variation * (lo + (hi - lo) * local_pressure - 1.0))
    };
    for (key, lo, hi) in [
        ("frontage", 1.35, 0.88),
        ("plotDepth", 1.0, 0.9),
        ("houseArea", 1.25, 0.95),
        ("coverage", 0.62, 1.03),
    ] {
        // Both endpoints come from the original range before any zone is edited.
        let center = morph.range(key, "core");
        let edge = morph.range(key, "edge");
        if let Some(zones) = morph.value[key].as_object_mut() {
            for (zone, range) in zones.iter_mut() {
                let local_pressure = zone_pressure(zone);
                if let Some(values) = range.as_array_mut() {
                    for (i, value) in values.iter_mut().enumerate() {
                        let original = value.as_f64().unwrap_or(1.0);
                        let base = if !planned
                            && zone != "village"
                            && i < 2
                            && center[i] > 0.0
                            && edge[i] > 0.0
                        {
                            edge[i] + (center[i] - edge[i]) * local_pressure
                        } else {
                            original
                        };
                        let mut number = adjust(base, lo, hi, local_pressure);
                        if let Some(a) = admission {
                            number = number.max(match key {
                                "frontage" => a.min_frontage * 1.15,
                                "plotDepth" => a.min_depth,
                                "houseArea" => a.min_area,
                                _ => 0.0,
                            });
                        }
                        if key == "coverage" {
                            number = number.clamp(0.05, 1.0);
                        }
                        *value = serde_json::json!(number);
                    }
                }
            }
        }
    }
    morph.value["_occupationPressure"] = serde_json::json!(pressure);
}

/// One pressure-adjusted range, with the same arithmetic as `apply` (without
/// admission floors), for consumers that need a few keys from a shared morph.
pub(super) fn adjusted(
    morph: &Morph,
    key: &str,
    zone: &str,
    pressure: f64,
    planned: bool,
    lo: f64,
    hi: f64,
) -> [f64; 2] {
    let variation = if planned { 0.22 } else { 1.0 };
    let local_pressure = local(morph, zone, pressure);
    let center = morph.range(key, "core");
    let edge = morph.range(key, "edge");
    let original = morph.range(key, zone);
    let mut out = [0.0; 2];
    for i in 0..2 {
        let base = if !planned && zone != "village" && center[i] > 0.0 && edge[i] > 0.0 {
            edge[i] + (center[i] - edge[i]) * local_pressure
        } else {
            original[i]
        };
        out[i] = base * (1.0 + variation * (lo + (hi - lo) * local_pressure - 1.0));
    }
    out
}

/// A pass's raw block contacts and pressure on the same street graph.
/// A programme pass and the cut of that layout share both measurements.
pub(super) struct NetworkFacts {
    pub(super) fronts: Vec<Vec<Front>>,
    pub(super) pressure: Vec<f64>,
}

static NETWORK_FACTS: crate::urban::probe_cache::Memo<Arc<NetworkFacts>> = crate::urban::probe_cache::Memo::new();

#[cfg(test)]
pub(in crate::urban) fn occupation_pressures(layout: &Layout) -> Vec<f64> {
    let network = network_facts(layout, &|_| {});
    pressures_with_walls(layout, &network.pressure)
}

/// Pressure reads every network contact. Only then discard bridges and boundaries
/// for the programme's block frontages, keeping the original segment order.
pub(in crate::urban) fn pressures_and_contacts(
    layout: &Layout,
    lap: &impl Fn(&str),
) -> (Vec<f64>, Vec<Vec<ParcelContact>>) {
    let network = network_facts(layout, lap);
    let contacts = crate::urban::par::map(&network.fronts, |_, fronts| {
        let mut contacts = contact_records(fronts, layout);
        retain_block_contacts(layout, &mut contacts);
        contacts
    });
    let pressures = pressures_with_walls(layout, &network.pressure);
    lap("pressures");
    (pressures, contacts)
}

pub(super) fn pressures_with_walls(layout: &Layout, network: &[f64]) -> Vec<f64> {
    // Circuits indexed by ordinate (same even/odd arithmetic as `contains`):
    // a town wall has thousands of vertices and every block asks.
    let rings: Vec<_> = layout.enclosures.iter().filter(|e| e.purpose.is_empty())
        .map(|e| crate::urban::geometry::ContainmentIndex::new(&Shape { outer:e.path.clone(), holes:vec![] })).collect();
    // Pure per block: in parallel, in block order.
    crate::urban::par::range(network.len().min(layout.blocks.len()), |i| {
        let (p, b) = (network[i], &layout.blocks[i]);
        // Serviced land inside an enceinte is urban tissue, even in its youngest epoch.
        if p > 0.0 && rings.iter().any(|r| r.contains(crate::urban::geometry::interior_point(&b.shape))) {
            0.65 + 0.35 * p
        } else { p }
    })
}
pub(super) fn network_facts(layout: &Layout, lap: &impl Fn(&str)) -> Arc<NetworkFacts> {
    let compute = || {
        let index = FrontageIndex::new(layout);
        let fronts = crate::urban::par::map(&layout.blocks, |_, block| frontages(&block.shape, layout, &index));
        lap("contacts");
        let pressure = for_layout(layout, &fronts);
        Arc::new(NetworkFacts { fronts, pressure })
    };
    if !crate::urban::probe_cache::enabled() {
        return compute();
    }
    // Street numbers and tie-breaks keep their exact ordering. The network
    // reads street geometry, widths, ranks and roles, centres, outlines and the
    // block land as drawn.
    let mut k = crate::urban::probe_cache::Key::new("parcels.network_facts/v2");
    k.usize(layout.streets.len());
    for s in &layout.streets {
        k.ring(&s.path).usize(s.widths.len());
        for &w in &s.widths {
            k.f64(w);
        }
        k.usize(s.rank).str(&s.role);
    }
    match layout.structure.as_ref() {
        Some(st) => {
            k.bool(true).f64(st.metrics.block_area).usize(st.centers.len());
            for c in &st.centers {
                k.point(c.point);
            }
        }
        None => {
            k.bool(false);
        }
    }
    k.point(layout.center).usize(layout.blocks.len());
    for b in &layout.blocks {
        k.shape(&b.shape);
    }
    if let Some(hit) = NETWORK_FACTS.get(&k) {
        lap("contacts");
        return hit;
    }
    let network = compute();
    NETWORK_FACTS.put(k, Arc::clone(&network));
    network
}

pub(super) fn clear_probe_cache() {
    NETWORK_FACTS.clear();
}
