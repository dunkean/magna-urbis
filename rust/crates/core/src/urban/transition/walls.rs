//! Raise the first town circuit around existing blocks. A later transition
//! never refits this circuit. Its external streets seed the next extension.
use super::{
    Layout, LayoutConfig, Point, Rng, Shape, Site, Street, Surface, distance, g, streets::Obstacles,
};
use crate::urban::{Enclosure, composition, fortification, neighbours, profiles, routing};
use geo::{Buffer, ConvexHull, MultiPolygon};

fn removed(e: &Enclosure, cfg: &LayoutConfig) -> bool {
    e.purpose.is_empty()
        && cfg
            .overrides
            .walls
            .get(&e.edit_key)
            .is_some_and(|o| o.present == Some(false))
}

pub(super) fn requested(l: &Layout, cfg: &LayoutConfig) -> bool {
    cfg.growth_circuit.is_some()
        || l.enclosures.iter().any(|e| removed(e, cfg))
        || (!l.enclosures.iter().any(|e| e.purpose.is_empty())
            && matches!(cfg.fortification.as_str(), "wall" | "hedge" | "palisade"))
}

/// Reuse the old right of way. A curtain may run over water or across a
/// steep bank, where only its dry connected sections can become streets.
pub(super) fn retire(
    l: &mut Layout,
    cfg: &LayoutConfig,
    surface: Surface<'_>,
) -> Result<bool, String> {
    if !l.enclosures.iter().any(|e| removed(e, cfg)) {
        return Ok(false);
    }
    let (obsolete, kept): (Vec<_>, Vec<_>) = std::mem::take(&mut l.enclosures)
        .into_iter()
        .partition(|e| removed(e, cfg));
    l.enclosures = kept;
    let fixed = Obstacles::new(
        l.blocks
            .iter()
            .map(|b| b.shape.clone())
            .chain(l.enclosures.iter().flat_map(|e| e.reserve.iter().cloned()))
            .collect(),
    );
    for wall in obsolete {
        let before = l.streets.len();
        let mut path = wall.path;
        if path.first() != path.last() {
            path.push(path[0]);
        }
        let gates = composition::gates(&path, &l.streets);
        for path in composition::dry_runs(&path, surface, cfg.max_street_grade) {
            let crossings: Vec<_> = gates
                .iter()
                .copied()
                .filter(|&p| path.windows(2).any(|w| g::distance(p, w[0], w[1]).0 < 1e-6))
                .collect();
            if crossings.is_empty() {
                continue;
            }
            let Some(width) = [7., 5., 3.].into_iter().find(|&width| {
                let land = g::ribbon(&path, &vec![width; path.len()]);
                !land.is_empty() && !land.iter().any(|s| fixed.overlaps(s))
            }) else {
                continue;
            };
            let mut ring = Street {
                widths: vec![width; path.len()],
                path,
                rank: 1,
                role: "ring".into(),
            };
            for p in &crossings {
                super::streets::junction(&mut ring, *p);
                for host in &mut l.streets {
                    super::streets::junction(host, *p);
                }
            }
            if ring.path.first() == ring.path.last() {
                let start = ring
                    .path
                    .iter()
                    .position(|&p| distance(p, crossings[0]) < 1e-6)
                    .unwrap_or(0);
                ring.path.pop();
                ring.path.rotate_left(start);
                ring.path.push(ring.path[0]);
            }
            l.streets.push(ring);
        }
        if before == l.streets.len() {
            return Err(
                "The old wall has no dry, connected boulevard clear of the retained buildings."
                    .into(),
            );
        }
    }
    Ok(true)
}

