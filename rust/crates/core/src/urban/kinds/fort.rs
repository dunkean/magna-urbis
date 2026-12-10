//! A keep and its bailey on a shared axis. The quarter planner can reuse the
//! design on a reserved site without adopting the isolated settlement's access.
use super::{
    Layout, LayoutConfig, Near, Point, Shape, Site, Street, Surface, at, dist, g, nearest, perp,
    unit,
};
use crate::urban::{Enclosure, activities, fortification, parcels::standalone};
use crate::{
    rng::Rng,
    settlements::{activities::ActivityBuilding, installations::Ground},
};

pub(in crate::urban) struct Fort {
    centre: Point,
    u: Point,
    v: Point,
    width: f64,
    depth: f64,
    shoulder: f64,
    skew: f64,
    chamfer: f64,
    ranges: u32,
    trace: Trace,
}

enum Trace {
    Flanked,
    Spur,
    Elbow,
}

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
    let prefer_height = match cfg.site_archetype.as_str() {
        "hilltop" | "spur" => 2.9,
        "pass" => 1.65,
        _ => draw.range(0.30, 1.9),
    };
    let h = |p| surface.height_at(p);
    let base_height = h(site.center);
    let scale = size(site.population);
    let clearance = 82.0 * scale + 8.0;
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

impl Fort {
    pub(in crate::urban) fn new(
        key: &str,
        centre: Point,
        angle: f64,
        population: u32,
        ground: &dyn Ground,
    ) -> Self {
        let seed = format!(
            "{key}/{:.1}/{:.1}/{angle:.4}/{population}",
            centre.x, centre.y
        );
        let mut rng = Rng::new(&seed).fork("garrison-plan");
        let (sin, cos) = angle.sin_cos();
        let u = Point { x: cos, y: sin };
        let v = Point { x: -sin, y: cos };
        let scale = size(population);
        let high = |side: f64| {
            ground.height_at(Point {
                x: centre.x + scale * (side * u.x + 30.0 * v.x),
                y: centre.y + scale * (side * u.y + 30.0 * v.y),
            })
        };
        let shoulder = if (high(20.0) - high(-20.0)).abs() > 2.0 {
            if high(20.0) > high(-20.0) {
                0.12
            } else {
                -0.12
            }
        } else {
            rng.range(-0.15, 0.15)
        };
        Self {
            centre,
            u,
            v,
            width: scale * rng.range(60.0, 68.0),
            depth: scale * rng.range(64.0, 75.0),
            shoulder,
            skew: rng.range(-0.19, 0.19),
            chamfer: rng.range(0.16, 0.36),
            ranges: population.div_ceil(160).clamp(2, 8),
            trace: match rng.range(0.0, 3.0).floor() as u32 {
                0 => Trace::Flanked,
                1 => Trace::Spur,
                _ => Trace::Elbow,
            },
        }
    }

    fn at(&self, x: f64, y: f64) -> Point {
        let (x, y) = (self.width * x, self.depth * y);
        Point {
            x: self.centre.x + self.u.x * x + self.v.x * y,
            y: self.centre.y + self.u.y * x + self.v.y * y,
        }
    }

    pub(in crate::urban) fn perimeter(&self) -> Vec<Point> {
        let c = self.chamfer;
        let s = self.skew;
        // All traces share the glacis-facing entrance and the same minimum
        // buildable interior. Their towers follow different curtain turns.
        let sides: &[(f64, f64)] = match self.trace {
            Trace::Flanked => &[
                (1.0, 0.59),
                (0.73 + s, 0.98),
                (-0.57 + s, 1.0),
                (-0.94, 0.74),
            ],
            Trace::Spur => &[
                (1.0, 0.56),
                (0.89, 0.85),
                (s, 1.16),
                (-0.87, 0.9),
                (-1.01, 0.41),
            ],
            Trace::Elbow => &[
                (0.90, -0.04),
                (1.12, 0.12),
                (1.06, 0.75),
                (0.65, 1.03),
                (-0.50 + s, 1.07),
                (-1.06, 0.76),
                (-0.94, 0.27),
            ],
        };
        [(-1.0 + c, -1.0), (0.82 - c, -1.0), (0.94, -0.62)]
            .into_iter()
            .chain(sides.iter().copied())
            .chain([(-1.0, -0.62)])
            .map(|(x, y)| self.at(x, y))
            .collect()
    }

