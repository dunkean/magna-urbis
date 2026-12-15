use serde::{Deserialize, Serialize};
use std::collections::HashMap;

use super::{
    BrushClearance, BrushClimate, Inputs, Landuse, Point, ScalarGrid,
    clearance::{Bounds, Index, edges, inside, segment_distance2},
    surrounding_relief,
    cover::{Cover, cover, hash, noise},
};
use crate::material::{MaterialError, length, raster::Bilinear, smooth};

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct BrushOptions {
    pub climate: BrushClimate,
    pub density: f32,
    pub size: f32,
    pub spacing: f32,
    pub follow_landuse: bool,
    pub forests: bool,
    pub forests_only: bool,
    pub detail: bool,
}

/// Sprite identifiers are the existing brush library's cell groups.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
enum Cell {
    Pine = 0,
    Broadleaf = 1,
    Tropical = 2,
    Cypress = 3,
    Downs = 4,
    Ridge = 5,
    Snow = 6,
    Rock = 7,
    Dune = 8,
    Wetland = 9,
    Crop = 10,
    Orchard = 11,
    Grass = 15,
    Peak = 16,
    Shrub = 17,
    Foothill = 18,
    Heath = 19,
    Woodland = 20,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "camelCase")]
#[repr(u8)]
pub enum BrushStampKind {
    Landform,
    Relief,
    Vegetation,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrushStamp {
    pub anchor: Point,
    pub brush: u8,
    pub cell: u8,
    /// Width in world metres and multiplier of the artwork's height-to-width ratio.
    pub scale: Point,
    pub tint: [f32; 4],
    pub flip: bool,
    pub detail: bool,
    pub kind: BrushStampKind,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrushStampPlan {
    pub origin: Point,
    pub width: f32,
    pub stamps: Vec<BrushStamp>,
}

impl BrushStampPlan {
    /// Origin and width followed by nine floats per instance: anchor, scale, RGBA and flags.
    /// Integer flags fit exactly in a float so both transports can send the same representation.
    pub fn packed(self) -> Vec<f32> {
        let mut packed = Vec::with_capacity(3 + 9 * self.stamps.len());
        packed.extend([self.origin[0], self.origin[1], self.width]);
        for stamp in self.stamps {
            packed.extend(stamp.anchor);
            packed.extend(stamp.scale);
            packed.extend(stamp.tint);
            let flags = u32::from(stamp.brush)
                | (u32::from(stamp.cell) << 5)
                | (u32::from(stamp.flip) << 10)
                | (u32::from(stamp.detail) << 11)
                | ((stamp.kind as u32) << 12);
            packed.push(flags as f32);
        }
        packed
    }
}

const DIRECTIONS: [Point; 4] = [[-1.0, 0.0], [1.0, 0.0], [0.0, -1.0], [0.0, 1.0]];
const CANDIDATE_SIDE: f64 = 648.07406984; // sqrt(420,000)

#[derive(Clone, Copy)]
struct Site {
    height: f32,
    slope: f32,
    relief: f32,
    tpi: f32,
    landuse: Landuse,
}

impl Site {
    fn prominence(self) -> f32 {
        self.relief.max(0.6 * (self.height - 250.0).max(0.0))
    }

    fn cover(self, climate: BrushClimate) -> Cover {
        cover(climate, self.height, self.slope, self.relief, self.tpi)
    }
}

struct Terrain<'a> {
    input: Inputs<'a>,
    clearance: Index<'a>,
    relief: Relief<'a>,
    lowland: f32,
    summit: f32,
    prominence: f32,
}

struct Relief<'a> {
    height: ScalarGrid<'a>,
    origin: Point,
    width: f32,
    size: usize,
    cell: f32,
    neighbours: Vec<[f32; 3]>,
}

impl<'a> Relief<'a> {
    fn new(input: &Inputs<'a>, cancelled: &impl Fn() -> bool) -> Result<Self, MaterialError> {
        let height = input.height;
        let (n, data) = height.texels();
        let size = n.min(512);
        let cell = input.width / size as f32;
        let radius = input.width / 65.0 * 3.0;
        let mut neighbours = Vec::with_capacity(size * size);
        for y in 0..size {
            if cancelled() {
                return Err(MaterialError::Cancelled);
            }
            for x in 0..size {
                let at = offset(input.origin, [x as f32 + 0.5, y as f32 + 0.5], cell);
                let h = if n == size {
                    data[y * n + x]
                } else {
                    height.sample(at)
                };
                let (relief, tpi) = surrounding_relief(at, h, radius, |p| height.sample(p));
                let (massif, _) = surrounding_relief(at, h, 900.0, |p| height.sample(p));
                neighbours.push([relief, tpi, massif]);
            }
        }
        Ok(Self {
            height,
            origin: input.origin,
            width: input.width,
            size,
            cell: input.width / n as f32,
            neighbours,
        })
    }

