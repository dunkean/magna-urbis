//! Institutions use a whole site at the settlement's centre. The cadastre
//! reserves the site for its programme before subdividing the surrounding homes.
use super::{Layout, Point, Shape, Street, Surface, g};
use crate::settlements::activities::ActivityBuilding;
use crate::urban::{Block, Quarter, activities, parcels::standalone};

const PREFIX: &str = "reserve:precinct:";
pub(in crate::urban) const ABBEY: &str = "worship.monastery";
pub(in crate::urban) const KHAN: &str = "commerce.caravanserai";
pub(in crate::urban) const INN: &str = "commerce.inn";
pub(in crate::urban) const HALL: &str = "commerce.market.hall";

pub(in crate::urban) fn role(kind: &str) -> Option<&str> {
    kind.strip_prefix(PREFIX)
}

pub(in crate::urban) fn mark(block: &mut Block, role: &str) {
    block.kind = format!("{PREFIX}{role}");
}

fn dimension(role: &str, pop: u32) -> (f64, f64) {
    let scale = (0.76 + (f64::from(pop) / 1400.0).sqrt() * 0.4).clamp(0.8, 1.4);
    let (w, d) = match role {
        ABBEY => (91., 69.),
        KHAN => (82., 72.),
        INN => (63., 53.),
        _ => (60., 46.),
    };
    (w * scale, d * scale)
}

#[derive(Clone, Copy)]
struct SiteFrame {
    front: Point,
    u: Point,
    v: Point,
    w: f64,
    d: f64,
}

impl SiteFrame {
    fn at(self, x: f64, y: f64) -> Point {
        Point {
            x: self.front.x + self.u.x * self.w * x + self.v.x * self.d * y,
            y: self.front.y + self.u.y * self.w * x + self.v.y * self.d * y,
        }
    }
    fn rect(self, x0: f64, x1: f64, y0: f64, y1: f64) -> Shape {
        g::normalized(Shape {
            outer: vec![
                self.at(x0, y0),
                self.at(x1, y0),
                self.at(x1, y1),
                self.at(x0, y1),
            ],
            holes: vec![],
        })
    }

    fn buildings(self, role: &str, culture: &str, key: &str) -> Vec<ActivityBuilding> {
        let mut pieces = vec![];
        let mut form = |use_role: &str, building_culture: &str, [x, y, w, d]: [f64; 4]| {
            let parts = standalone::parts(
                use_role,
                building_culture,
                self.at(x, y),
                self.u,
                self.v,
                self.w * w,
                self.d * d,
                0.85,
                key,
            );
            if let Some(parts) = parts {
                pieces.extend(activities::labelled_buildings(
                    use_role,
                    building_culture,
                    key,
                    parts,
                ));
            }
        };
        match role {
            ABBEY => {
                form(ABBEY, culture, [-0.12, 0.57, 0.67, 0.75]);
                form("rural.tithe-barn.grange", culture, [0.32, 0.69, 0.22, 0.46]);
                form(INN, culture, [0.31, 0.26, 0.25, 0.27]);
            }
            KHAN => {
                let caravan_culture = if activities::allowed(culture, "caravanserai") {
                    culture
                } else {
                    "ksar-oasis"
                };
                form(KHAN, caravan_culture, [-0.10, 0.57, 0.69, 0.73]);
                form(HALL, culture, [0.33, 0.60, 0.23, 0.50]);
            }
            INN => {
                form(INN, culture, [-0.15, 0.53, 0.61, 0.81]);
                form("commerce.stable", culture, [0.27, 0.72, 0.36, 0.34]);
            }
            HALL => {
                form(HALL, culture, [-0.16, 0.61, 0.61, 0.62]);
                form(INN, culture, [0.29, 0.67, 0.32, 0.51]);
            }
            _ => {}
        }
        pieces
    }
}

/// A separate complex for a relay that has no houses outside its compound.
pub(in crate::urban) fn caravan_yard(
    culture: &str,
    key: &str,
    centre: Point,
    angle: f64,
    pop: u32,
    ground: &dyn crate::settlements::installations::Ground,
) -> Vec<ActivityBuilding> {
    let (sin, cos) = angle.sin_cos();
    let (w, d) = dimension(KHAN, pop);
    let frame = SiteFrame {
        front: Point {
            x: centre.x + sin * d * 0.5,
            y: centre.y - cos * d * 0.5,
        },
        u: Point { x: cos, y: sin },
        v: Point { x: -sin, y: cos },
        w,
        d,
    };
    let pieces = frame.buildings(KHAN, culture, key);
    if pieces
        .iter()
        .all(|body| activities::ground_fits(&body.ring, culture, ground))
    {
        pieces
    } else {
        vec![]
    }
}