/// Continue outward-facing streets far enough past the line to serve
/// another phase. Never shave a block to force a gate into the plan.
fn approaches(
    layout: &mut Layout,
    ring: &Shape,
    path: &[Point],
    built: &Obstacles,
    cfg: &LayoutConfig,
    surface: Surface<'_>,
    mask: Option<&neighbours::Mask>,
    roads: &[Street],
) -> Vec<Point> {
    let mut gates = composition::gates(path, &layout.streets);
    let mut ways = vec![];
    let regional = composition::gates(path, roads);
    for s in &layout.streets {
        if !matches!(
            s.role.as_str(),
            "street" | "regional" | "approach" | "outbound" | "radial" | "lane"
        ) {
            continue;
        }
        let n = s.path.len();
        for (i, j) in [(0, 1), (n - 1, n - 2)] {
            let (a, p) = (s.path[i], s.path[j]);
            let len = distance(a, p);
            if len < 0.5 || !g::contains(ring, a) {
                continue;
            }
            let point = |d| Point {
                x: a.x + (a.x - p.x) * d / len,
                y: a.y + (a.y - p.y) * d / len,
            };
            let width = s.widths.get(i).copied().unwrap_or(4.0).clamp(3.5, 7.0);
            // A regional crossing takes priority over an optional radial exit.
            for &gate in &regional {
                let gap = distance(a, gate);
                if (5.0..140.0).contains(&gap) && distance(gate, point(gap)) < gap * 0.65 {
                    let b = Point {
                        x: gate.x + 62.0 * (gate.x - a.x) / gap,
                        y: gate.y + 62.0 * (gate.y - a.y) / gap,
                    };
                    ways.push((gap - 150.0, a, b, gate, width));
                }
            }
            let Some((_, gate)) = path
                .windows(2)
                .filter_map(|w| g::segment_hit(a, point(115.0), w[0], w[1]))
                .min_by(|x, y| x.0.total_cmp(&y.0))
            else {
                continue;
            };
            let gap = distance(a, gate);
            if gap < 2.0 {
                continue;
            }
            let score = gap + 8.0 * s.rank as f64;
            ways.push((score, a, point(gap + 62.0), gate, width));
        }
    }
    ways.sort_by(|x, y| x.0.total_cmp(&y.0));
    for (_, a, b, gate, width) in ways {
        if gates.len() >= 5 {
            break;
        }
        if gates.iter().any(|&p| distance(p, gate) < 105.0)
            || !(0.0..=surface.width).contains(&b.x)
            || !(0.0..=surface.width).contains(&b.y)
            || !routing::path_clear(surface, &[a, b], cfg.max_street_grade)
            || layout
                .streets
                .iter()
                .flat_map(|s| s.path.windows(2))
                .any(|w| {
                    g::segment_hit(a, b, w[0], w[1]).is_some()
                        || g::distance(gate, w[0], w[1]).0 < 4.0
                })
            || g::ribbon(&[a, b], &[width, width])
                .iter()
                .any(|r| built.overlaps(r) || mask.is_some_and(|m| m.refuses(&r.outer)))
        {
            continue;
        }
        layout.streets.push(Street {
            path: vec![a, b],
            widths: vec![width, width],
            rank: 1,
            role: "gate-street".into(),
        });
        gates.push(gate);
    }
    composition::gates(path, &layout.streets)
}

fn drawn_ring(
    outer: Vec<Point>,
    layout: &Layout,
    fixed: &mut Vec<Shape>,
    surface: Surface<'_>,
) -> Result<Shape, String> {
    let ring = Shape {
        outer,
        holes: vec![],
    };
    let points = &ring.outer;
    if !(3..=512).contains(&points.len())
        || points
            .iter()
            .any(|p| !(0.0..=surface.width).contains(&p.x) || !(0.0..=surface.width).contains(&p.y))
        || points
            .iter()
            .zip(points.iter().cycle().skip(1))
            .any(|(&a, &b)| distance(a, b) < 1.)
        || !g::simple(&ring)
        || g::area(&ring) < 1.
    {
        return Err(
            "Draw a simple closed wall inside the map, with at least one metre between corners."
                .into(),
        );
    }
    // Keep earlier walls, including their works, inside this new ring.
    // Checking the edges as well as vertices catches concave crossings.
    for wall in &layout.enclosures {
        fixed.extend(wall.reserve.iter().cloned());
        fixed.extend(g::ribbon(&wall.path, &vec![2.; wall.path.len()]));
    }
    if fixed
        .iter()
        .flat_map(|s| &s.outer)
        .any(|&p| !g::contains(&ring, p))
        || !g::contains(&ring, layout.center)
    {
        return Err("Enclose the town centre, all existing blocks and earlier walls.".into());
    }
    Ok(ring)
}