    fn nearby(&self, p: Point, channel: usize) -> f32 {
        Bilinear::at(p, self.origin, self.width, self.size).sample(|i| self.neighbours[i][channel])
    }

    fn slope(&self, p: Point) -> f32 {
        let gradient =
            DIRECTIONS.map(|direction| self.height.sample(offset(p, direction, self.cell)));
        length([gradient[1] - gradient[0], gradient[3] - gradient[2]]) / (2.0 * self.cell)
    }
}

impl Terrain<'_> {
    fn dry_height(&self, p: Point) -> Option<f32> {
        if !self.input.contains(p) || self.input.wet(p) {
            return None;
        }
        let height = self.relief.height.sample(p);
        (height > 0.0).then_some(height)
    }

    fn accepts(&self, p: Point) -> bool {
        !self.clearance.cleared(p)
            && self.input.landuse(p) != Landuse::Built
            && self.dry_height(p).is_some()
    }

    fn site(&self, p: Point) -> Site {
        Site {
            height: self.relief.height.sample(p),
            slope: self.relief.slope(p),
            relief: self.relief.nearby(p, 0),
            tpi: self.relief.nearby(p, 1),
            landuse: self.input.landuse(p),
        }
    }

    fn massif(&self, p: Point) -> f32 {
        self.dry_height(p).map_or(0.0, |_| self.relief.nearby(p, 2))
    }

    fn score(&self, s: Site) -> f32 {
        let elevation =
            ((s.height - self.lowland) / (self.summit - self.lowland).max(60.0)).clamp(0.0, 1.0);
        let prominence = (s.prominence() / self.prominence).clamp(0.0, 1.0);
        (0.5 * elevation + 0.3 * prominence + 0.2 * smooth(0.08, 0.45, s.slope)).clamp(0.0, 1.0)
            * (0.78 + 0.22 * smooth(-0.03, 0.08, s.tpi))
    }

    fn ranges(&mut self) {
        let mut heights = Vec::new();
        let mut prominence = Vec::new();
        for y in 0..48 {
            for x in 0..48 {
                let p = offset(
                    self.input.origin,
                    [x as f32 + 0.5, y as f32 + 0.5],
                    self.input.width / 48.0,
                );
                let site = self.site(p);
                if site.height > 0.0 {
                    heights.push(site.height);
                    prominence.push(site.prominence());
                }
            }
        }
        heights.sort_unstable_by(f32::total_cmp);
        prominence.sort_unstable_by(f32::total_cmp);
        if !heights.is_empty() {
            self.lowland = heights[heights.len() * 10 / 100];
            self.summit = heights[heights.len() * 98 / 100];
            self.prominence = prominence[prominence.len() * 97 / 100].max(120.0);
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Pass {
    Relief,
    Woodland,
    Ground,
    Trees,
}

impl Pass {
    fn salt(self) -> u32 {
        match self {
            Self::Relief => 181,
            Self::Ground => 1231,
            Self::Woodland | Self::Trees => 719,
        }
    }

    fn detail(self) -> bool {
        matches!(self, Self::Ground | Self::Trees)
    }
}

#[derive(Clone, Copy)]
struct Random {
    gx: i32,
    gy: i32,
    salt: u32,
}

impl Random {
    fn at(self, key: u32) -> f32 {
        self.exact(key) as f32
    }

    fn exact(self, key: u32) -> f64 {
        hash(self.gx, self.gy, self.salt ^ key)
    }
}

struct Mark {
    cell: Cell,
    width: f32,
    cover: f32,
    spacing: f32,
    priority: f32,
    variant: u8,
    opacity: f32,
    kind: BrushStampKind,
}

#[derive(Clone, Copy)]
struct Candidate {
    radius: f32,
    priority: f32,
    stamp: BrushStamp,
}

fn offset([x, y]: Point, [dx, dy]: Point, scale: f32) -> Point {
    [x + dx * scale, y + dy * scale]
}

fn landform(
    terrain: &Terrain<'_>,
    p: Point,
    site: Site,
    c: &Cover,
    r: Random,
    size: f32,
) -> Option<Mark> {
    if site.landuse.cultivated() || site.prominence() < 35.0 || site.slope < 0.04 {
        return None;
    }
    let score = c.mountain.max(terrain.score(site));
    let r1 = r.at(4411);
    let r2 = r.at(4423);
    let mut tier = if score > 0.74 + 0.12 * r1 {
        3
    } else if score > 0.54 + 0.10 * r1 {
        2
    } else if score > 0.38 + 0.08 * r2 {
        1
    } else if score > 0.10 + 0.08 * r2 {
        0
    } else {
        return None;
    };
    if smooth(0.0, -0.10, site.tpi) > 0.8 + 0.15 * r2 {
        return None;
    }
    let broad = terrain.massif(p);
    if broad < 40.0 {
        return None;
    }
    if tier != 0 && broad < 180.0 {
        tier = 0;
    } else if tier == 0 && broad > 360.0 {
        tier = 1;
    }
    let (cell, lo, hi, spacing, priority) = match tier {
        3 => (
            if c.snow > 0.25 + 0.30 * r2 {
                Cell::Snow
            } else {
                Cell::Peak
            },
            0.74,
            1.0,
            0.36,
            1.0,
        ),
        2 => (
            if c.snow > 0.45 + 0.30 * r2 {
                Cell::Snow
            } else {
                Cell::Ridge
            },
            0.54,
            0.86,
            0.36,
            0.6,
        ),
        1 => (Cell::Foothill, 0.38, 0.62, 0.4, 0.3),
        _ => (Cell::Downs, 0.10, 0.46, 1.1, 0.0),
    };
    let level = smooth(lo, hi, score);
    let cover = match tier {
        3 => 0.98,
        2 => 0.97,
        1 => 0.75 + 0.20 * level,
        _ => 0.25 + 0.25 * level,
    };
    let mut chain = broad;
    for direction in DIRECTIONS {
        for range in [1200.0, 2400.0] {
            chain = chain.max(terrain.massif(offset(p, direction, range)));
        }
    }
    let (min, max, per) = if tier == 0 {
        (400.0, 2000.0, 4.0)
    } else {
        (700.0, 4500.0, 2.2)
    };
    let core = (chain * per).clamp(min, max);
    let own = core.min(broad * per * if tier == 1 { 0.8 } else { 1.0 });
    let width = min.max(0.45 * core).max(own) * size * (0.85 + 0.30 * r.at(319));
    let width = width.min(max * size).min(terrain.input.width * 0.9);
    Some(Mark {
        cell,
        width,
        cover,
        spacing,
        priority: r.at(5501) + width / 4500.0 + priority,
        variant: (r.exact(6317) * 32.0) as u8,
        opacity: 1.0,
        kind: BrushStampKind::Landform,
    })
}

fn fits_landform(terrain: &Terrain<'_>, p: Point, width: f32) -> bool {
    [-0.4, -0.2, 0.0, 0.2, 0.4]
        .into_iter()
        .all(|dx| terrain.dry_height(offset(p, [dx, 0.0], width)).is_some())
        && [-0.15, -0.30].into_iter().all(|dy| {
            [-0.5, -0.25, 0.0, 0.25, 0.5].into_iter().all(|dx| {
                let q = offset(p, [dx, dy], width);
                !terrain.input.contains(q) || terrain.dry_height(q).is_some()
            })
        })
}

struct Texture {
    patch: f32,
    detail: f32,
    grain: f32,
}

fn tree(
    terrain: &Terrain<'_>,
    options: BrushOptions,
    pass: Pass,
    seed: u32,
    p: Point,
    site: Site,
    c: &Cover,
    r: Random,
    t: &Texture,
) -> Option<Mark> {
    let tree_width = 11.0 * options.size;
    let coarse = pass == Pass::Woodland;
    let stray = match site.landuse {
        Landuse::Woods | Landuse::Open => false,
        other => {
            if matches!(other, Landuse::Field | Landuse::Garden | Landuse::Orchard)
                || coarse
                || r.at(4049) > 0.1
                || !DIRECTIONS.into_iter().any(|d| {
                    terrain.input.landuse(offset(p, d, tree_width * 2.5)) == Landuse::Woods
                })
            {
                return None;
            }
            true
        }
    };
    let potential = if site.landuse == Landuse::Woods || stray {
        1.0
    } else {
        terrain
            .input
            .forest
            .and_then(|forest| forest.brush_cover(p))
            .unwrap_or(if options.follow_landuse { 0.0 } else { c.woods })
    };
    if potential < 0.02 {
        return None;
    }
    let pitch = terrain.input.width / 65.0;
    let conifer = c.temperature < 3.0
        || site.height > 1100.0
        || noise(p.map(|x| x / (pitch * 5.0)), seed ^ 2027) > 0.70;
    let cell = if c.temperature > 13.0 && options.climate.rainfall > 1100.0 {
        Cell::Tropical
    } else if conifer {
        Cell::Pine
    } else if c.temperature > 8.0 && options.climate.rainfall < 850.0 {
        Cell::Cypress
    } else {
        Cell::Broadleaf
    };
    let field =
        (potential * (0.55 + 1.3 * (0.6 * t.patch + 0.4 * t.detail - 0.25))).clamp(0.0, 1.0);
    let glade = smooth(
        0.28,
        0.55,
        noise(p.map(|x| x / (pitch * 11.0)), seed ^ 1409),
    );
    let canopy = if site.landuse == Landuse::Woods {
        0.82 + 0.18 * t.detail
    } else {
        smooth(0.32, 0.85, field) * (0.55 + 0.45 * t.grain) * glade
    };
    let cover = if stray {
        0.5
    } else {
        canopy
            * (1.0 - 0.45 * c.wet)
            * (1.0 - 0.75 * smooth(0.35, 0.85, c.mountain))
            * (1.0 - 0.5 * smooth(0.6, 0.9, terrain.score(site)))
    };
    if coarse && cover <= 0.45 {
        return None;
    }
    let mut width = tree_width * (0.8 + 0.45 * r.at(913));
    if coarse {
        width *= 2.4;
    }
    if site.landuse == Landuse::Woods {
        let mut inside = 0;
        for direction in DIRECTIONS {
            for distance in [1.4, 2.8] {
                if terrain
                    .input
                    .landuse(offset(p, direction, tree_width * distance))
                    == Landuse::Woods
                {
                    inside += 1;
                }
            }
        }
        let edge = (inside as f32 / 8.0
            + 0.3 * (noise(p.map(|q| q / (tree_width * 7.0)), seed ^ 3907) - 0.5))
            .clamp(0.0, 1.0);
        if r.at(2713) > smooth(0.15, 0.95, edge) {
            return None;
        }
        width *= 0.75 + 0.25 * edge;
    }
    if coarse
        && [-0.45, 0.0, 0.45].into_iter().any(|dx| {
            [-0.18, 0.0, 0.03]
                .into_iter()
                .any(|dy| !terrain.accepts(offset(p, [dx, dy], width)))
        })
    {
        return None;
    }
    let variant = if !coarse {
        (r.exact(6317) * 32.0) as u8
    } else if cell == Cell::Pine {
        [2, 3, 7][(t.grain * 2.99) as usize]
    } else {
        [0, 1, 4, 5, 6][(r.exact(3313) * 4.99) as usize]
    };
    Some(Mark {
        cell: if coarse { Cell::Woodland } else { cell },
        width,
        cover,
        spacing: if coarse { 0.34 } else { 0.36 },
        priority: r.at(5501),
        variant,
        opacity: 1.0,
        kind: BrushStampKind::Vegetation,
    })
}

fn ground(
    terrain: &Terrain<'_>,
    options: BrushOptions,
    site: Site,
    at: Point,
    seed: u32,
    c: &Cover,
    r: Random,
    t: &Texture,
) -> Option<Mark> {
    let mut variant = (r.exact(6317) * 32.0) as u8;
    let pitch = terrain.input.width / 65.0;
    let (cell, mut cover, scale) = match site.landuse {
        Landuse::Field | Landuse::Garden
            if terrain.input.occupation().and_then(|(_, d)| d).is_some() =>
        {
            return None;
        }
        Landuse::Field => {
            let crops: &[u8] = if c.temperature > 16.0 && c.wet > 0.30 {
                &[5, 0, 4]
            } else if site.slope > 0.12 {
                &[3, 0, 1]
            } else {
                &[0, 2, 0, 6, 7, 0, 1, 0]
            };
            variant = crops[(noise(at.map(|x| x / (pitch * 0.9)), seed ^ 7717)
                * crops.len() as f32
                * 0.999) as usize];
            (Cell::Crop, 0.15, 0.55)
        }
        Landuse::Garden => {
            variant = [4, 7, 4][(t.grain * 2.99) as usize];
            (Cell::Crop, 0.15, 0.4)
        }
        Landuse::Orchard => return None,
        Landuse::Marsh => (
            if t.detail > 0.7 {
                Cell::Grass
            } else {
                Cell::Wetland
            },
            0.9,
            0.55,
        ),
        Landuse::Meadow | Landuse::Pasture => {
            let base = if site.landuse == Landuse::Meadow {
                0.8
            } else {
                0.6
            };
            let cover = base * (0.6 + 0.5 * t.detail);
            if t.grain > 0.82 {
                (Cell::Heath, cover, 0.4)
            } else {
                variant = (r.exact(77) * 8.0) as u8;
                (Cell::Grass, cover, 0.32)
            }
        }
        Landuse::Commons => (
            if t.grain > 0.55 {
                Cell::Heath
            } else {
                Cell::Shrub
            },
            0.75 * (0.6 + 0.5 * t.detail),
            0.42,
        ),
        _ => {
            if options.follow_landuse
                && site.landuse == Landuse::Open
                && terrain
                    .input
                    .forest
                    .and_then(|f| f.brush_cover(at))
                    .is_none()
            {
                return None;
            }
            let wild = 0.3 + 0.55 * smooth(0.25, 0.75, 0.65 * t.patch + 0.35 * t.grain);
            if c.mountain > 0.25 || site.slope > 0.45 {
                (
                    Cell::Rock,
                    0.35 * smooth(0.2, 0.6, c.mountain.max(site.slope)),
                    0.5,
                )
            } else if c.wet > 0.35 {
                (Cell::Wetland, c.wet * 0.8 * wild, 0.5)
            } else if c.dry > 0.75 && c.temperature > 6.0 {
                variant = 8 + (t.grain * 7.99) as u8;
                if site.slope < 0.03 && t.patch > 0.55 {
                    (Cell::Dune, c.dry * 0.5 * wild, 1.2)
                } else {
                    (Cell::Shrub, c.dry * 0.5 * wild, 0.4)
                }
            } else if c.dry > 0.45 {
                if t.grain > 0.5 {
                    variant = 8 + (t.detail * 7.99) as u8;
                    (Cell::Shrub, 0.6 * wild, 0.4)
                } else {
                    (Cell::Grass, 0.6 * wild, 0.32)
                }
            } else {
                let cover = 0.7 * wild * (1.0 - 0.5 * c.woods);
                if t.grain > 0.62 {
                    (Cell::Heath, cover, 0.4)
                } else if t.grain > 0.50 {
                    variant = (t.detail * 7.99) as u8;
                    (Cell::Shrub, cover, 0.4)
                } else {
                    (Cell::Grass, cover, 0.32)
                }
            }
        }
    };
    if !matches!(site.landuse, Landuse::Field | Landuse::Garden) {
        cover *= 0.15;
    }
    Some(Mark {
        cell,
        width: 22.0 * options.size * scale * (0.85 + 0.30 * r.at(319)),
        cover,
        spacing: if site.landuse == Landuse::Field {
            0.30
        } else {
            0.44
        },
        priority: r.at(5501),
        variant,
        opacity: if cell == Cell::Grass { 0.9 } else { 1.0 },
        kind: if matches!(cell, Cell::Rock | Cell::Dune) {
            BrushStampKind::Relief
        } else {
            BrushStampKind::Vegetation
        },
    })
}

fn make_candidate(
    terrain: &Terrain<'_>,
    options: BrushOptions,
    pass: Pass,
    seed: u32,
    p: Point,
    r: Random,
) -> Option<Candidate> {
    if !terrain.accepts(p) {
        return None;
    }
    let site = terrain.site(p);
    let c = site.cover(options.climate);
    let pitch = terrain.input.width / 65.0;
    let texture = Texture {
        patch: noise(p.map(|x| x / (pitch * 7.0)), seed ^ 891),
        detail: noise(p.map(|x| x / (pitch * 1.8)), seed ^ 421),
        grain: noise(p.map(|x| x / (pitch * 0.55)), seed ^ 5309),
    };
    let mark = match pass {
        Pass::Relief => landform(terrain, p, site, &c, r, options.size),
        Pass::Woodland | Pass::Trees => {
            tree(terrain, options, pass, seed, p, site, &c, r, &texture)
        }
        Pass::Ground => ground(terrain, options, site, p, seed, &c, r, &texture),
    }?;
    if r.at(9811) > (mark.cover * options.density).clamp(0.0, 1.0) {
        return None;
    }
    let (mut anchor, mut width) = (p, mark.width);
    if pass == Pass::Relief {
        let foot = offset(p, [0.0, 0.20], mark.width);
        let mut fitted = 1.0;
        loop {
            width = mark.width * fitted;
            if fits_landform(terrain, foot, width) {
                break;
            }
            if fitted <= 0.4 {
                return None;
            }
            fitted *= 0.8;
        }
        anchor = offset(p, [0.0, 0.20], width);
        if !terrain.accepts(anchor) || terrain.input.landuse(anchor).cultivated() {
            return None;
        }
        if mark.cell == Cell::Downs {
            let tilled = [-0.3, 0.0, 0.3]
                .into_iter()
                .flat_map(|dx| [-0.3, -0.15, 0.0].into_iter().map(move |dy| [dx, dy]))
                .filter(|&p| terrain.input.landuse(offset(anchor, p, width)).cultivated())
                .count();
            if tilled > 3 {
                return None;
            }
        }
    }
    let height = if matches!(pass, Pass::Trees | Pass::Woodland) {
        0.90 + 0.20 * r.at(519)
    } else {
        0.95 + 0.10 * r.at(619)
    };
    let flip = if pass == Pass::Ground && site.landuse == Landuse::Field {
        noise(p.map(|x| x / (pitch * 0.90)), seed ^ 7723) > 0.5
    } else {
        r.exact(97) > 0.5
    };
    Some(Candidate {
        radius: mark.spacing * options.spacing * width * 0.5,
        priority: mark.priority,
        stamp: BrushStamp {
            anchor,
            brush: mark.cell as u8,
            cell: mark.variant,
            scale: [width, height],
            tint: [1.0, 1.0, 1.0, mark.opacity],
            flip,
            detail: pass.detail(),
            kind: mark.kind,
        },
    })
}

fn suppress(candidates: &[Candidate], stamps: &mut Vec<BrushStamp>) {
    let cell = candidates
        .iter()
        .map(|c| c.radius * 2.0)
        .fold(1.0e-6, f32::max);
    let index = |p: Point| p.map(|x| (x / cell).floor() as i32);
    let mut grid = HashMap::<[i32; 2], Vec<usize>>::new();
    for (i, c) in candidates.iter().enumerate() {
        grid.entry(index(c.stamp.anchor)).or_default().push(i);
    }
    'candidate: for (i, c) in candidates.iter().enumerate() {
        let [x, y] = index(c.stamp.anchor);
        for dy in -1..=1 {
            for dx in -1..=1 {
                if let Some(neighbours) = grid.get(&[x.saturating_add(dx), y.saturating_add(dy)]) {
                    for &j in neighbours {
                        let other = candidates[j];
                        if other.priority > c.priority || other.priority == c.priority && j < i {
                            let [a, b] = c.stamp.anchor;
                            let [u, v] = other.stamp.anchor;
                            if (a - u).powi(2) + (b - v).powi(2) < (c.radius + other.radius).powi(2)
                            {
                                continue 'candidate;
                            }
                        }
                    }
                }
            }
        }
        stamps.push(c.stamp);
    }
}

fn ceil_div(value: i32, div: i32) -> i32 {
    value.div_euclid(div) + i32::from(value.rem_euclid(div) != 0)
}

fn candidates(
    terrain: &Terrain<'_>,
    options: BrushOptions,
    pass: Pass,
    seed: u32,
    cancelled: &impl Fn() -> bool,
) -> Result<Vec<Candidate>, MaterialError> {
    let fine = f64::from(options.spacing.clamp(0.4, 1.0));
    let size = f64::from(options.size);
    let (step, pad) = match pass {
        Pass::Relief => (110.0 * fine, 2700.0),
        Pass::Ground => (22.0 * size * 0.3 * fine, 22.0 * size * 2.6),
        Pass::Woodland => (11.0 * size * 1.5 * fine, 44.0 * size),
        Pass::Trees => (11.0 * size * 0.66 * fine, 44.0 * size),
    };
    let span = f64::from(terrain.input.width);
    let start = terrain
        .input
        .origin
        .map(|v| ((f64::from(v) - pad) / step).floor());
    let end = terrain
        .input
        .origin
        .map(|v| ((f64::from(v) + span + pad) / step).ceil());
    if start
        .into_iter()
        .chain(end)
        .any(|x| x < f64::from(i32::MIN) + 1.0 || x > f64::from(i32::MAX) - 1.0)
    {
        return Err(MaterialError::InvalidAddress);
    }
    let side = ((span + 2.0 * pad) / step).ceil() + 2.0;
    let stride = (side
        .max(end[0] - start[0] + 1.0)
        .max(end[1] - start[1] + 1.0)
        / CANDIDATE_SIDE)
        .ceil()
        .max(1.0) as i32;
    let [x, y] = start.map(|v| ceil_div(v as i32, stride));
    let [right, bottom] = end.map(|v| (v as i32).div_euclid(stride));
    let mut items = Vec::new();
    for row in y..=bottom {
        if cancelled() {
            return Err(MaterialError::Cancelled);
        }
        for column in x..=right {
            let gx = column * stride;
            let gy = row * stride;
            let r = Random {
                gx,
                gy,
                salt: seed ^ pass.salt(),
            };
            let px = ((f64::from(gx) + 0.1 + r.exact(71) * 0.8) * step) as f32;
            let py = ((f64::from(gy) + 0.1 + r.exact(191) * 0.8) * step) as f32;
            if let Some(mark) = make_candidate(terrain, options, pass, seed, [px, py], r) {
                items.push(mark);
            }
        }
    }
    Ok(items)
}

fn orchards(
    terrain: &Terrain<'_>,
    options: BrushOptions,
    geometry: &BrushClearance,
    seed: u32,
    stamps: &mut Vec<BrushStamp>,
    cancelled: &impl Fn() -> bool,
) -> Result<(), MaterialError> {
    for orchard in &geometry.orchards {
        if orchard.points.len() < 3 {
            continue;
        }
        let angle = orchard.angle.unwrap_or_else(|| {
            edges(&orchard.points)
                .map(|(a, b)| [b[0] - a[0], b[1] - a[1]])
                .max_by(|&a, &b| length(a).total_cmp(&length(b)))
                .map_or(0.0, |[x, y]| y.atan2(x))
        });
        let (s, c) = angle.sin_cos();
        let rotate = |[x, y]: Point| [x * c + y * s, -x * s + y * c];
        let world = |[u, v]: Point| [u * c - v * s, u * s + v * c];
        let bounds = Bounds::from_points(&orchard.points).unwrap();
        let [x0, y0] = bounds.min;
        let [x1, y1] = bounds.max;
        let frame = Bounds {
            min: terrain.input.origin,
            max: terrain.input.origin.map(|v| v + terrain.input.width),
        };
        let [x0, y0] = [x0.max(frame.min[0]), y0.max(frame.min[1])];
        let [x1, y1] = [x1.min(frame.max[0]), y1.min(frame.max[1])];
        if x1 < x0 || y1 < y0 {
            continue;
        }
        let rotated =
            Bounds::from_points(&[[x0, y0], [x0, y1], [x1, y0], [x1, y1]].map(rotate)).unwrap();
        let start = rotated.min.map(|v| (v / 9.0).floor() as i32);
        let end = rotated.max.map(|v| (v / 9.0).ceil() as i32);
        let side = (0..2)
            .map(|i| f64::from(end[i]) - f64::from(start[i]) + 1.0)
            .fold(1.0, f64::max);
        let stride = (side / CANDIDATE_SIDE).ceil() as i32;
        for j in ceil_div(start[1], stride)..=end[1].div_euclid(stride) {
            if cancelled() {
                return Err(MaterialError::Cancelled);
            }
            let gy = j * stride;
            for i in ceil_div(start[0], stride)..=end[0].div_euclid(stride) {
                let gx = i * stride;
                let r = Random {
                    gx,
                    gy,
                    salt: seed ^ 11731,
                };
                if r.exact(883) >= 0.88 {
                    continue;
                }
                let anchor = world([
                    ((f64::from(gx) + 0.5) * 9.0 + (r.exact(0) - 0.5) * 4.68) as f32,
                    ((f64::from(gy) + 0.5) * 9.0 + (r.exact(71) - 0.5) * 2.79) as f32,
                ]);
                if !bounds.contains(anchor)
                    || terrain.input.landuse(anchor) != Landuse::Orchard
                    || !terrain.accepts(anchor)
                {
                    continue;
                }
                let width = (6.5 * options.size * (0.74 + 0.54 * r.at(319))).clamp(4.5, 8.5);
                let height = width * 1.25;
                let centre = offset(anchor, [0.0, -0.45], height);
                let radius2 = (width * width + height * height) * 0.25;
                if !inside(centre, &orchard.points)
                    || orchard.holes.iter().any(|h| inside(centre, h))
                    || std::iter::once(&orchard.points)
                        .chain(&orchard.holes)
                        .any(|ring| {
                            edges(ring).any(|(a, b)| segment_distance2(centre, a, b) < radius2)
                        })
                {
                    continue;
                }
                stamps.push(BrushStamp {
                    anchor,
                    brush: Cell::Orchard as u8,
                    cell: (r.exact(6317) * 3.0) as u8,
                    scale: [width, 1.0],
                    tint: [1.0; 4],
                    flip: r.exact(97) > 0.5,
                    detail: false,
                    kind: BrushStampKind::Vegetation,
                });
            }
        }
    }
    Ok(())
}

pub(super) fn plan(
    input: Inputs<'_>,
    seed: u32,
    mut options: BrushOptions,
    geometry: &BrushClearance,
    cancelled: impl Fn() -> bool,
) -> Result<BrushStampPlan, MaterialError> {
    if !options.climate.valid()
        || [options.density, options.size, options.spacing]
            .into_iter()
            .any(|x| !x.is_finite())
    {
        return Err(MaterialError::InvalidOptions);
    }
    if cancelled() {
        return Err(MaterialError::Cancelled);
    }
    let mut plan = BrushStampPlan {
        origin: input.origin,
        width: input.width,
        stamps: Vec::new(),
    };
    options.density = options.density.clamp(0.0, 2.0);
    options.size = options.size.clamp(0.1, 2.0);
    options.spacing = options.spacing.clamp(0.3, 3.0);
    if options.density == 0.0 || options.forests_only && !options.forests {
        return Ok(plan);
    }
    let clearance = Index::new(&input, geometry)?;
    let relief = Relief::new(&input, &cancelled)?;
    let mut terrain = Terrain {
        input,
        clearance,
        relief,
        lowland: 0.0,
        summit: 0.0,
        prominence: 900.0,
    };
    terrain.ranges();
    for pass in [Pass::Relief, Pass::Woodland, Pass::Ground, Pass::Trees] {
        let enabled = match pass {
            Pass::Relief => !options.forests_only && plan.width >= 400.0,
            Pass::Woodland => options.forests,
            Pass::Ground => options.detail && !options.forests_only,
            Pass::Trees => options.detail && options.forests,
        };
        if enabled {
            suppress(
                &candidates(&terrain, options, pass, seed, &cancelled)?,
                &mut plan.stamps,
            );
        }
    }
    if !options.forests_only {
        orchards(
            &terrain,
            options,
            geometry,
            seed,
            &mut plan.stamps,
            &cancelled,
        )?;
    }
    let group = |stamp: &BrushStamp| {
        if stamp.kind == BrushStampKind::Landform {
            0
        } else if stamp.detail {
            2
        } else {
            1
        }
    };
    let mut counts = [0_u64; 3];
    for stamp in &plan.stamps {
        counts[group(stamp)] += 1;
    }
    let mut seen = [0_u64; 3];
    plan.stamps.retain(|stamp| {
        // Keep the coarse plan identical when adding detail and stay within the native reply budget.
        const LIMITS: [u64; 3] = [20_000, 80_000, 230_000];
        let group = group(stamp);
        let limit = LIMITS[group];
        if counts[group] <= limit {
            return true;
        }
        let i = seen[group];
        seen[group] += 1;
        i * limit / counts[group] != (i + 1) * limit / counts[group]
    });
    plan.stamps.sort_unstable_by(|a, b| {
        (a.kind != BrushStampKind::Landform)
            .cmp(&(b.kind != BrushStampKind::Landform))
            .then_with(|| a.anchor[1].total_cmp(&b.anchor[1]))
            .then_with(|| a.anchor[0].total_cmp(&b.anchor[0]))
            .then_with(|| a.brush.cmp(&b.brush))
    });
    if cancelled() {
        return Err(MaterialError::Cancelled);
    }
    Ok(plan)
}