/// Provide the actual form on the reserved rectangle. Lot subdivision does
/// not get to replace an abbey or a khan with the footprint of a house.
pub(in crate::urban) fn buildings(
    layout: &Layout,
    block: usize,
    shape: &Shape,
    key: &str,
) -> Vec<ActivityBuilding> {
    let Some(block) = layout.blocks.get(block) else {
        return vec![];
    };
    let Some(role) = role(&block.kind) else {
        return vec![];
    };
    let centre = g::centroid(&block.shape);
    let u = block.axis;
    let v = Point { x: -u.y, y: u.x };
    let span = |axis: Point| {
        block
            .shape
            .outer
            .iter()
            .map(|p| ((p.x - centre.x) * axis.x + (p.y - centre.y) * axis.y).abs())
            .fold(0.0_f64, f64::max)
            * 2.0
    };
    let (w, d) = (span(u), span(v));
    let front = Point {
        x: centre.x - v.x * d * 0.5,
        y: centre.y - v.y * d * 0.5,
    };
    let frame = SiteFrame { front, u, v, w, d };
    let mut pieces = frame.buildings(role, &layout.culture, key);
    pieces.retain(|b| b.ring.iter().all(|p| g::contains(shape, *p)));
    pieces
}

fn through_route(street: &Street) -> bool {
    street.rank <= 1
        || matches!(
            street.role.as_str(),
            "regional" | "approach" | "bridge" | "causeway" | "quay" | "boardwalk"
        )
}

