//! Underground floor, rock and section roof sampled in world metres.

use serde::{Deserialize, Serialize};
use std::array::from_fn;

use super::{
    Color, HeightEncoding, HeightPyramid, LandInputs, LandSite, MaterialError, MaterialSample,
    Point, ScalarGrid, Tile, dot, dot3,
    identity::{Digest, Footprint},
    length, mix, mix_color,
    planes::write_rows,
    smooth, tint, unit,
    water::{self, WaterLook, WaterMaterial, WaterRecipe},
};

pub(super) const VERSION: &str = "physical-cavern/1";

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CavernRecipe {
    pub roof: f32,
    pub darkness: f32,
    pub fungi: f32,
}

impl CavernRecipe {
    pub(super) fn valid(self) -> bool {
        (10.0..=150.0).contains(&self.roof)
            && (0.0..=1.0).contains(&self.darkness)
            && (0.0..=2.0).contains(&self.fungi)
    }
}

pub(super) fn prepare_water(water: &mut WaterRecipe) {
    if water.visible {
        water.look = Some(WaterLook::Cave);
    }
    water.cold_offset = 0.0;
    water.thaw = 0.0;
    water.lake_drawdown = 0.0;
    water.sea_ice = None;
    water.waves = 0.0;
    water.fresh = [0.0; 4];
}

pub(super) struct Vault {
    origin: Point,
    width: f32,
    side: usize,
    section: Vec<f32>,
}

const AXES: [Point; 4] = [[1.0, 0.0], [-1.0, 0.0], [0.0, 1.0], [0.0, -1.0]];
const NEIGHBORS: [(isize, isize, f32); 4] = [
    (-1, 0, 1.0),
    (0, -1, 1.0),
    (-1, -1, std::f32::consts::SQRT_2),
    (1, -1, std::f32::consts::SQRT_2),
];

fn sweep(side: usize, backwards: bool, mut visit: impl FnMut(usize, usize, f32)) {
    for k in 0..side * side {
        let i = if backwards { side * side - 1 - k } else { k };
        let sign = if backwards { -1 } else { 1 };
        let (x, y) = (i % side, i / side);
        for (dx, dy, distance) in NEIGHBORS {
            let j = (x as isize + sign * dx, y as isize + sign * dy);
            if (0..side as isize).contains(&j.0) && (0..side as isize).contains(&j.1) {
                visit(i, j.1 as usize * side + j.0 as usize, distance);
            }
        }
    }
}

fn distance(side: usize, seeds: impl Fn(usize) -> bool) -> (Vec<f32>, Vec<usize>) {
    let mut nearest: Vec<_> = (0..side * side)
        .map(|i| if seeds(i) { i } else { usize::MAX })
        .collect();
    let mut distances: Vec<_> = nearest
        .iter()
        .map(|&i| if i == usize::MAX { f32::INFINITY } else { 0.0 })
        .collect();
    for reverse in [false, true] {
        sweep(side, reverse, |i, j, step| {
            let through = distances[j] + step;
            if through < distances[i] {
                distances[i] = through;
                nearest[i] = nearest[j];
            }
        });
    }
    (distances, nearest)
}

