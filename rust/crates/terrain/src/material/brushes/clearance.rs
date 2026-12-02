use serde::{Deserialize, Serialize};

use super::{Inputs, Point};
use crate::material::MaterialError;

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BrushClearance {
    #[serde(default)]
    pub corridors: Vec<BrushCorridor>,
    #[serde(default)]
    pub rings: Vec<BrushRing>,
    #[serde(default)]
    pub towns: Vec<BrushTown>,
    #[serde(default)]
    pub orchards: Vec<BrushOrchard>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct BrushCorridor {
    pub path: Vec<Point>,
    /// Radius of the corridor, including the ink's clearance beyond the drawn edge.
    pub radius: f32,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct BrushRing {
    pub points: Vec<Point>,
    pub pad: f32,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct BrushTown {
    pub center: Point,
    pub radius: f32,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct BrushOrchard {
    pub points: Vec<Point>,
    #[serde(default)]
    pub holes: Vec<Vec<Point>>,
    pub angle: Option<f32>,
}

#[derive(Clone, Copy)]
pub(super) struct Bounds {
    pub min: Point,
    pub max: Point,
}

impl Bounds {
    pub fn from_points(points: &[Point]) -> Option<Self> {
        let (&first, rest) = points.split_first()?;
        Some(rest.iter().fold(
            Self {
                min: first,
                max: first,
            },
            |mut bounds, &p| {
                for axis in 0..2 {
                    bounds.min[axis] = bounds.min[axis].min(p[axis]);
                    bounds.max[axis] = bounds.max[axis].max(p[axis]);
                }
                bounds
            },
        ))
    }

    fn expand(self, pad: f32) -> Self {
        Self {
            min: self.min.map(|v| v - pad),
            max: self.max.map(|v| v + pad),
        }
    }

    pub fn contains(self, point: Point) -> bool {
        (0..2).all(|axis| self.min[axis] <= point[axis] && point[axis] <= self.max[axis])
    }

    fn intersects(self, other: Self) -> bool {
        (0..2).all(|axis| self.min[axis] <= other.max[axis] && other.min[axis] <= self.max[axis])
    }
}

fn distance2([x, y]: Point, [u, v]: Point) -> f32 {
    (x - u).powi(2) + (y - v).powi(2)
}

pub(super) fn segment_distance2(p: Point, a: Point, b: Point) -> f32 {
    let [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    let d2 = dx * dx + dy * dy;
    if d2 == 0.0 {
        return distance2(p, a);
    }
    let t = (((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / d2).clamp(0.0, 1.0);
    distance2(p, [a[0] + t * dx, a[1] + t * dy])
}

pub(super) fn edges(points: &[Point]) -> impl Iterator<Item = (Point, Point)> + '_ {
    points
        .iter()
        .copied()
        .zip(points.iter().copied().cycle().skip(1))
}

pub(super) fn inside([x, y]: Point, points: &[Point]) -> bool {
    let mut inside = false;
    for ([ax, ay], [bx, by]) in edges(points) {
        if (ay > y) != (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax {
            inside = !inside;
        }
    }
    inside
}

enum Shape<'a> {
    Segment { a: Point, b: Point, radius: f32 },
    Ring(&'a BrushRing),
    Town(BrushTown),
}

impl Shape<'_> {
    fn contains(&self, p: Point) -> bool {
        match self {
            Self::Segment { a, b, radius } => segment_distance2(p, *a, *b) <= radius * radius,
            Self::Ring(ring) => {
                inside(p, &ring.points)
                    || edges(&ring.points)
                        .any(|(a, b)| segment_distance2(p, a, b) <= ring.pad * ring.pad)
            }
            Self::Town(town) => distance2(p, town.center) <= town.radius * town.radius,
        }
    }
}

const SIDE: usize = 64;

/// Broad phase over the immutable geometry. The anchor test uses the actual corridors,
/// yard/footprint edges and settlement circles.
pub(super) struct Index<'a> {
    frame: Bounds,
    scale: f32,
    cells: Vec<Vec<usize>>,
    shapes: Vec<(Bounds, Shape<'a>)>,
}

impl<'a> Index<'a> {
    pub fn new(source: &Inputs<'_>, geometry: &'a BrushClearance) -> Result<Self, MaterialError> {
        const MAX_POINTS: usize = 1_000_000;
        let point = |p: &Point| p.iter().all(|v| v.is_finite() && v.abs() < 1.0e8);
        let radius = |v: f32| (0.0..1.0e8).contains(&v);
        let mut count = geometry.towns.len();
        let mut path = |points: &[Point]| {
            count = count.saturating_add(points.len());
            count <= MAX_POINTS && points.iter().all(point)
        };
        if !geometry
            .corridors
            .iter()
            .all(|c| radius(c.radius) && path(&c.path))
            || !geometry
                .rings
                .iter()
                .all(|r| radius(r.pad) && path(&r.points))
            || !geometry
                .towns
                .iter()
                .all(|t| point(&t.center) && radius(t.radius))
            || !geometry.orchards.iter().all(|o| {
                o.angle.is_none_or(f32::is_finite)
                    && path(&o.points)
                    && o.holes.iter().all(|h| path(h))
            })
        {
            return Err(MaterialError::InvalidOptions);
        }
        let mut index = Self {
            frame: Bounds {
                min: source.origin,
                max: source.origin.map(|v| v + source.width),
            },
            scale: SIDE as f32 / source.width,
            cells: vec![Vec::new(); SIDE * SIDE],
            shapes: Vec::new(),
        };
        for corridor in &geometry.corridors {
            for pair in corridor.path.windows(2) {
                let [a, b] = [pair[0], pair[1]];
                let bounds = Bounds::from_points(pair).unwrap().expand(corridor.radius);
                index.insert(
                    bounds,
                    Shape::Segment {
                        a,
                        b,
                        radius: corridor.radius,
                    },
                );
            }
        }
        for ring in &geometry.rings {
            if ring.points.len() >= 3 {
                let bounds = Bounds::from_points(&ring.points).unwrap().expand(ring.pad);
                index.insert(bounds, Shape::Ring(ring));
            }
        }
        for &town in &geometry.towns {
            let bounds = Bounds {
                min: town.center,
                max: town.center,
            }
            .expand(town.radius);
            index.insert(bounds, Shape::Town(town));
        }
        Ok(index)
    }

    fn cell(&self, point: Point) -> [usize; 2] {
        std::array::from_fn(|axis| {
            (((point[axis] - self.frame.min[axis]) * self.scale) as usize).min(SIDE - 1)
        })
    }

    fn insert(&mut self, bounds: Bounds, shape: Shape<'a>) {
        if !self.frame.intersects(bounds) {
            return;
        }
        let [left, top] = self.cell(bounds.min);
        let [right, bottom] = self.cell(bounds.max);
        let id = self.shapes.len();
        for y in top..=bottom {
            for x in left..=right {
                self.cells[y * SIDE + x].push(id);
            }
        }
        self.shapes.push((bounds, shape));
    }

    pub fn cleared(&self, p: Point) -> bool {
        let [x, y] = self.cell(p);
        self.cells[y * SIDE + x].iter().any(|&id| {
            let (bounds, shape) = &self.shapes[id];
            bounds.contains(p) && shape.contains(p)
        })
    }
}
