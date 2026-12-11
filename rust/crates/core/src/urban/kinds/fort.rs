//! Site selection and connection of a fortified precinct to the outside road.
use super::{
    Layout, LayoutConfig, Near, Point, Site, Street, Surface, at, dist, g, nearest, perp, unit,
};
use crate::rng::Rng;
use crate::urban::{Enclosure, activities, fortification};

mod plan;
pub(in crate::urban) mod urban;
pub(in crate::urban) use plan::Fort;

/// Share of forts off a hill site that seek the heights.
const HEIGHT_SEEKING: f64 = 0.7;

fn size(population: u32) -> f64 {
    (f64::from(population.max(60)) / 900.0)
        .sqrt()
        .clamp(0.55, 2.4)
}

pub(super) struct Pose {
    pub(super) centre: Point,
    pub(super) approach: Option<Near>,
    pub(super) toward: Point,
}

/// Rank admissible approaches before paying to lay their buildings and roads.
/// Defensible ground competes with the burg position, the road and the slope
/// under the bodies. Different seeds give these criteria different weights.
pub(super) fn poses(
    site: &Site,
    cfg: &LayoutConfig,
    roads: &[Street],
    surface: Surface<'_>,
    rng: &Rng,
) -> Vec<Pose> {
    use std::f64::consts::FRAC_PI_4;
    let mut draw = rng.fork("fort-siting");
    let high_site = matches!(cfg.site_archetype.as_str(), "hilltop" | "spur");
    // Off a hill site most forts still seek the heights (`HEIGHT_SEEKING`); the others favour the road.
    let prefer_height = match cfg.site_archetype.as_str() {
        "hilltop" | "spur" => 2.9,
        "pass" => 1.65,
        _ if draw.chance(HEIGHT_SEEKING) => draw.range(1.9, 2.9),
        _ => draw.range(0.30, 1.2),
    };
    let h = |p| surface.height_at(p);
    let base_height = h(site.center);
    let scale = size(site.population);
    let clearance = 76.0 * scale + 24.0;
    let mut ranked = vec![];
    let origins = std::iter::once(site.center).chain(
        [70.0, 120.0, 180.0, 260.0, 380.0, 520.0]
            .into_iter()
            .flat_map(|r| {
                (0..8).map(move |i| {
                    let a = f64::from(i) * FRAC_PI_4;
                    at(
                        site.center,
                        Point {
                            x: a.cos(),
                            y: a.sin(),
                        },
                        r,
                    )
                })
            }),
    );
    for origin in origins {
        let approach = nearest(origin, roads, 650.0);
        let centre = approach
            .as_ref()
            .filter(|n| n.distance < clearance)
            .map_or(origin, |n| {
                let away = if n.distance > 0.5 {
                    unit(n.point, origin)
                } else {
                    perp(n.tangent)
                };
                at(n.point, away, clearance)
            });
        if centre.x < clearance
            || centre.y < clearance
            || centre.x > surface.width - clearance
            || centre.y > surface.width - clearance
            || surface.wet(centre)
        {
            continue;
        }
        let road_angle = approach
            .as_ref()
            .map_or(0.0, |n| (n.point.y - centre.y).atan2(n.point.x - centre.x));
        let turns: &[f64] = if approach.is_some() {
            &[0.0, -0.5, 0.5]
        } else {
            &[0.0, -1.0, 1.0, -2.0, 2.0, 4.0, -3.0, 3.0]
        };
        for &turn in turns {
            let angle = road_angle + turn * FRAC_PI_4;
            let toward = Point {
                x: angle.cos(),
                y: angle.sin(),
            };
            let cross = perp(toward);
            let upper = at(centre, toward, -35.0 * scale);
            let lower = at(centre, toward, 40.0 * scale);
            let heights = [
                h(upper),
                h(lower),
                h(at(centre, cross, 40.0 * scale)),
                h(at(centre, cross, -40.0 * scale)),
            ];
            let spread = heights.into_iter().fold(f64::NEG_INFINITY, f64::max)
                - heights.into_iter().fold(f64::INFINITY, f64::min);
            let rise = (heights[0] - heights[1]).clamp(-25.0, 32.0);
            let elevation = (h(centre) - base_height).clamp(-35.0, 75.0);
            let rim = [
                toward,
                cross,
                Point {
                    x: -toward.x,
                    y: -toward.y,
                },
                Point {
                    x: -cross.x,
                    y: -cross.y,
                },
            ];
            let surrounding = rim
                .into_iter()
                .map(|direction| h(at(centre, direction, 110.0 * scale)))
                .sum::<f64>()
                / 4.0;
            let prominence = (h(centre) - surrounding).clamp(-12.0, 24.0);
            let plateau = if high_site {
                (10.0 * scale - spread).max(0.0) * 2.0
            } else {
                0.0
            };
            let road_access = approach
                .as_ref()
                .map_or(20.0, |n| dist(n.point, lower) * 0.055);
            let steep = (spread - 22.0 * scale).max(0.0) * 1.2;
            let score =
                dist(centre, site.center) * 0.12 + road_access + steep + plateau + turn.abs() * 4.0
                    - prefer_height * (elevation * 0.48 + rise * 1.12 + prominence * 0.55)
                    + draw.range(0.0, 2.5);
            ranked.push((
                score,
                Pose {
                    centre,
                    approach: approach.clone(),
                    toward,
                },
            ));
        }
    }
    ranked.sort_by(|a, b| a.0.total_cmp(&b.0));
    ranked.into_iter().map(|(_, p)| p).collect()
}

