//! A city grows into the ordinary target drawing. Cut out the occupied
//! neighbourhood before the programme, preserving all prior indices.
use super::{Layout, LayoutConfig, Shape, Site, Street, Surface, composition, distance, g, parcels, streets};
use crate::urban::{Quarter, macroplan, pipeline, routing};
use streets::Obstacles;

pub(super) fn promote(l: &mut Layout, cfg: &LayoutConfig, population: u32) {
    if cfg.zone != "auto"
        || crate::settlements::demographics::below(population, "town")
        || composition::zone_chosen(&cfg.phase_overrides, "village")
    {
        return;
    }
    for (i, phase) in l.phases.iter_mut().enumerate() {
        if phase.zone != "village"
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

fn street_land(s: &Street) -> Vec<Shape> {
    if s.path.len() == s.widths.len() {
        g::ribbon(&s.path, &s.widths)
    } else {
        g::ribbon(&s.path, &vec![s.widths.first().copied().unwrap_or(4.0); s.path.len()])
    }
}

/// Trim new streets at the old boundary and connect the cut ends to a
/// reachable old street. Do not cut through a building block or a curtain.
fn connect(
    original: [crate::urban::Point; 2],
    s: &mut Street,
    old: &mut [Street],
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
                options.push((d, index, b));
            }
        }
        options.sort_by(|a, b| a.0.total_cmp(&b.0));
        for (d, index, b) in options {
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

pub(super) fn extend(
    seed: &str,
    l: &mut Layout,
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
    let mut target = pipeline::growth_drawing(seed, site, &draw, surface, roads)?;
    let mut core: Vec<_> = l.quarters.iter().map(|q| q.shape.clone()).collect();
    let mut protected: Vec<_> = l.blocks.iter().map(|b| b.shape.clone()).collect();
    let enclosed = l.enclosures.iter().any(|e| e.purpose.is_empty());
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
            if part.path.windows(2).map(|w| distance(w[0], w[1])).sum::<f64>() < 2.0 {
                continue;
            }
            if part.widths.len() != part.path.len() {
                part.widths.resize(part.path.len(), 4.0);
            }
            let start = part.path[0];
            let end = *part.path.last().unwrap();
            connect(original, &mut part, &mut l.streets, &built, surface, cfg);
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
    // A village wall becomes an inner circuit. Only adopt a later town
    // wall that encloses every inherited circuit and still has real gates
    // after the new streets have been clipped and joined.
    let inherited = l.enclosures.len();
    let mut outer_proposed = false;
    for e in target.enclosures {
        if enclosed {
            if !e.purpose.is_empty() || e.gates.is_empty() {
                continue;
            }
            outer_proposed = true;
            let ring = g::normalized(Shape { outer: e.path.clone(), holes: vec![] });
            if l.enclosures.iter().filter(|old| old.purpose.is_empty()).any(|old| {
                let inside = g::normalized(Shape { outer: old.path.clone(), holes: vec![] });
                g::area(&ring) <= g::area(&inside)
                    || g::difference(&inside, &ring).iter().map(g::area).sum::<f64>() > 0.05
            }) {
                continue;
            }
        }
        let roads_to_check = if enclosed { &l.streets[..] } else { &l.streets[..inherited_streets] };
        let crossings = composition::gates(&e.path, roads_to_check);
        if !e.reserve.iter().any(|s| held.overlaps(s))
            && (!enclosed || !crossings.is_empty())
            && crossings.iter().all(|&p| e.gates.iter().any(|&q| distance(p, q) < 1.0))
        {
            l.enclosures.push(e);
        }
    }
    if outer_proposed && l.enclosures.len() == inherited {
        l.warnings.push("The outer wall could not preserve the earlier town and its access roads.".into());
    }
    let connections = Obstacles::new(cuts);
    let phase_offset = l.phases.len();
    let total = target.phases.iter().map(|p| p.population).sum::<f64>().max(1.0);
    for mut phase in target.phases {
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
    let frontage = parcels::FrontageIndex::new(l);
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
            if b.kind == "block" && parcels::block_contacts_indexed(&shape, l, &frontage).is_empty() {
                continue;
            }
            l.blocks.push(crate::urban::Block {
                shape,
                quarter,
                phase: b.phase.map(|p| phase_offset + p),
                ..b.clone()
            });
        }
    }
    crate::urban::fortification::reconnect_growth(l, roads, surface, old_count);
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