impl Vault {
    pub(super) fn new(mask: &ScalarGrid<'_>, height: &HeightPyramid, clearance: f32) -> Self {
        let (origin, width, side, cave) = mask.data();
        let cell = width / side as f32;
        let point = |i: usize| {
            [
                origin[0] + (i % side) as f32 * cell + 0.5 * cell,
                origin[1] + (i / side) as f32 * cell + 0.5 * cell,
            ]
        };
        let raw_height = height.controls_at(origin, width, side);
        let height_at =
            |i| raw_height.map_or_else(|| height.height_level(point(i), 0), |raw| raw[i]);
        let rock = |i: usize| cave[i] >= 0.5;
        let (wall_distance, openings) = distance(side, |i| !rock(i));
        let (mut chamber, _) = distance(side, rock);
        for radius in &mut chamber {
            *radius = radius.min(420.0 / cell);
        }
        for backwards in [false, true, false, true] {
            sweep(side, backwards, |i, j, step| {
                chamber[i] = chamber[i].max(chamber[j] - 0.5 * step);
            });
        }
        let floor_and_clearance: Vec<_> = (0..side * side)
            .map(|i| {
                let floor = height_at(if openings[i] == usize::MAX {
                    i
                } else {
                    openings[i]
                });
                let radius = chamber[i] * cell;
                let hall = smooth(180.0, 420.0, radius);
                let rise = clearance * (0.4 + 1.6 * smooth(0.0, 400.0, radius) + 5.0 * hall);
                (floor, rise.max((3.0 * radius).min(2.2 * clearance)))
            })
            .collect();
        let mut roof: Vec<_> = floor_and_clearance
            .iter()
            .map(|(floor, local)| floor + local)
            .collect();
        // The nearest-opening floors meet in seams inside the rock. Smooth only the rock side.
        let mut next = roof.clone();
        for _ in 0..3 {
            for i in 0..roof.len() {
                if rock(i) {
                    let (x, y) = (i % side, i / side);
                    let (mut sum, mut count) = (0.0, 0.0);
                    for row in y.saturating_sub(1)..=(y + 1).min(side - 1) {
                        for col in x.saturating_sub(1)..=(x + 1).min(side - 1) {
                            sum += roof[row * side + col];
                            count += 1.0;
                        }
                    }
                    let (floor, local) = floor_and_clearance[i];
                    next[i] = (sum / count).max(floor + 0.9 * local);
                }
            }
            std::mem::swap(&mut roof, &mut next);
        }
        let section = roof
            .into_iter()
            .enumerate()
            .map(|(i, top)| {
                let base = height_at(i);
                let wall = smooth(1.0, 2.5, wall_distance[i]);
                mix(base.min(top), top, wall)
            })
            .collect();
        Self {
            origin,
            width,
            side,
            section,
        }
    }

    fn sample(&self, world: Point) -> f32 {
        ScalarGrid::new(self.origin, self.width, self.side, &self.section).sample(world)
    }

    pub(super) fn dependencies(&self, digest: &mut Digest, tile: Tile) {
        Footprint::tile(tile)
            .expand(2.0 * self.width / self.side as f32)
            .grid(
                digest,
                self.origin,
                self.width,
                self.side,
                &self.section,
                |d, v| d.f32(*v),
            );
    }
}

fn offset(world: Point, delta: Point, scale: f32) -> Point {
    from_fn(|i| world[i] + scale * delta[i])
}

fn hash(point: Point) -> f32 {
    let [x, y] = point.map(|p| p.floor() as i32 as u32);
    let h = x.wrapping_mul(374_761_393) ^ y.wrapping_mul(668_265_263) ^ 2_654_435_769;
    let h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
    (h ^ (h >> 16)) as f32 / 4_294_967_296.0
}

fn noise(point: Point) -> f32 {
    let base = point.map(f32::floor);
    let [u, v] = from_fn(|i| {
        let t = point[i] - base[i];
        t * t * (3.0 - 2.0 * t)
    });
    let row = |y| {
        mix(
            hash([base[0], base[1] + y]),
            hash([base[0] + 1.0, base[1] + y]),
            u,
        )
    };
    mix(row(0.0), row(1.0), v)
}

pub(super) fn fbm(world: Point, mut wavelength: f32, footprint: f32) -> f32 {
    let (mut sum, mut amplitude) = (0.0, 0.5);
    for octave in 0..4 {
        let keep = (0.5 * wavelength / footprint - 1.0).clamp(0.0, 1.0);
        if keep == 0.0 {
            break;
        }
        let point = offset(world.map(|p| p / wavelength), [17.31, 9.17], octave as f32);
        sum += amplitude * keep * (noise(point) - 0.5);
        wavelength *= 0.5;
        amplitude *= 0.55;
    }
    sum / 1.009_437_5
}

fn directional(normal: Color) -> f32 {
    dot3(normal, [-0.583_371, -0.477_303_5, 0.657_618_2]).max(0.0)
}

fn light([dx, dy]: Point) -> f32 {
    0.3 + 0.95 * directional(unit([-3.0 * dx, -3.0 * dy, 1.0]))
}