    pub(in crate::urban) fn yard(
        &self,
        culture: &str,
        key: &str,
        ground: &dyn Ground,
    ) -> Vec<ActivityBuilding> {
        let mut buildings = vec![];
        let castle = standalone::parts(
            "defence.castle",
            culture,
            self.at(self.shoulder, 0.43),
            self.u,
            self.v,
            self.width * 1.02,
            self.depth * 0.74,
            0.85,
            key,
        )
        .unwrap_or_default();
        if castle.is_empty() {
            return buildings;
        }
        buildings.extend(activities::labelled_buildings(
            "defence.castle",
            culture,
            key,
            castle,
        ));

        let mut rng = Rng::new(key).fork("garrison-dependencies");
        let mut add = |archetype: &str, label: &'static str, x, y, w: f64, d: f64| {
            let ring = vec![
                self.at(x - w / 2., y - d / 2.),
                self.at(x + w / 2., y - d / 2.),
                self.at(x + w / 2., y + d / 2.),
                self.at(x - w / 2., y + d / 2.),
            ];
            let seed = format!("{key}/garrison/{}", buildings.len());
            buildings.extend(activities::labelled_buildings(
                archetype,
                culture,
                &seed,
                vec![(
                    Shape {
                        outer: ring,
                        holes: vec![],
                    },
                    label,
                )],
            ));
        };
        // Front-facing barracks on either side leave a broad parade ground.
        // Side courts take separate stables, stores and a chapel beyond it.
        for i in 0..self.ranges {
            let side = if i % 2 == 0 { -1.0 } else { 1.0 };
            let row = f64::from(i / 2);
            add(
                "military_barracks",
                "barracks",
                side * rng.range(0.52, 0.65),
                -0.69 + row * 0.23,
                rng.range(0.35, 0.49),
                rng.range(0.12, 0.17),
            );
        }
        add("arsenal", "hall", -0.79, 0.33, 0.19, 0.24);
        add("granary_ground", "barn", 0.79, 0.33, 0.19, 0.23);
        if activities::allowed(culture, "military_stable") {
            add("military_stable", "stable-range", -0.77, 0.62, 0.22, 0.16);
        } else {
            add("granary_ground", "barn", -0.77, 0.62, 0.22, 0.16);
        }
        add("guardhouse", "hall", 0.27, -0.83, 0.16, 0.12);
        add("garrison_chapel", "nave", 0.77, 0.61, 0.16, 0.23);
        if buildings
            .iter()
            .all(|body| activities::ground_fits(&body.ring, culture, ground))
        {
            buildings
        } else {
            vec![]
        }
    }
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
    let design = Fort::new(
        structure.garrison_seed.as_deref().unwrap_or(&layout.key),
        centre,
        block.axis.y.atan2(block.axis.x),
        programme.population,
        &surface,
    );
    let shape = Shape {
        outer: design.perimeter(),
        holes: vec![],
    };
    if !shape
        .outer
        .iter()
        .all(|p| g::contains(&reservation.shape, *p))
    {
        return;
    }
    let mut path = shape.outer;
    let gate = Point {
        x: (path[0].x + path[1].x) * 0.5,
        y: (path[0].y + path[1].y) * 0.5,
    };
    path.push(path[0]);
    let approach = layout.streets.get(reservation.street).and_then(|s| {
        s.path
            .windows(2)
            .map(|w| g::distance(gate, w[0], w[1]))
            .min_by(|a, b| a.0.total_cmp(&b.0))
            .map(|(_, _, point)| point)
    });
    if let Some(approach) = approach {
        layout.streets.push(Street {
            path: vec![
                approach,
                gate,
                design.at(0.0, -0.27),
                design.at(design.shoulder, 0.05),
            ],
            widths: vec![4.5; 4],
            rank: 2,
            role: "lane".into(),
        });
    }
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
}
