//! A city grows into the ordinary target drawing. Cut out the occupied
//! neighbourhood before the programme, preserving all prior indices.
use super::{Layout, LayoutConfig, Shape, Site, Street, Surface, composition, distance, g, parcels, streets};
use crate::urban::{Enclosure, Quarter, fortification::{self, WATERSIDE}, macroplan, pipeline, routing};
use streets::Obstacles;

/// The most (m²) the reserve of a new wall gives up where it grazes the old town.
const SPARE_CORNER: f64 = 30.0;
/// Ground of the old town the works of a new wall may brush in all, square metres: the corner of a verge.
const BRUSHED: f64 = 4.0;

pub(super) fn promote(l: &mut Layout, cfg: &LayoutConfig, population: u32) {
    if cfg.zone != "auto"
        || crate::settlements::demographics::below(population, "town")
        || composition::zone_chosen(&cfg.phase_overrides, "village")
    {
        return;
    }
    for (i, phase) in l.phases.iter_mut().enumerate() {
        if phase.zone != "village"
            || (!phase.culture.is_empty() && phase.culture != l.culture)
            || l.quarters
                .iter()
                .enumerate()
                .any(|(q, quarter)| quarter.phase == i && cfg.overrides.quarters.contains_key(&q.to_string()))
        {
            continue;
        }
        let culture = if phase.culture.is_empty() {
            &l.culture
        } else {
            &phase.culture
        };
        phase.zone = "core".into();
        phase.recipe = composition::recipe(culture, population, "core");
        for q in l.quarters.iter_mut().filter(|q| q.phase == i && q.zone == "village") {
            q.zone = phase.zone.clone();
        }
        for b in l
            .blocks
            .iter_mut()
            .filter(|b| b.phase.unwrap_or(l.quarters[b.quarter].phase) == i && b.zone == "village")
        {
            b.zone = phase.zone.clone();
        }
    }
}

fn circuit(e: &Enclosure) -> Shape {
    g::normalized(Shape {
        outer: e.path.clone(),
        holes: vec![],
    })
}

fn street_land(s: &Street) -> Vec<Shape> {
    if s.path.len() == s.widths.len() {
        g::ribbon(&s.path, &s.widths)
    } else {
        g::ribbon(&s.path, &vec![s.widths.first().copied().unwrap_or(4.0); s.path.len()])
    }
}

/// A late gate or containment conflict can leave the destination's
/// curtain strip vacant. Subdivide only released ground, after reconnection
/// has fixed the streets and any new gatehouses. Never take a claimed lot.
pub(super) fn recover(
    l: &mut Layout,
    released: &[Shape],
    phase: usize,
    site: &Site,
    surface: Surface<'_>,
    roads: &[Street],
) {
    if released.is_empty() || phase >= l.phases.len() {
        return;
    }
    let held = Obstacles::new(
        l.quarters
            .iter()
            .map(|q| q.shape.clone())
            .chain(l.blocks.iter().map(|b| b.shape.clone()))
            .chain(
                l.enclosures
                    .iter()
                    .flat_map(crate::urban::fortification::circuit_ground),
            )
            .collect(),
    );
    let zone = l.phases[phase].zone.clone();
    let mask = crate::urban::neighbours::Mask::of(site);
    // The destination phases already include the pre-subdivision land.
    // Reuse the ordinary dry, slope, street and frontage tests.
    streets::carve(l, released, &held, &zone, phase, surface, mask.as_ref(), roads, 56.);
}

