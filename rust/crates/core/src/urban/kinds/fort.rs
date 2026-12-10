//! A keep and its bailey on a shared axis. The quarter planner can reuse the
//! design on a reserved site without adopting the isolated settlement's access.
use super::{Layout, Point, Shape, Street, Surface, g};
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
        let scale = (f64::from(population.max(60)) / 900.0)
            .sqrt()
            .clamp(0.55, 2.4);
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
        [
            (-1.0 + c, -1.0),
            (0.82 - c, -1.0),
            (0.94, -0.62),
            (1.0, 0.59),
            (0.73 + self.skew, 0.98),
            (-0.57 + self.skew, 1.0),
            (-0.94, 0.74),
            (-1.0, -0.62),
        ]
        .into_iter()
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
    let Some(reservation) = programme.reservations.iter().find(|r| {
        programme
            .demands
            .iter()
            .any(|d| d.id == r.demand_id && d.role == "craft.activity")
    }) else {
        return;
    };
    let Some(centre) = layout
        .structure
        .as_ref()
        .and_then(|s| s.centers.first())
        .map(|c| c.point)
    else {
        return;
    };
    let block = &layout.blocks[reservation.block];
    let design = Fort::new(
        &layout.key,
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