/// Add the real wall works after the precinct has been admitted, so town-wall
/// access rules do not invalidate the one reservation housing the garrison.
pub(in crate::urban) fn finish(layout: &mut Layout, seed: &str, surface: Surface<'_>) {
    let Some(programme) = layout
        .programme
        .as_ref()
        .filter(|p| p.context.template == activities::GARRISON_FORT)
    else {
        return;
    };
    let Some(reservation) = programme.reservations.first() else {
        return;
    };
    let Some(structure) = &layout.structure else {
        return;
    };
    let Some(centre) = structure.centers.first().map(|c| c.point) else {
        return;
    };
    let Some(block) = layout.blocks.get(reservation.block) else {
        return;
    };
    let Some((design, _)) = Fort::generate(
        structure.garrison_seed.as_deref().unwrap_or(&layout.key),
        &layout.culture,
        centre,
        block.axis.y.atan2(block.axis.x),
        programme.population,
        &surface,
    ) else {
        return;
    };
    let mut path = design.perimeter();
    path.push(path[0]);
    if !path
        .windows(2)
        .all(|p| g::segment_within(&reservation.shape, p[0], p[1]))
    {
        return;
    }
    let mut lanes = design.lanes();
    let mut entrance = lanes.next().expect("a fort has an entrance lane");
    let gate = entrance[0];
    let approach = layout.streets.get(reservation.street).and_then(|s| {
        s.path
            .windows(2)
            .map(|w| g::distance(gate, w[0], w[1]))
            .min_by(|a, b| a.0.total_cmp(&b.0))
            .map(|(_, _, point)| point)
    });
    if let Some(approach) = approach.filter(|p| dist(*p, gate) > 0.01) {
        entrance.insert(0, approach);
    }
    layout
        .streets
        .extend(std::iter::once(entrance).chain(lanes).map(lane));
    let population = programme.population;
    let mut enclosure = Enclosure {
        path,
        kind: "wall".into(),
        gates: vec![gate],
        purpose: "castle".into(),
        ..Default::default()
    };
    fortification::defend_precinct(
        &mut enclosure,
        layout,
        population,
        surface,
        &Rng::new(seed).fork("garrison-works"),
    );
    layout.enclosures.push(enclosure);
}

fn lane(path: Vec<Point>) -> Street {
    Street { widths: vec![plan::LANE_WIDTH; path.len()], path, rank: 2, role: "lane".into() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_hilltop_fort_seats_the_castle_above_its_approach() {
        let n = 128;
        let width = 3000.0;
        let cell = width / n as f64;
        let height: Vec<_> = (0..n)
            .flat_map(|y| {
                (0..n).map(move |x| {
                    let (x, y) = ((x as f64 + 0.5) * cell, (y as f64 + 0.5) * cell);
                    (105.0
                        * (-((x - 1500.0).powi(2) + (y - 1690.0).powi(2)) / 250.0_f64.powi(2))
                            .exp()) as f32
                })
            })
            .collect();
        let water = vec![0; n * n];
        let surface = Surface {
            geometry: None,
            width,
            n,
            height: &height,
            water: &water,
            interpolation: Default::default(),
        };
        let site = Site {
            key: "hill-fort".into(),
            name: String::new(),
            center: Point {
                x: 1500.0,
                y: 1400.0,
            },
            population: 980,
            culture: "european-organic".into(),
            radius: 170.0,
            neighbours: vec![],
        };
        let road = Street {
            path: vec![
                Point {
                    x: 1000.0,
                    y: 1390.0,
                },
                Point {
                    x: 2000.0,
                    y: 1390.0,
                },
            ],
            widths: vec![5.0; 2],
            rank: 0,
            role: "regional".into(),
        };
        let config = LayoutConfig {
            site_archetype: "hilltop".into(),
            ..LayoutConfig::default()
        };
        let candidates = poses(&site, &config, &[road], surface, &Rng::new("test"));
        let chosen = &candidates[0];
        assert!(surface.height_at(chosen.centre) > surface.height_at(site.center) + 35.0);
        assert!(
            surface.height_at(at(chosen.centre, chosen.toward, -35.0))
                > surface.height_at(at(chosen.centre, chosen.toward, 45.0))
        );
    }

    /// Off a hill site most forts still take the knoll beside the road (`HEIGHT_SEEKING`), not all.
    #[test]
    fn most_plain_forts_take_the_nearby_height() {
        let (n, width) = (128, 3000.0);
        let cell = width / n as f64;
        let height: Vec<f32> = (0..n * n)
            .map(|i| {
                let (x, y) = (((i % n) as f64 + 0.5) * cell, ((i / n) as f64 + 0.5) * cell);
                (60.0 * (-((x - 1500.0).powi(2) + (y - 1640.0).powi(2)) / 140.0_f64.powi(2)).exp()) as f32
            })
            .collect();
        let water = vec![0; n * n];
        let surface = Surface { geometry: None, width, n, height: &height, water: &water, interpolation: Default::default() };
        let site = Site {
            key: "plain-fort".into(),
            name: String::new(),
            center: Point { x: 1500.0, y: 1400.0 },
            population: 600,
            culture: "european-organic".into(),
            radius: 150.0,
            neighbours: vec![],
        };
        let road = Street { path: vec![Point { x: 1000.0, y: 1390.0 }, Point { x: 2000.0, y: 1390.0 }], widths: vec![5.0; 2], rank: 0, role: "regional".into() };
        let config = LayoutConfig { site_archetype: "plain".into(), ..LayoutConfig::default() };
        let high = (0..40)
            .filter(|k| {
                let chosen = &poses(&site, &config, std::slice::from_ref(&road), surface, &Rng::new(&format!("fort-{k}")))[0];
                surface.height_at(chosen.centre) > surface.height_at(site.center) + 20.0
            })
            .count();
        assert!(high >= 24, "{high} of 40 plain forts on the knoll");
    }
}