/// Trim new streets at the old boundary and connect the cut ends to a
/// reachable old street. Do not cut through a building block or a curtain.
fn connect(
    original: [crate::urban::Point; 2],
    s: &mut Street,
    old: &mut [Street],
    travel: &crate::urban::street_graph::growth::Travel,
    built: &Obstacles,
    surface: Surface<'_>,
    cfg: &LayoutConfig,
) {
    for first in [true, false] {
        let i = if first { 0 } else { s.path.len() - 1 };
        let a = s.path[i];
        if distance(a, original[usize::from(!first)]) < 0.01 {
            continue;
        }
        let width = s.widths[i];
        let mut options = vec![];
        for (index, host) in old.iter().enumerate() {
            if let Some((d, _, b)) = host
                .path
                .windows(2)
                .map(|w| g::distance(a, w[0], w[1]))
                .min_by(|a, b| a.0.total_cmp(&b.0))
                && d < 42.0
            {
                // A slightly longer connection to a through route is worth
                // more than the shortest jump to an isolated cul-de-sac.
                let access = travel.at(index, b).map_or(24., |cost| (cost * 0.08).min(12.));
                options.push((d + access, d, index, b));
            }
        }
        options.sort_by(|a, b| a.0.total_cmp(&b.0));
        for (_, d, index, b) in options {
            if d > 0.01
                && (!routing::path_clear(surface, &[a, b], cfg.max_street_grade)
                    || g::ribbon(&[a, b], &[width, width]).iter().any(|r| built.overlaps(r)))
            {
                continue;
            }
            streets::junction(&mut old[index], b);
            if d <= 0.01 {
                s.path[i] = b;
            } else if first {
                s.path.insert(0, b);
                s.widths.insert(0, width);
            } else {
                s.path.push(b);
                s.widths.push(width);
            }
            break;
        }
    }
}

/// An automatic village gate may have closed for lack of an outside
/// street. A surviving approach and a new road beyond the moat can now
/// complete the passage. Never reopen an edited gate or cut an old block.
fn serve_approaches(l: &mut Layout, inherited: usize, cfg: &LayoutConfig, surface: Surface<'_>, cuts: &mut Vec<Shape>) {
    use crate::urban::{GateKind, GateOrigin, GateState, fortification};
    let mut fixed: Vec<_> = l.blocks.iter().map(|b| b.shape.clone()).collect();
    for wall in &l.enclosures {
        fixed.extend(wall.towers_detail.iter().map(|t| t.footprint.clone()));
        fixed.extend(wall.gatehouses.iter().flat_map(|h| h.masses.iter().cloned()));
    }
    let built = Obstacles::new(fixed);
    for i in 0..l.enclosures.len() {
        let wall = &l.enclosures[i];
        if !wall.purpose.is_empty() || cfg.overrides.walls.contains_key(&wall.edit_key) {
            continue;
        }
        let ring = g::normalized(Shape {
            outer: wall.path.clone(),
            holes: vec![],
        });
        for k in 0..wall.gate_records.len() {
            let wall = &l.enclosures[i];
            let record = &wall.gate_records[k];
            let q = record.at;
            if record.origin != GateOrigin::Budget
                || record.state != GateState::Closed
                || record.kind != GateKind::Land
                || !record.history.last().is_some_and(|h| h.stage == "settle")
                || wall.gates.iter().any(|&p| distance(p, q) < fortification::GATE_GAP)
            {
                continue;
            }
            let Some(a) = l.streets[..inherited]
                .iter()
                .filter(|s| s.role == "gate-street")
                .flat_map(|s| [s.path[0], *s.path.last().unwrap()])
                .filter(|&p| distance(p, q) < 12.0 && g::contains(&ring, p))
                .min_by(|&a, &b| distance(a, q).total_cmp(&distance(b, q)))
            else {
                continue;
            };
            let mut candidates: Vec<_> = l
                .streets
                .iter()
                .enumerate()
                .skip(inherited)
                .filter(|(_, s)| !matches!(s.role.as_str(), "bridge" | "wall-lane" | "quay"))
                .filter_map(|(j, s)| {
                    let (d, _, b) = s
                        .path
                        .windows(2)
                        .map(|w| g::distance(q, w[0], w[1]))
                        .min_by(|a, b| a.0.total_cmp(&b.0))?;
                    let alignment = ((q.x - a.x) * (b.x - q.x) + (q.y - a.y) * (b.y - q.y)) / (d * distance(a, q));
                    (d > 1.0 && d < 60.0 && alignment > 0.45 && !g::contains(&ring, b)).then_some((
                        d + 12.0 * (1.0 - alignment),
                        j,
                        b,
                    ))
                })
                .collect();
            candidates.sort_by(|a, b| a.0.total_cmp(&b.0));
            for (_, j, b) in candidates {
                let link = Street {
                    path: vec![a, q, b],
                    widths: vec![4.0; 3],
                    rank: 2,
                    role: "gate-street".into(),
                };
                if !routing::path_clear(surface, &link.path, cfg.max_street_grade)
                    || l.enclosures.iter().enumerate().any(|(other, e)| {
                        composition::gates(&e.path, std::slice::from_ref(&link))
                            .iter()
                            .any(|&p| other != i || distance(p, q) > 0.1)
                    })
                {
                    continue;
                }
                let land = street_land(&link);
                if land.iter().any(|s| built.overlaps(s)) {
                    continue;
                }
                cuts.extend(land);
                streets::junction(&mut l.streets[j], b);
                l.streets.push(link);
                fortification::resume(&mut l.enclosures[i], k, &l.streets);
                break;
            }
        }
    }
}