/// Keep the precinct near the existing homes. Main streets stay in place;
/// the end of a minor lane can become the entrance to the complex.
pub(in crate::urban) fn place(layout: &mut Layout, form: &str, pop: u32, surface: Surface<'_>) {
    let role = match form {
        "monastic-village" => ABBEY,
        "caravan-village" => KHAN,
        "caravan-hamlet" => INN,
        "landing-hamlet" | "market-village" => HALL,
        _ => return,
    };
    if layout
        .blocks
        .iter()
        .any(|b| self::role(&b.kind) == Some(role))
    {
        return;
    }
    let nucleus = layout
        .structure
        .as_ref()
        .and_then(|s| s.centers.first())
        .map_or(layout.center, |c| c.point);
    let (sum, total) = layout.blocks.iter().filter(|b| b.kind == "block").fold(
        (nucleus, 1.0),
        |(sum, total), block| {
            let p = g::centroid(&block.shape);
            let distance = super::dist(p, nucleus);
            let mass = g::area(&block.shape).min(1800.0) / (1.0 + (distance / 250.0).powi(2));
            (
                Point {
                    x: sum.x + p.x * mass,
                    y: sum.y + p.y * mass,
                },
                total + mass,
            )
        },
    );
    let centre = Point {
        x: sum.x / total,
        y: sum.y / total,
    };
    let edges: Vec<_> = layout
        .streets
        .iter()
        .enumerate()
        .flat_map(|(i, s)| {
            s.path.windows(2).enumerate().map(move |(j, w)| {
                (
                    i,
                    w[0],
                    w[1],
                    s.widths.get(j).copied().unwrap_or(4.0).max(3.0),
                )
            })
        })
        .filter(|&(_, a, b, _)| g::distance(centre, a, b).0 < 290.0)
        .collect();
    let road_areas: Vec<_> = edges
        .iter()
        .flat_map(|&(i, a, b, w)| {
            g::ribbon(&[a, b], &[w, w])
                .into_iter()
                .map(move |shape| (i, shape))
        })
        .collect();
    let (w, d) = dimension(role, pop);
    let mut candidates = vec![];
    for (i, a, b, width) in edges {
        if matches!(
            layout.streets[i].role.as_str(),
            "bridge" | "causeway" | "quay" | "boardwalk"
        ) {
            continue;
        }
        let length = super::dist(a, b);
        if length < 7.0 {
            continue;
        }
        let near = g::distance(centre, a, b).2;
        for size in [1.0, 0.84] {
            for side in [1.0, -1.0] {
                let u = Point {
                    x: side * (b.x - a.x) / length,
                    y: side * (b.y - a.y) / length,
                };
                let v = Point { x: -u.y, y: u.x };
                let front = Point {
                    x: near.x + v.x * (width * 0.5 + 0.25),
                    y: near.y + v.y * (width * 0.5 + 0.25),
                };
                for shift in [0.0, -0.5, 0.5] {
                    let front = Point {
                        x: front.x + u.x * shift * w,
                        y: front.y + u.y * shift * w,
                    };
                    let frame = SiteFrame {
                        front,
                        u,
                        v,
                        w: w * size,
                        d: d * size,
                    };
                    let score = super::dist(frame.at(0., 0.25), centre) + (1. - size) * 110.0;
                    candidates.push((score, frame));
                }
            }
        }
    }
    candidates.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut best = None;
    for (score, f) in candidates {
        if best
            .as_ref()
            .is_some_and(|(spent, _, _, _)| score >= *spent)
        {
            break;
        }
        let shape = f.rect(-0.5, 0.5, 0.0, 1.0);
        if shape
            .outer
            .iter()
            .any(|p| p.x < 0. || p.y < 0. || p.x > surface.width || p.y > surface.width)
        {
            continue;
        }
        let mut overlap = road_areas
            .iter()
            .filter(|(_, road)| {
                g::intersection(road, &shape)
                    .iter()
                    .map(g::area)
                    .sum::<f64>()
                    > 0.8
            })
            .map(|(i, _)| *i)
            .collect::<Vec<_>>();
        overlap.sort_unstable();
        overlap.dedup();
        if overlap.len() > 2
            || overlap.iter().any(|&i| {
                let street = &layout.streets[i];
                through_route(street)
                    || !street
                        .path
                        .first()
                        .into_iter()
                        .chain(street.path.last())
                        .any(|p| g::contains(&shape, *p))
            })
        {
            continue;
        }
        if g::dry_clip(&surface, &shape)
            .iter()
            .map(g::area)
            .sum::<f64>()
            < g::area(&shape) - 0.5
        {
            continue;
        }
        let buildings = f.buildings(role, &layout.culture, &layout.key);
        if buildings.iter().any(|b| b.archetype == role)
            && buildings
                .iter()
                .all(|b| activities::ground_fits(&b.ring, &layout.culture, &surface))
        {
            let score = score + 13.0 * overlap.len() as f64;
            if best.as_ref().is_none_or(|(spent, _, _, _)| score < *spent) {
                best = Some((score, f, shape, overlap));
            }
        }
    }
    let Some((_, frame, shape, overlap)) = best else {
        return;
    };
    if !overlap.is_empty() {
        let outside = Shape {
            outer: g::rectangle(0.0, 0.0, surface.width, surface.width).outer,
            holes: vec![shape.outer.clone()],
        };
        layout.streets = std::mem::take(&mut layout.streets)
            .into_iter()
            .enumerate()
            .flat_map(|(i, street)| {
                if overlap.contains(&i) {
                    super::super::macroplan::clip(&street, &outside)
                } else {
                    vec![street]
                }
            })
            .collect();
    }
    for block in &mut layout.blocks {
        if block.kind == "deleted"
            || g::intersection(&block.shape, &shape)
                .iter()
                .map(g::area)
                .sum::<f64>()
                < 0.5
        {
            continue;
        }
        match g::difference(&block.shape, &shape)
            .into_iter()
            .max_by(|a, b| g::area(a).total_cmp(&g::area(b)))
        {
            Some(left) if g::area(&left) > 40.0 => block.shape = left,
            _ => block.kind = "deleted".into(),
        }
    }
    let zone = layout
        .blocks
        .iter()
        .find(|b| b.kind == "block")
        .map_or("village", |b| b.zone.as_str())
        .to_owned();
    let quarter = layout.quarters.len();
    layout.quarters.push(Quarter {
        shape: shape.clone(),
        phase: 0,
        zone: zone.clone(),
    });
    layout.blocks.push(Block {
        shape,
        quarter,
        kind: format!("{PREFIX}{role}"),
        axis: frame.u,
        zone,
        phase: Some(0),
    });
    if let Some(district) = layout
        .structure
        .as_mut()
        .and_then(|s| s.districts.first_mut())
    {
        district.quarters.push(quarter);
    }
}