fn floor_detail(world: Point, fp: f32, wet: f32) -> Point {
    if fp >= 9.2 {
        return [0.0; 2];
    }
    let (cell, local) = lattice(world, 2.5, [0.0; 2]);
    let die = hash(offset(cell, [5.0, 77.0], 1.0));
    let radius = 0.15 + 0.35 * die;
    let centre = jitter(cell, [[9.0, 1.0], [2.0, 13.0]], 0.7, 0.15);
    let mut shade = if die >= 0.82 {
        0.3 * (1.0
            - smooth(
                radius * 0.6,
                radius,
                length(offset(local, centre, -1.0)) * 2.5,
            ))
            * (radius * 3.0 / fp - 0.6).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let cluster = smooth(
        0.0,
        0.25,
        fbm(offset(world, [311.0, -57.0], 1.0), 160.0, fp),
    ) * (1.0 - wet);
    let (cell, local) = lattice(world, 9.0, [0.0; 2]);
    let die = hash(offset(cell, [71.0, 19.0], 1.0));
    if die >= 0.55 * cluster {
        return [shade, 0.0];
    }
    let centre = jitter(cell, [[3.0, 57.0], [41.0, 8.0]], 0.6, 0.2);
    let radius = 0.6 + 1.6 * hash(offset(cell, [88.0, 4.0], 1.0));
    let d = offset(local, centre, -1.0).map(|v| v * 9.0);
    let r = length(d);
    let resolved = (radius * 2.5 / fp - 0.6).clamp(0.0, 1.0);
    let cone = 1.0 - smooth(radius * 0.7, radius, r);
    let lit = (0.5 + 0.5 * dot(d, [-0.774, -0.633]) / r.max(0.0001)).clamp(0.0, 1.0);
    let shadow =
        (1.0 - smooth(
            radius * 0.6,
            radius * 1.3,
            length(offset(d, [0.55, 0.45], radius * -1.2)),
        )) * (1.0 - cone);
    shade += resolved * (0.55 * shadow + 0.25 * cone);
    [
        shade,
        resolved * 0.9 * cone * lit * (1.0 - r / radius).max(0.0),
    ]
}

fn lattice(world: Point, spacing: f32, phase: Point) -> (Point, Point) {
    let p: Point = from_fn(|i| world[i] / spacing + phase[i]);
    let cell = p.map(f32::floor);
    (cell, offset(p, cell, -1.0))
}

fn jitter(cell: Point, salts: [Point; 2], scale: f32, margin: f32) -> Point {
    salts.map(|salt| margin + scale * hash(offset(cell, salt, 1.0)))
}

#[derive(Default)]
struct Cap {
    color: Color,
    cover: f32,
    shadow: f32,
}

fn mushroom(
    world: Point,
    fp: f32,
    spacing: f32,
    phase: Point,
    density: f32,
    rooted: &impl Fn(Point) -> bool,
) -> Cap {
    let (cell, local) = lattice(world, spacing, phase);
    let h = hash(offset(offset(cell, [17.0, 233.0], 1.0), phase, 1.0));
    if hash(offset(cell, [401.0, 77.0], 1.0)) > (0.2 * density).min(1.0) {
        return Cap::default();
    }
    let centre = jitter(cell, [[5.0, 71.0], [61.0, 2.0]], 0.56, 0.22);
    let anchor = from_fn(|i| (cell[i] + centre[i] - phase[i]) * spacing);
    let grove = smooth(
        0.04,
        0.2,
        fbm(offset(anchor, [-517.0, 233.0], 1.0), 520.0, 1.0)
            + 0.2
                * smooth(
                    0.05,
                    0.25,
                    fbm(offset(anchor, [191.0, 23.0], 1.0), 240.0, 1.0) - 0.1,
                )
            - 0.1,
    );
    let radius = (0.95
        * centre
            .into_iter()
            .map(|v| v.min(1.0 - v))
            .fold(1.0, f32::min))
    .min(0.16 + 0.2 * hash(offset(cell, [23.0, 9.0], 1.0)))
        * spacing;
    let resolved = (radius * 2.0 / fp - 0.5).clamp(0.0, 1.0);
    if h > 0.7 * grove || resolved == 0.0 || !rooted(anchor) {
        return Cap::default();
    }
    let d = offset(local, centre, -1.0).map(|v| v / radius * spacing);
    let shadow = if length(d) >= 1.0 {
        resolved * (1.0 - smooth(0.75, 1.15, length(offset(d, [0.5, 0.42], -0.55))))
    } else {
        0.0
    };
    let (sin, cos) = (std::f32::consts::TAU * hash(offset(cell, [9.0, 4.0], 1.0))).sin_cos();
    let r = length([
        (dot(d, [cos, sin]) - 0.10) / 0.87,
        dot(d, [-sin, cos]) / 0.76,
    ]);
    if r >= 1.0 {
        return Cap {
            shadow,
            ..Cap::default()
        };
    }
    let die = hash(offset(cell, [88.0, 13.0], 1.0));
    let pigment = if die < 0.45 {
        [0.36, 0.255, 0.365]
    } else if die < 0.8 {
        [0.4, 0.28, 0.19]
    } else {
        [0.235, 0.345, 0.32]
    };
    let cap = pigment.map(|v| v * (0.8 + 0.4 * hash(offset(cell, [1.0, 301.0], 1.0))));
    let lip = mix_color(cap, [0.62, 0.55, 0.44], 0.48);
    let normal = unit([1.3 * d[0], 1.3 * d[1], (1.0 - r * r).sqrt()]);
    let lit = 0.3 + 0.85 * directional(normal);
    let mut color = mix_color(cap, lip, smooth(0.83, 0.97, r)).map(|v| v * lit);
    if die >= 0.55 {
        let spot: Point = from_fn(|i| d[i] * 3.2 + [die * 9.0, h * 7.0][i]);
        if hash(offset(spot, [3.0; 2], 1.0)) >= 0.72 {
            let spot = 1.0 - smooth(0.18, 0.32, length(spot.map(|v| v - v.floor() - 0.5)));
            color = mix_color(
                color,
                [0.62, 0.58, 0.52].map(|v| v * lit),
                0.28 * spot * resolved,
            );
        }
    }
    if hash(offset(cell, [7.0; 2], 1.0)) >= 0.66 {
        color = from_fn(|i| color[i] + [0.08, 0.19, 0.17][i] * smooth(0.84, 0.98, r));
    }
    Cap {
        color,
        cover: (1.0 - smooth(1.0 - fp / radius, 1.0, r)) * resolved,
        shadow,
    }
}

fn floor(
    world: Point,
    fp: f32,
    gradient: Point,
    wet: f32,
    ao: f32,
    density: f32,
    rooted: impl Fn(Point) -> bool,
) -> (Color, f32) {
    let mineral = fbm(world, 900.0, fp);
    let grain = fbm(offset(world.map(|v| v * 1.7), [31.0, 5.0], 1.0), 60.0, fp);
    let fine = fbm(offset(world, [73.0, 41.0], 1.0), 6.0, fp);
    let rocky = smooth(0.12, 0.45, length(gradient) + 0.15 * grain);
    let base = mix_color(
        [0.27, 0.24, 0.20],
        [0.33, 0.32, 0.31],
        smooth(-0.15, 0.20, mineral),
    );
    let base =
        mix_color(base, [0.17, 0.17, 0.18], rocky).map(|v| v * (1.0 + 0.35 * grain + 0.25 * fine));
    let base = mix_color(
        base,
        [0.24, 0.17, 0.12],
        0.35 * smooth(0.18, 0.3, mineral) * (1.0 - rocky),
    );
    let damp = mix_color(base, tint(base, [0.55, 0.62, 0.66]), wet);
    let moss = smooth(
        0.05,
        0.25,
        fbm(offset(world, [191.0, 23.0], 1.0), 240.0, fp) + 0.25 * wet - 0.1,
    ) * (1.0 - rocky);
    let color = mix_color(
        damp,
        [0.15, 0.24, 0.20].map(|v| v * (1.0 + 0.5 * fine)),
        0.7 * moss,
    );
    let [shade, lit] = floor_detail(world, fp, wet);
    let light = light(gradient) * (1.0 - 0.62 * ao);
    let color: Color =
        from_fn(|i| (color[i] * (1.0 - shade) + [0.30, 0.29, 0.27][i] * lit) * light);
    let grove = smooth(
        -0.02,
        0.2,
        fbm(offset(world, [-517.0, 233.0], 1.0), 520.0, fp) + 0.2 * moss - 0.1,
    );
    if grove == 0.0 || density == 0.0 {
        return (color, 0.0);
    }
    let (a, b) = if fp < 20.0 {
        (
            mushroom(world, fp, 31.0, [0.0; 2], density, &rooted),
            mushroom(world, fp, 19.0, [0.37, 0.61], density, &rooted),
        )
    } else {
        (Cap::default(), Cap::default())
    };
    let shadow = a.shadow.max(b.shadow);
    let cap = if a.cover > 0.0 { a } else { b };
    let haze = (0.16 * density * grove * (1.0 - (14.0 / fp - 0.5).clamp(0.0, 1.0))).min(1.0);
    let cap_color =
        mix_color([0.19, 0.14, 0.17], cap.color, cap.cover).map(|v| v * (1.0 - 0.45 * ao));
    (
        mix_color(
            color.map(|v| v * (1.0 - 0.55 * shadow)),
            cap_color,
            cap.cover.max(haze),
        ),
        cap.cover,
    )
}

fn rock(world: Point, fp: f32, gradient: Point, rim: f32) -> Color {
    let tint = fbm(offset(world, [401.0, 13.0], 1.0), 180.0, fp)
        + 0.6 * fbm(offset(world.map(|v| v * 1.3), [17.0, 88.0], 1.0), 25.0, fp);
    let mut shade = (1.0 + 0.6 * tint) * (0.25 + 0.9 * light(gradient));
    let mut crack = 0.0_f32;
    for (i, (period, sharpness, strength)) in
        [(140.0, 0.955, 1.0), (38.0, 0.965, 1.0), (10.0, 0.975, 0.7)]
            .into_iter()
            .enumerate()
    {
        let keep = (period / fp * 0.35 - 1.0).clamp(0.0, 1.0);
        if keep == 0.0 {
            break;
        }
        let p = offset(world.map(|v| v / period), [41.7, 13.3], i as f32);
        let warp = [3.1, -8.4].map(|shift| noise(p.map(|v| v * 1.7 + shift)));
        let ridged = 1.0 - (2.0 * noise(offset(p, warp, 0.35)) - 1.0).abs();
        crack = crack.max(keep * strength * smooth(sharpness - 0.06, sharpness, ridged));
    }
    shade *= 1.0
        + 0.55 * fbm(offset(world, [5.0, 61.0], 1.0), 4.0, fp)
        + 0.3 * fbm(offset(world, [29.0, 3.0], 1.0), 1.2, fp);
    let facet = (26.0 / fp * 0.25 - 0.5).clamp(0.0, 1.0);
    if facet > 0.0 {
        let step = fp.max(0.8);
        let centre = offset(world, [71.0, -13.0], 1.0);
        let h = |q| fbm(q, 26.0, fp) + 0.5 * fbm(offset(q, [9.0, 4.0], 1.0), 8.0, fp);
        let [dx, dy] = [[1.0, 0.0], [0.0, 1.0]].map(|dir| {
            (h(offset(centre, dir, step)) - h(offset(centre, dir, -step))) / (2.0 * step)
        });
        shade *= mix(
            1.0,
            0.45 + 1.1 * directional(unit([-14.0 * dx, -14.0 * dy, 1.0])),
            facet,
        );
    }
    shade *= 1.0 - 0.6 * crack;
    let slope = length(gradient);
    let columns = (3.4 / fp * 0.25 - 0.6).clamp(0.0, 1.0) * (1.0 - smooth(0.06, 0.25, slope));
    if columns > 0.0 {
        let cell = 4.5 * (0.7 + 0.6 * noise(offset(world.map(|v| v / 37.0), [13.0, 7.0], 1.0)));
        let (base, local) = lattice(world, cell, [0.0; 2]);
        let (mut first, mut second, mut winner) = (9.0, 9.0, base);
        for y in -1..=1 {
            for x in -1..=1 {
                let delta = [x as f32, y as f32];
                let candidate = offset(base, delta, 1.0);
                let centre = jitter(candidate, [[3.0, 17.0], [29.0, 5.0]], 0.85, 0.075);
                let d = length(offset(offset(delta, centre, 1.0), local, -1.0));
                if d < first {
                    (first, second, winner) = (d, first, candidate);
                } else if d < second {
                    second = d;
                }
            }
        }
        let joint = 1.0 - smooth(0.04, 0.12 + 1.2 * fp, (second - first) * 0.5 * cell);
        let [dx, dy] = jitter(winner, [[41.0, 3.0], [7.0, 59.0]], 0.4, -0.2);
        let top = (0.9 + 0.2 * hash(offset(winner, [11.0, 47.0], 1.0)))
            * (0.88 + 0.24 * directional(unit([dx, dy, 1.0])));
        shade *= mix(1.0, top * (1.0 - 0.2 * joint), columns);
    }
    shade *= 1.0 - 0.45 * smooth(0.35, 1.4, slope);
    from_fn(|i| [0.052, 0.056, 0.066][i] * shade + [0.15, 0.16, 0.17][i] * rim)
}

fn wall(mask: &ScalarGrid<'_>, cell: f32, world: Point, fp: f32) -> [f32; 3] {
    let raw = mask.sample(world);
    let edge = (0.376 * fp / cell).max(0.001);
    let rock = ((raw - 0.5) / edge + 0.5).clamp(0.0, 1.0);
    let ledge = (0.375 * 6.0 / cell).clamp(0.02, 0.45);
    let rim = smooth(0.5, 0.5 + ledge * 0.35, raw)
        * (1.0 - smooth(0.5 + ledge * 0.35, 0.5 + ledge, raw))
        * (cell / fp * 0.25).min(1.0);
    let mut occlusion = 0.0;
    if rock < 1.0 {
        for [x, y] in AXES {
            occlusion += 0.1875 * mask.sample(offset(world, [x, y], 1.5 * cell));
            occlusion += 0.0875
                * mask.sample(offset(
                    world,
                    [x - y, x + y],
                    std::f32::consts::FRAC_1_SQRT_2 * 4.0 * cell,
                ));
        }
    }
    [rock, rim, occlusion.min(1.0) * (1.0 - rock)]
}

#[allow(clippy::too_many_arguments)]
pub(super) fn render(
    land: &LandInputs<'_>,
    mask: &ScalarGrid<'_>,
    vault: &Vault,
    settings: CavernRecipe,
    painted: bool,
    water: &WaterMaterial<'_>,
    tile: Tile,
    encoding: HeightEncoding,
    planes: [&mut [u8]; 3],
    parallel: bool,
    cancelled: impl Fn() -> bool + Sync,
) -> Result<(), MaterialError> {
    let height = land.height;
    let (_, width, side, _) = mask.data();
    let cell = width / side as f32;
    let fp = tile.metres_per_pixel;
    let lod = height.lod(fp);
    let wet_at = |world| {
        land.water_at(world).max(
            water
                .rivers()
                .map_or(0.0, |river| river.coverage(world, fp)),
        )
    };
    let shade = (1.0 - 0.65 * settings.darkness) / (1.0 - 0.65 * 0.45);
    let paper = |color: Color| {
        let luma = (dot3(color, [0.3, 0.55, 0.15]) * 2.6).clamp(0.0, 1.0);
        mix_color([0.17, 0.13, 0.10], [0.66, 0.58, 0.44], luma)
    };
    write_rows(
        planes,
        tile,
        encoding,
        parallel,
        cancelled,
        |world, _: &mut ()| {
            if !height.contains(world) {
                return MaterialSample::default();
            }
            let surface = height.filtered(world, lod);
            let gradient = surface.gradient;
            let [mass, rim, ao] = wall(mask, cell, world, fp);
            let wet = if mass < 1.0 {
                let reach = (30.0 / fp).clamp(2.0, 24.0) * fp;
                let lake_shore = AXES
                    .into_iter()
                    .map(|d| land.water_at(offset(world, d, reach)))
                    .sum::<f32>();
                (lake_shore * 0.4).max(0.65 * wet_at(world)).min(1.0)
            } else {
                0.0
            };
            let clearance = |p| {
                land.forest
                    .map_or(1.0, |f| f.occupation(p).cave_clearance(fp))
            };
            let rooted = |p| {
                mask.sample(p) < 0.5
                    && clearance(p) > 0.5
                    && land.water_at(p) < 0.05
                    && water.rivers().is_none_or(|rivers| rivers.root_is_dry(p))
            };
            let (floor, cap) = if mass < 1.0 {
                floor(
                    world,
                    fp,
                    gradient,
                    wet,
                    ao,
                    settings.fungi * clearance(world),
                    rooted,
                )
            } else {
                ([0.0; 3], 0.0)
            };
            let material = MaterialSample {
                albedo: floor.map(|v| v * shade),
                height: if mass > 0.0 {
                    mix(surface.height, vault.sample(world), mass)
                } else {
                    surface.height
                },
                normal: unit([-gradient[0], -gradient[1], 1.0]),
                roughness: 0.93,
                ..Default::default()
            };
            let mut sample = if mass < 1.0 {
                water::apply(
                    water,
                    LandSite {
                        world,
                        inside: true,
                        footprint: fp,
                        height: surface.height,
                        gradient,
                        water_coverage: wet_at(world),
                        resolved_crown: Some(cap),
                        ..Default::default()
                    },
                    material,
                )
            } else {
                material
            };
            let floor = if painted {
                paper(sample.albedo)
            } else {
                sample.albedo
            };
            let stone = if mass > 0.0 {
                let stone = rock(world, fp, gradient, rim).map(|v| v * shade);
                if painted {
                    tint(paper(stone), [0.42, 0.38, 0.36])
                } else {
                    stone
                }
            } else {
                floor
            };
            sample.albedo = mix_color(floor, stone, mass);
            sample.height = material.height;
            sample.liquid *= 1.0 - mass;
            sample
        },
    )
}

#[cfg(test)]
mod tests {
    use super::super::{MaterialRecipe, MaterialSourceBuilder, TileRequest};
    use super::*;
    use serde_json::{Value, json};

    #[test]
    fn section_roof_and_cave_color_are_stable_across_seasons_and_threads() {
        let mut builder = MaterialSourceBuilder::new(0.0, 0.0, 600.0, 12, vec![15.0; 144]).unwrap();
        let recipe: Value = serde_json::from_str(include_str!("contract_fixture.json")).unwrap();
        let mut recipe = recipe["physical"].clone();
        recipe["terrain"] = json!({"kind": "cavern", "roof": 40.0, "darkness": 0.45, "fungi": 1.0});
        let recipe_at = |date, cold| -> MaterialRecipe {
            let mut value = recipe.clone();
            value["climate"]["date"] = json!(date);
            value["water"]["coldOffset"] = json!(cold);
            serde_json::from_value(value).unwrap()
        };
        let encoding = HeightEncoding {
            min: 0.0,
            span: 300.0,
        };
        assert!(matches!(
            builder
                .clone()
                .register(1, None)
                .unwrap()
                .configure(recipe_at(0.5, 0.0), encoding),
            Err(MaterialError::InvalidSource),
        ));
        let mask: Vec<_> = (0..144).map(|i| if i % 12 < 6 { 0 } else { 255 }).collect();
        builder
            .set_byte_raster("cave", 0.0, 0.0, 600.0, 12, mask)
            .unwrap();
        let source = builder.register(1, None).unwrap();
        let summer = source.configure(recipe_at(0.5, 0.0), encoding).unwrap();
        let winter = source.configure(recipe_at(0.0, -20.0), encoding).unwrap();
        assert_eq!(summer.material_identity(), winter.material_identity());
        let request = TileRequest {
            source_handle: 1,
            material_identity: summer.material_identity(),
            request_id: 1,
            level: 1,
            signed_pixel_origin: [15, 20],
            interior_size: 42,
            gutter: 3,
            metres_per_texel: 10.0,
        };
        let a = summer.bake_tile(request, &[], false, || false).unwrap();
        let b = winter.bake_tile(request, &[], true, || false).unwrap();
        assert_eq!(a.bytes, b.bytes);
        let side = usize::from(request.interior_size + 2 * request.gutter);
        let stride = side * side * 4;
        let height_code = |x| {
            let i = stride + (20 * side + x) * 4;
            u16::from_be_bytes([a.bytes[i + 2], a.bytes[i + 3]])
        };
        assert!(height_code(41_usize) > height_code(8_usize) + 2_000);
        assert!(a.bytes[(20 * side + 41) * 4] < a.bytes[(20 * side + 8) * 4]);
        assert!(
            a.bytes[2 * stride..]
                .chunks_exact(4)
                .all(|p| p[1] == 0 && p[2] == 0)
        );
    }
}