pub(super) fn extend(
    seed: &str,
    l: &mut Layout,
    travel: &crate::urban::street_graph::growth::Travel,
    site: &Site,
    cfg: &LayoutConfig,
    surface: Surface<'_>,
    roads: &[Street],
    from: u32,
) -> Result<(), String> {
    let mut draw = l.config.as_ref().unwrap().clone();
    // These edits address the old prefix only.
    draw.overrides.quarters.clear();
    draw.overrides.walls.clear();
    draw.quarter_edits = None;
    draw.block_edits = None;
    let enclosed = l.enclosures.iter().any(|e| e.purpose.is_empty());
    // Always use the same geographic anchor as a direct generation.
    // Inherited approaches may change land costs around this anchor.
    // Resampling its already snapped centre would translate the whole
    // street plan. The retained town and its connections stay in place.
    // Regional approaches already influence the destination drawing.
    // A compact village with those same approaches would count them
    // twice. Use travel costs at its actual street connections instead.
    let family = l.structure.as_ref().map_or("", |s| s.family.as_str());
    if enclosed
        || !site.neighbours.is_empty()
        || matches!(family, "linear" | "elongated")
        || (!roads.is_empty() && family != "compact")
    {
        draw.growth_routes = std::sync::Arc::new(travel.spines(l));
    }
    if !site.neighbours.is_empty() {
        draw.fixed_sites.insert(site.key.clone());
    }
    let mut core: Vec<_> = l.quarters.iter().map(|q| q.shape.clone()).collect();
    let mut protected: Vec<_> = l.blocks.iter().map(|b| b.shape.clone()).collect();
    for e in &l.enclosures {
        protected.extend(e.reserve.iter().cloned());
        core.extend(e.reserve.iter().cloned());
        core.push(g::normalized(Shape {
            outer: e.path.clone(),
            holes: vec![],
        }));
    }
    let built = Obstacles::new(protected.clone());
    core.extend(protected);
    let outline = g::union(&core);
    let mut occupied = outline.clone();
    occupied.extend(l.streets.iter().flat_map(street_land));
    let town = crate::settlements::demographics::floor("town");
    // Only an inherited regional crossing constrains where the first
    // gates must go. Without one, keep the direct town's street plan.
    let fixed_approaches = from < town
        && site.population - from < 4 * town
        && !roads.is_empty()
        && l.streets.iter().any(|s| s.role == "regional");
    if enclosed || fixed_approaches {
        // Fit around the old streets before gate placement and subdivision.
        // For a small open village, a long rural approach should not force
        // an oversized wall. Include it only when it stays near the core.
        use geo::{Area, ConvexHull, MultiPolygon};
        let hull = MultiPolygon(occupied.iter().map(g::polygon).collect()).convex_hull();
        if enclosed || hull.unsigned_area() <= 1.5 * MultiPolygon(outline.iter().map(g::polygon).collect()).convex_hull().unsigned_area() {
            draw.growth_clearance = g::shapes(MultiPolygon(vec![hull])).pop().map(Box::new);
        }
    }
    let mut target = pipeline::growth_drawing(seed, site, &draw, surface, roads)?;
    let held = Obstacles::new(occupied);
    let mut fresh = vec![];
    let mut cuts = vec![];
    for s in target.streets {
        if s.path.len() < 2 {
            continue;
        }
        let original = [s.path[0], *s.path.last().unwrap()];
        let mut parts = vec![s];
        for shape in &outline {
            let (x, y, x2, y2) = g::bbox(shape);
            parts = parts
                .into_iter()
                .flat_map(|s| {
                    if s.path.windows(2).any(|w| {
                        w[0].x.max(w[1].x) >= x
                            && w[0].x.min(w[1].x) <= x2
                            && w[0].y.max(w[1].y) >= y
                            && w[0].y.min(w[1].y) <= y2
                    }) {
                        macroplan::clip_side(&s, shape, false)
                    } else {
                        vec![s]
                    }
                })
                .collect();
        }
        for mut part in parts {
            let length = part.path.windows(2).map(|w| distance(w[0], w[1])).sum::<f64>();
            // Clipping at the curtain and again at the moat can strand
            // a sliver of the destination road between the two works.
            if length < 2.0
                || (enclosed
                    && length < 20.0
                    && distance(part.path[0], original[0]) > 0.01
                    && distance(*part.path.last().unwrap(), original[1]) > 0.01
                    && l.enclosures.iter().any(|e| {
                        e.moat.is_some()
                            && e.path
                                .windows(2)
                                .any(|w| g::distance(part.path[0], w[0], w[1]).0 < 25.0)
                    }))
            {
                continue;
            }
            if part.widths.len() != part.path.len() {
                part.widths.resize(part.path.len(), 4.0);
            }
            let start = part.path[0];
            let end = *part.path.last().unwrap();
            connect(original, &mut part, &mut l.streets, travel, &built, surface, cfg);
            for (a, b, width) in [
                (start, part.path[0], part.widths[0]),
                (end, *part.path.last().unwrap(), *part.widths.last().unwrap()),
            ] {
                if distance(a, b) > 0.01 {
                    cuts.extend(g::ribbon(&[a, b], &[width, width]));
                }
            }
            fresh.push(part);
        }
    }
    let inherited_streets = l.streets.len();
    l.streets.extend(fresh);
    if enclosed {
        serve_approaches(l, inherited_streets, cfg, surface, &mut cuts);
    }
    // A village wall becomes an inner circuit. Only adopt a later town
    // wall that encloses every inherited circuit and still has real gates
    // after the new streets have been clipped and joined.
    let inherited = l.enclosures.len();
    let mut released = vec![];
    let crossings = |e: &Enclosure, streets: &[Street]| {
        // Quays and landings pass along or under a waterside front, as in a direct drawing.
        let dry: Vec<_> = streets.iter().filter(|s| !WATERSIDE.contains(&s.role.as_str())).cloned().collect();
        composition::gates(&e.path, &dry)
    };
    let free = |e: &Enclosure| !e.reserve.iter().any(|s| held.overlaps(s));
    let mut proposed: Vec<_> = target.enclosures.into_iter().filter(|e| !enclosed || e.purpose.is_empty()).collect();
    let outer_proposed = enclosed && !proposed.is_empty();
    if enclosed {
        let old: Vec<_> = l.enclosures.iter().filter(|e| e.purpose.is_empty()).map(circuit).collect();
        // A corner of the open strip along the wall may graze the old town: the strip gives it up. Its works may stand
        // on the open strip of the old wall, and brush its works, a block or a street, never more.
        let solid = Obstacles::new(
            l.blocks.iter().map(|b| b.shape.clone())
                .chain(l.enclosures.iter().flat_map(fortification::works_ground))
                .chain(l.streets[..inherited_streets].iter().flat_map(street_land))
                .collect(),
        );
        for e in &mut proposed {
            let grazed: f64 = e.reserve.iter().map(|s| g::area(s) - held.subtract(s).iter().map(g::area).sum::<f64>()).sum();
            let brushed = || {
                let ground = g::union(&fortification::works_ground(e));
                ground.iter().map(|s| g::area(s) - solid.subtract(s).iter().map(g::area).sum::<f64>()).sum::<f64>()
            };
            if grazed > 0.0 && grazed < SPARE_CORNER && brushed() < BRUSHED {
                e.reserve = e.reserve.iter().flat_map(|s| held.subtract(s)).collect();
            }
        }
        // The joined streets run through a new curtain where the destination planned no gate: one opens there,
        // rather than the town losing its wall. Never for a street of the old town, nor beside another gate.
        let (before, fresh) = l.streets.split_at(inherited_streets);
        for i in 0..proposed.len() {
            let kept = crossings(&proposed[i], before);
            for p in crossings(&proposed[i], fresh) {
                let apart = |q: &crate::urban::Point, reach: f64| distance(p, *q) >= reach;
                let deck = fresh.iter().any(|s| s.role == "bridge" && s.path.windows(2).any(|w| g::distance(p, w[0], w[1]).0 < 1.0));
                let gap = if deck { fortification::DECK_GAP } else { fortification::GATE_GAP };
                if proposed.iter().flat_map(|e| &e.gates).all(|q| apart(q, 1.0))
                    && proposed[i].gates.iter().all(|q| apart(q, gap))
                    && kept.iter().all(|q| apart(q, 1.0))
                {
                    let inner = proposed.iter().enumerate().any(|(j, e)| {
                        j != i && e.path.windows(2).any(|w| g::distance(p, w[0], w[1]).0 < 3.0)
                    });
                    fortification::open_for_street(&mut proposed[i], p, inner, &l.streets);
                }
            }
        }
        // Too near a standing gate for one of its own: the street stops at the curtain, and `reconnect_growth`
        // leads it to that gate.
        let mut streets = l.streets.clone();
        for e in &proposed {
            for p in crossings(e, fresh) {
                if proposed.iter().flat_map(|e| &e.gates).all(|&q| distance(p, q) >= 1.0) {
                    fortification::stop_at_curtain(&mut streets, inherited_streets, e, p);
                }
            }
        }
        // A town that grew on one side has two adjoining circuits: they hold the old town together, and a street
        // through their shared stretch has its gate in either.
        let accepted = |set: &[&Enclosure]| {
            let land = g::union(&set.iter().map(|e| circuit(e)).collect::<Vec<_>>());
            let gates: Vec<_> = set.iter().flat_map(|e| e.gates.iter().copied()).collect();
            old.iter().all(|inside| {
                land.iter().any(|ring| {
                    g::area(ring) > g::area(inside)
                        && g::difference(inside, ring).iter().map(g::area).sum::<f64>() <= 0.05
                })
            }) && set.iter().all(|e| {
                let through = crossings(e, &streets);
                free(e)
                    && !e.gates.is_empty()
                    && !through.is_empty()
                    && through.iter().all(|&p| gates.iter().any(|&q| distance(p, q) < 1.0))
            })
        };
        let whole = accepted(&proposed.iter().collect::<Vec<_>>());
        let keep: Vec<_> = proposed.iter().map(|e| whole || accepted(&[e])).collect();
        if keep.contains(&true) {
            l.streets = streets;
        }
        for (e, keep) in proposed.into_iter().zip(keep) {
            if keep {
                l.enclosures.push(e);
            } else {
                released.extend(e.reserve);
            }
        }
    } else {
        for e in proposed {
            let through = crossings(&e, &l.streets[..inherited_streets]);
            if free(&e) && through.iter().all(|&p| e.gates.iter().any(|&q| distance(p, q) < 1.0)) {
                l.enclosures.push(e);
            } else if e.purpose.is_empty() {
                released.extend(e.reserve);
            }
        }
    }
    if outer_proposed && l.enclosures.len() == inherited {
        l.warnings
            .push("The outer wall could not preserve the earlier town and its access roads.".into());
    }
    let connections = Obstacles::new(cuts);
    let phase_offset = l.phases.len();
    let total = target.phases.iter().map(|p| p.population).sum::<f64>().max(1.0);
    for mut phase in target.phases {
        if phase.culture.is_empty() {
            phase.culture.clone_from(&l.culture);
        }
        phase.population *= (site.population - from) as f64 / total;
        phase.shapes = phase.shapes.iter().flat_map(|s| held.subtract(s)).collect();
        l.phases.push(phase);
    }
    let mut ids = vec![vec![]; target.quarters.len()];
    for (i, q) in target.quarters.into_iter().enumerate() {
        for shape in held.subtract(&q.shape) {
            if g::area(&shape) < 60.0 {
                continue;
            }
            ids[i].push(l.quarters.len());
            l.quarters.push(Quarter {
                shape,
                phase: phase_offset + q.phase,
                zone: q.zone.clone(),
            });
        }
    }
    let old_count = l.blocks.len();
    for b in target.blocks {
        for shape in held.subtract(&b.shape).iter().flat_map(|s| connections.subtract(s)) {
            if g::area(&shape) < 45.0 || built.overlaps(&shape) {
                continue;
            }
            let center = g::interior_point(&shape);
            let Some(&quarter) = ids[b.quarter]
                .iter()
                .find(|&&id| g::contains(&l.quarters[id].shape, center))
            else {
                continue;
            };
            l.blocks.push(crate::urban::Block {
                shape,
                quarter,
                phase: b.phase.map(|p| phase_offset + p),
                ..b.clone()
            });
        }
    }
    crate::urban::fortification::reconnect_growth(l, roads, surface, old_count, inherited_streets, inherited);
    // Evaluate frontage once, on the streets that really survived the
    // splice. An isolated lane cannot justify building a new block.
    let frontage = parcels::FrontageIndex::new(l);
    let extension = l.blocks.split_off(old_count);
    for b in extension {
        if b.kind != "block" || !parcels::block_contacts_indexed(&b.shape, l, &frontage).is_empty() {
            l.blocks.push(b);
        }
    }
    if let Some(phase) = l
        .quarters
        .iter()
        .filter(|q| q.phase >= phase_offset)
        .map(|q| q.phase)
        .max()
    {
        recover(l, &released, phase, site, surface, roads);
    }
    if l.blocks.len() == old_count {
        return Err("No buildable land for the city extension.".into());
    }
    let st = l.structure.as_mut().unwrap();
    if let Some(mut drawn) = target.structure.take() {
        if let Some(p) = drawn.metrics.capacity.as_mut() {
            p.borrowed_quarters = p
                .borrowed_quarters
                .iter()
                .flat_map(|&q| ids.get(q).into_iter().flatten().copied())
                .collect();
        }
        st.metrics = drawn.metrics;
        st.centers = drawn.centers;
        st.mechanism = drawn.mechanism;
        st.family = drawn.family;
        st.reserve.extend(drawn.reserve);
        st.allocated.extend(drawn.allocated);
        for mut event in drawn.history {
            event.epoch += phase_offset;
            st.history.push(event);
        }
    }
    st.metrics.planned_population = site.population as f64;
    l.warnings.extend(target.warnings);
    Ok(())
}