pub(super) fn fortify(
    layout: &mut Layout,
    site: &Site,
    cfg: &LayoutConfig,
    surface: Surface<'_>,
    mask: Option<&neighbours::Mask>,
    roads: &[Street],
    rng: &Rng,
    circuit: Option<Vec<Point>>,
) -> Result<(), String> {
    let profile =
        profiles::settlement_profile(&layout.culture, site.population, cfg.footprint.epochs);
    let kind = profiles::fortification(profile, &cfg.fortification, site.population);
    let mut fixed: Vec<_> = layout.blocks.iter().map(|b| b.shape.clone()).collect();
    let drawn = circuit.is_some();
    let custom = circuit
        .map(|outer| drawn_ring(outer, layout, &mut fixed, surface))
        .transpose()?;
    let hull = (!drawn).then(|| MultiPolygon(fixed.iter().map(g::polygon).collect()).convex_hull());
    let rings = custom
        .into_iter()
        .chain([16.0, 32.0, 54.0].into_iter().filter_map(|margin| {
            let outline = g::shapes(hull.as_ref()?.buffer(margin)).pop()?;
            Some(fortification::curtain_trace(&outline))
        }));
    let built = Obstacles::new(fixed);
    let prefix = layout.streets.len();
    let mut warnings = vec![];
    for ring in rings {
        layout.streets.truncate(prefix);
        if ring.outer.len() < 3
            || !g::simple(&ring)
            || ring.outer.iter().any(|p| {
                !(0.0..=surface.width).contains(&p.x) || !(0.0..=surface.width).contains(&p.y)
            })
        {
            continue;
        }
        let mut path = ring.outer.clone();
        path.push(path[0]);
        if mask.is_some_and(|m| m.refuses(&path)) {
            continue;
        }
        if drawn
            && g::ribbon(&path, &vec![2.; path.len()])
                .iter()
                .any(|s| built.overlaps(s))
        {
            return Err(
                "Leave more space between the drawn wall and existing blocks or walls.".into(),
            );
        }
        let banks = composition::water_gates(&path, surface);
        let gates = approaches(layout, &ring, &path, &built, cfg, surface, mask, roads);
        if gates.is_empty() {
            if drawn {
                return Err(
                    "Draw the wall closer to the town so a street can reach a gate.".into(),
                );
            }
            continue;
        }
        // Beyond the clipped town streets an approach can be part of a
        // regional road. Fit and audit gates against that same network.
        // Never install the world roads as additional urban streets.
        let urban_end = layout.streets.len();
        let gates = if drawn && !roads.is_empty() {
            layout.streets.extend_from_slice(roads);
            composition::gates(&path, &layout.streets)
        } else {
            gates
        };
        let (relief, _) = fortification::terrain(&[ring], surface);
        let mut style = fortification::resolve(
            kind,
            &fortification::Inputs {
                culture: &layout.culture,
                pop: site.population,
                period: &cfg.programme.period,
                state: &cfg.programme.state,
                archetype: &cfg.site_archetype,
                forced: &cfg.fortification_style,
                relief,
            },
            rng,
            &mut warnings,
        );
        style.options(cfg);
        style.attached = 0.0;
        let mut wall = Enclosure {
            edit_key: fortification::trace_key("growth", &path),
            path,
            kind: kind.into(),
            gates,
            ..Default::default()
        };
        fortification::plan_records(&mut wall, &[], false);
        let land = wall.gates.len();
        let predicted = fortification::Predicted {
            widths: [9.0, 8.0, 5.0, 3.5, 3.0],
            arterial: 1,
            dwelling: [5.0; 2],
        };
        fortification::build(
            &mut wall,
            land,
            &banks,
            &layout.streets,
            surface,
            &style,
            site.population,
            &predicted,
            rng,
        );
        if wall
            .reserve
            .iter()
            .any(|r| built.overlaps(r) || mask.is_some_and(|m| m.refuses(&r.outer)))
        {
            continue;
        }
        layout.enclosures.push(wall);
        if fortification::water_audit(layout, surface)
            .last()
            .is_some_and(|a| a.wet_m > 1.0 || a.gaps > 0)
        {
            layout.enclosures.pop();
            continue;
        }
        layout.streets.truncate(urban_end);
        fortification::trace_gates("growth", layout);
        layout.warnings.extend(warnings);
        return Ok(());
    }
    layout.streets.truncate(prefix);
    let reason = "No safe wall circuit around the retained blocks and their access roads.";
    if drawn || cfg.fortification != "culture" {
        return Err(reason.into());
    }
    layout.warnings.push(reason.into());
    Ok(())
}
