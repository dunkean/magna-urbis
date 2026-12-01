//! Physical land, from climate and substrate to occupation and canopy.
use super::climate::{ClimateZone, Season};
#[cfg(test)]
use super::dot3;
use super::forest::{CrownCache, ForestField, ForestMaterial, ForestTile};
use super::occupation;
use super::raster::{ScalarGrid, ShoreRing};
use super::relief::{HeightPyramid, Surface};
use super::snow::{perennial_snow, snow_cover, snow_distribution};
use super::variants::{
    Appearance, DiagnosticSample, ForestAppearance, LandClassCover, LandContext, PaperContext,
};
use super::water::RiverTile;
use super::{Color, MaterialSample, Point, Tile, dot, length, mix, mix_color, smooth, tint, unit};
use crate::forest::forest_hash;
use std::array::from_fn;

pub(super) fn quintic(t: f32) -> f32 {
    t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
}

// This hash and the footprint fade are the shader's filtered shore detail.
// The existing shore_detail::offset evaluates the unfiltered mesh version.
fn shore_noise([x, y]: Point, seed: u32) -> f32 {
    let (ix, iy) = (x.floor(), y.floor());
    let (fx, fy) = (x - ix, y - iy);
    let corner = |dx: u32, dy: u32| {
        let mut h = (ix as i32 as u32)
            .wrapping_add(dx)
            .wrapping_mul(374_761_393)
            ^ (iy as i32 as u32)
                .wrapping_add(dy)
                .wrapping_mul(668_265_263)
            ^ seed;
        h = (h ^ (h >> 13)).wrapping_mul(1_274_126_177);
        h ^= h >> 16;
        let angle = h as f32 / 4_294_967_296.0 * std::f32::consts::TAU;
        let (sin, cos) = angle.sin_cos();
        cos * (fx - dx as f32) + sin * (fy - dy as f32)
    };
    let [a, b, c, d] = [corner(0, 0), corner(1, 0), corner(0, 1), corner(1, 1)];
    let (u, v) = (quintic(fx), quintic(fy));
    (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 1.4
}

fn coast_offset(world: Point, height: f32, slope: f32, cell: f32, fp: f32) -> f32 {
    let reach = slope * cell * 1.5;
    if height.abs() >= reach || fp >= 2.0 * cell {
        return 0.0;
    }
    let rough = (0.15
        + 0.6 * smooth(0.03, 0.22, slope)
        + 0.45 * shore_noise(world.map(|p| p / (cell * 40.0)), 104_729))
    .clamp(0.08, 1.0);
    let [x, y] = world;
    let mut sum = 0.0;
    for (i, (wave, amplitude, angle)) in [
        (4.0, 0.34, 0.3_f32),
        (2.0, 0.20, 1.1),
        (1.0, 0.12, 2.2),
        (0.5, 0.07, 0.7),
    ]
    .into_iter()
    .enumerate()
    {
        let wavelength = wave * cell;
        let weight = (wavelength / fp * 0.5 - 1.0).clamp(0.0, 1.0);
        if weight == 0.0 {
            break;
        }
        let (s, c) = angle.sin_cos();
        let q = [(x * c - y * s) / wavelength, (x * s + y * c) / wavelength];
        sum += amplitude * weight * shore_noise(q, 7919 * (i as u32 + 1));
    }
    reach / 1.5 * rough * sum * smooth(0.0, 1.0, 1.0 - height.abs() / reach)
}

fn gradient(hash: u32) -> Color {
    [hash & 1023, (hash >> 10) & 1023, (hash >> 20) & 1023].map(|n| n as f32 / 511.5 - 1.0)
}

// surfaceNoise is evaluated in f32, including the shifted 3D regional field.
pub(super) fn noise(point: [f32; 3], salt: u32) -> f32 {
    let floor = point.map(f32::floor);
    let [x, y, z] = floor.map(|f| f as i32);
    let [fx, fy, fz] = from_fn(|i| point[i] - floor[i]);
    let [ux, uy, uz] = [quintic(fx), quintic(fy), quintic(fz)];
    let corner = |dx: i32, dy: i32, dz: i32| {
        let [gx, gy, gz] = gradient(forest_hash(
            x.wrapping_add(dx),
            y.wrapping_add(dy),
            z.wrapping_add(dz),
            salt,
        ));
        gx * (fx - dx as f32) + gy * (fy - dy as f32) + gz * (fz - dz as f32)
    };
    let plane = |dz| {
        let [a, b, c, d] = [
            corner(0, 0, dz),
            corner(1, 0, dz),
            corner(0, 1, dz),
            corner(1, 1, dz),
        ];
        let (lo, hi) = (a + (b - a) * ux, c + (d - c) * ux);
        lo + (hi - lo) * uy
    };
    let lower = plane(0);
    if uz == 0.0 {
        lower * 5.25
    } else {
        (lower + (plane(1) - lower) * uz) * 5.25
    }
}

// surfacePlane evaluates the same lattice with the shader's bilinear expression.
fn plane_noise([x, y]: Point, salt: u32) -> [f32; 3] {
    let (ix, iy) = (x.floor(), y.floor());
    let frac = [x - ix, y - iy];
    let g: [Point; 4] = from_fn(|i| {
        let [gx, gy, _] = gradient(forest_hash(
            (ix as i32).wrapping_add((i & 1) as i32),
            (iy as i32).wrapping_add((i >> 1) as i32),
            0,
            salt,
        ));
        [gx, gy]
    });
    let [a, b, d, e] =
        from_fn(|i| dot(g[i], [frac[0] - (i & 1) as f32, frac[1] - (i >> 1) as f32]));
    let [u, v] = frac.map(quintic);
    let [du, dv] = frac.map(|f| 30.0 * f * f * (f * (f - 2.0) + 1.0));
    let k = a - b - d + e;
    let [gx, gy] = from_fn(|i| {
        g[0][i]
            + (g[1][i] - g[0][i]) * u
            + (g[2][i] - g[0][i]) * v
            + (g[0][i] - g[1][i] - g[2][i] + g[3][i]) * u * v
    });
    [
        a + (b - a) * u + (d - a) * v + k * u * v,
        gx + du * (b - a + k * v),
        gy + dv * (d - a + k * u),
    ]
    .map(|value| value * 5.25)
}

#[derive(Clone, Copy)]
struct Pattern {
    value: f32,
    variance: f32,
}

impl Pattern {
    fn tone(self) -> f32 {
        self.value * self.variance.sqrt()
    }

    fn cover(self, fraction: f32, sharpness: f32) -> f32 {
        let c = fraction.clamp(0.0, 1.0);
        let v = self.value / (1.0 + self.value * self.value).sqrt() * self.variance.sqrt();
        c + sharpness.clamp(0.0, 1.0) * c * (1.0 - c) * v
    }
}

fn fbm(point: [f32; 3], mut scale: f32, octaves: u32, fp: f32, salt: u32) -> Pattern {
    let (mut value, mut kept, mut total, mut a) = (0.0, 0.0, 0.0, 1.0);
    for i in 0..octaves {
        total += a * a;
        if fp < scale * 0.25 {
            let fade = 1.0 - smooth(scale * 0.125, scale * 0.25, fp);
            value += a * fade * noise(point.map(|p| p / scale), salt.wrapping_add(i * 0x9e37));
            kept += a * fade * a * fade;
        }
        a *= 0.5;
        scale *= 0.5;
    }
    if kept > 0.0 {
        value /= kept.sqrt();
    }
    Pattern {
        value,
        variance: kept / total,
    }
}

fn bed(z: f32, salt: u32) -> f32 {
    let floor = z.floor();
    let i = floor as i32;
    let a = (forest_hash(i, 0, 0, salt) & 1023) as f32;
    let b = (forest_hash(i.wrapping_add(1), 0, 0, salt) & 1023) as f32;
    (a + (b - a) * smooth(0.3, 0.7, z - floor)) / 1023.0 - 0.5
}

fn chute(world: Point, fall: Point, across: f32, along: f32, salt: u32) -> [f32; 3] {
    let turn = fall[1].atan2(fall[0]) * 5.092_958_2 + 16.0;
    let sector = turn.floor();
    let w = smooth(0.0, 1.0, turn - sector);
    let oriented = |i| {
        let j = (sector as u32 + i) & 15;
        let (sin, cos) = (j as f32 * 0.196_349_54).sin_cos();
        let side = [-sin, cos];
        let dir = [cos, sin];
        let point = [dot(world, side) / across, dot(world, dir) / along];
        let [v, dx, dy] = plane_noise(point, salt.wrapping_add(j * 0x9e37));
        [
            v,
            side[0] * dx / across + dir[0] * dy / along,
            side[1] * dx / across + dir[1] * dy / along,
        ]
    };
    let (a, b) = (oriented(0_u32), oriented(1_u32));
    let unit = (1.0 - 2.0 * w * (1.0 - w)).sqrt().recip();
    from_fn(|i| mix(a[i], b[i], w) * unit)
}

#[derive(Clone, Copy)]
pub(super) struct Site {
    pub(super) world: Point,
    pub(super) surface: Surface,
    pub(super) tpi: f32,
    pub(super) footprint: f32,
    pub(super) shore: f32,
    pub(super) openness: f32,
}

struct Geology {
    tone: Color,
    rise: f32,
    bedded: f32,
}

fn lithology(
    site: &Site,
    grade: f32,
    regional: Point,
    grove: f32,
    crag: f32,
    salt: u32,
) -> Geology {
    let Site {
        world,
        surface,
        footprint: fp,
        ..
    } = *site;
    let h = surface.height.max(0.0);
    let band = |scale: f32, seed, lo, hi| {
        plane_noise(world.map(|v| v / scale), salt.wrapping_add(seed))[0]
            * (1.0 - smooth(lo, hi, fp))
    };
    let a = 0.9 * band(9000.0, 21, 1080.0, 2700.0)
        + 0.75 * grove
        + 0.3 * crag
        + 0.35 * regional[0]
        + 0.7 * smooth(300.0, 1800.0, h);
    let b = 0.8 * band(6100.0, 22, 730.0, 1830.0)
        + 0.7 * band(1900.0, 23, 230.0, 570.0)
        + 0.3 * crag
        + 0.35 * regional[1];
    let (sin, cos) = (((salt & 1023) as f32) * 0.00613592).sin_cos();
    let tilt = dot(world, [cos, sin]);
    let rise = h + 0.03 * tilt + 70.0 * grove + 14.0 * crag;
    let contact = 1.0 - smooth(0.125, 0.25, fp * (grade + 0.2) / 460.0);
    let wide = 1.1 - 0.8 * contact;
    let bands = smooth(
        -wide,
        wide,
        b + 2.2
            * contact
            * bed(
                rise / 460.0 + 0.9 * bed(rise / 270.0, salt.wrapping_add(35)),
                salt.wrapping_add(36),
            ),
    );
    let crystal = smooth(-0.3, 0.3, a);
    let sedimentary = mix_color([0.76, 0.72, 0.62], [0.68, 0.49, 0.31], bands);
    let crystalline = mix_color(
        [0.62, 0.54, 0.52],
        [0.37, 0.41, 0.46],
        smooth(-0.35, 0.35, b - 0.6 * a),
    );
    let tone = mix_color(
        mix_color(sedimentary, crystalline, crystal),
        [0.21, 0.21, 0.22],
        smooth(1.05, 1.4, 0.7 * (b - a)),
    );
    Geology {
        tone,
        rise: rise + 0.06 * tilt + 34.0 * crag,
        bedded: 1.0 - crystal,
    }
}

struct Substrate {
    open: Color,
    closed: Color,
    woods: f32,
    sediment: Color,
    beach: f32,
    flats: f32,
    herb_tone: Color,
    rise: f32,
    streak_weight: f32,
    facet_weight: f32,
    strata_weight: f32,
    rock_slope: Point,
    rock_cavity: f32,
}

fn substrate(site: Site, temperature: f32, rainfall: f32, seed: u32) -> Substrate {
    let Site {
        world: [x, y],
        surface,
        tpi,
        footprint: fp,
        shore,
        openness,
    } = site;
    let regional = fbm([x, y, 0.0], 64_000.0, 4, fp, seed.wrapping_add(1));
    let regional2 = fbm(
        [x + 5101.0, y - 2297.0, 3313.0],
        48_000.0,
        4,
        fp,
        seed.wrapping_add(2),
    );
    let grove = fbm([x, y, 0.0], 4800.0, 4, fp, seed.wrapping_add(3));
    let crag = fbm([x, y, 0.0], 700.0, 4, fp, seed.wrapping_add(4));
    let fine = fbm([x, y, 0.0], 240.0, 4, fp, seed.wrapping_add(5));
    let province = fbm([x, y, 0.0], 900_000.0, 3, fp, seed.wrapping_add(6));
    let reach = fbm([x, y, 0.0], 20_000.0, 3, fp, seed.wrapping_add(7));
    let (m1, m2, pv) = (regional.tone(), regional2.tone(), province.tone());
    let (grove_tone, crag_tone, fine_tone) = (grove.tone(), crag.tone(), fine.tone());

    // earthMaterial supplies equal seasonal rainfall and summer phase to the
    // retained substrate. Render v2 adds its own season to this mean.
    let h = surface.height.max(0.0);
    let soil_aridity = 1.0
        - smooth(
            0.35,
            1.0,
            rainfall / (20.0 * temperature + 280.0).max(120.0),
        );
    let soil = mix_color([0.34, 0.29, 0.22], [0.70, 0.50, 0.33], soil_aridity);
    let summer = (temperature + 6.0 - 0.0065 * h).clamp(-45.0, 45.0);
    let winter = (temperature - 6.0 - 0.0065 * h).clamp(-45.0, 45.0);
    let locality = 1.0 - smooth(600.0, 6000.0, fp);
    let terrain = smooth(0.015, 0.12, tpi.abs());
    let jitter = 0.8 * m2 * locality * (0.25 + 0.75 * terrain);
    let (hot, cold) = (summer.max(winter) + jitter, summer.min(winter) + jitter);
    let now = winter + (summer - winter);
    let threshold = (20.0 * (summer + winter) * 0.5 + 280.0).max(120.0);
    let wet_shift = (0.10 * m1 * locality).exp();
    let (valley, ridge) = (smooth(0.0, -0.12, tpi), smooth(0.0, 0.12, tpi));
    let humid = rainfall.max(0.0) / threshold * wet_shift;
    let humid = humid * (1.0 + 0.7 * valley * (1.0 - smooth(1.5, 3.0, humid)) - 0.18 * ridge);
    let humid_now = rainfall.max(0.0) / threshold * wet_shift * (1.0 + 0.7 * valley - 0.18 * ridge);
    let slope = length(surface.gradient);
    let grade = slope * (fp.max(30.0) / 30.0).powf(0.3);
    let arid = 1.0 - smooth(0.35, 1.0, humid);
    let tropical = smooth(13.0, 19.0, cold);
    let boreal = 1.0 - smooth(-14.0, -3.0, cold);
    let geology = lithology(&site, grade, [m1, m2], grove_tone, crag_tone, seed);
    let lith = geology.tone;
    let luma = lith[0] * 0.2126 + lith[1] * 0.7152 + lith[2] * 0.0722;
    let frost = 1.0 - smooth(2.0, 10.0, hot);
    let weathered = tint(mix_color(lith, [luma; 3], 0.25), [0.78, 0.68, 0.56])
        .map(|v| v * (1.0 - 0.22 * smooth(0.8, 2.2, humid)));
    let mut soil = mix_color(soil, weathered, 0.45);
    let sand = mix_color(
        mix_color(
            [0.80, 0.66, 0.46],
            [0.70, 0.50, 0.33],
            smooth(-0.3, 0.5, pv),
        ),
        weathered.map(|v| v * 1.25),
        0.35,
    );
    const ROCK_TAN: f32 = 0.83909965; // tan(40 degrees)
    let desert = mix_color(
        [0.55, 0.46, 0.36],
        sand,
        smooth(
            -0.4,
            0.4,
            m2 + 0.6 * grove_tone + 1.5 * 0.5 - 0.5 - 0.8 * grade / ROCK_TAN,
        ),
    );
    soil = mix_color(soil, desert, arid * 0.6);
    soil = mix_color(
        soil,
        [0.50, 0.29, 0.17],
        tropical * smooth(1.0, 2.0, humid) * 0.5,
    );
    let steppe = (1.0 - arid)
        * (1.0 - tropical)
        * (1.0 - boreal)
        * smooth(0.8, 1.2, humid)
        * (1.0 - smooth(1.6, 2.4, humid));
    soil = mix_color(soil, [0.25, 0.21, 0.16], steppe * 0.35);
    soil = mix_color(soil, tint(soil, [0.86, 0.90, 0.96]), frost * 0.6);
    soil = soil.map(|v| {
        v * (1.0 - 0.12 * valley + 0.08 * ridge)
            * (1.0 + 0.035 * m1 * locality + 0.045 * grove_tone + 0.05 * fine_tone)
    });

    let stain = mix_color(
        tint(lith, [0.70, 0.66, 0.62]),
        tint(lith, [1.1, 0.84, 0.64]),
        smooth(-0.2, 0.6, m2 + 0.5 * grove_tone),
    );
    let rock = mix_color(lith, stain, arid * 0.8);
    let rock = mix_color(
        rock,
        tint(mix_color(rock, [luma; 3], 0.55), [0.92, 0.96, 1.03]),
        frost * 0.7,
    )
    .map(|v| v * (1.0 - 0.14 * smooth(1.2, 3.0, humid)));
    let habit = 0.9 * crag_tone + 0.5 * grove_tone + 0.6 * (0.5 - geology.bedded);
    let massive = smooth(0.15, 0.75, habit);
    let shatter = smooth(0.2, 0.8, -habit);
    let strata_weight = (0.3 + 0.7 * arid)
        * (1.0 - 0.5 * frost)
        * (0.25 + 0.75 * geology.bedded)
        * (1.0 - 0.7 * massive);
    let streak_weight = mix(0.85, 1.0, frost) * (1.0 - 0.2 * arid) * (1.0 - 0.35 * massive);
    let facet_weight = mix(1.0, 0.6, frost) * (0.7 - 0.5 * massive + 0.6 * shatter);
    let bed_rate = fp * (grade + 0.3);
    let fold = bed(geology.rise / 170.0, seed.wrapping_add(26));
    let thick = bed(geology.rise / 300.0 + 0.9 * fold, seed.wrapping_add(24))
        * (1.0 - smooth(0.125, 0.25, bed_rate / 110.0));
    let thin = bed(
        geology.rise / 80.0 + 1.1 * bed(geology.rise / 47.0, seed.wrapping_add(28)),
        seed.wrapping_add(29),
    ) * (1.0 - smooth(0.125, 0.25, bed_rate / 40.0));
    let layered = (0.24 * thick
        + 0.2 * thin * (1.0 + 0.9 * fold) * (0.35 + 0.65 * smooth(-0.5, 0.5, fine_tone - 0.3)))
        * strata_weight
        * mix(0.3 + 0.5 * arid, 1.0, smooth(0.25, 0.7, grade))
        * mix(1.0, 0.55, smooth(2.5, 6.0, fp));
    let gully_keep = (1.0 - smooth(14.0, 28.0, fp))
        * smooth(ROCK_TAN * 0.3, ROCK_TAN * 0.8, grade)
        * streak_weight;
    let (gully, rock_slope, rock_cavity) = if gully_keep > 0.01 {
        let fall = if slope > 0.0001 {
            surface.gradient.map(|v| v / slope)
        } else {
            [1.0, 0.0]
        };
        let [value, gx, gy] = chute(site.world, fall, 110.0, 700.0, seed.wrapping_add(27));
        (
            0.05 * gully_keep * value,
            [gx, gy].map(|v| v * 8.8 * gully_keep),
            0.5 * gully_keep * (-value).max(0.0),
        )
    } else {
        (0.0, [0.0; 2], 0.0)
    };
    let plain = rock;
    let rock = tint(
        rock.map(|v| v * (1.0 + layered + gully + 0.07 * crag_tone)),
        [0.25, 0.0, -0.3].map(|v| 1.0 + layered * v),
    );
    let scree = smooth(0.3, 0.5, grade)
        * (1.0 - smooth(0.75, 1.05, grade))
        * (0.35 + 0.65 * valley)
        * (1.0 - 0.5 * massive);
    let rock = mix_color(rock, plain.map(|v| v * 1.06), 0.7 * scree)
        .map(|v| v * (1.0 + 0.03 * ridge - 0.03 * valley));
    soil = mix_color(
        soil,
        plain.map(|v| v * 1.06),
        0.4 * smooth(0.22, 0.42, grade) * (1.0 - smooth(0.8, 1.2, grade)),
    );
    let threshold = ROCK_TAN * (0.55 + 0.45 * smooth(0.3, 1.3, humid));
    let alpine = 1.0 - smooth(2.0, 9.0, hot);
    let exposure = smooth(threshold * 0.5, threshold * 1.3, grade)
        + 0.45 * alpine * smooth(threshold * 0.15, threshold * 0.7, grade)
        + 0.35 * ridge * smooth(0.35, 0.9, grade / ROCK_TAN)
        - 0.3 * valley;
    let outcrop = Pattern {
        value: 0.75 * crag.value + 0.25 * grove_tone,
        variance: crag.variance,
    }
    .cover(exposure, 0.35);
    let open = mix_color(soil, rock, outcrop);

    let green = smooth(0.5, 1.4, humid_now) * smooth(3.0, 12.0, now);
    let grass = mix_color([0.60, 0.53, 0.34], [0.29, 0.37, 0.16], green);
    let grass = mix_color(grass, [0.40, 0.38, 0.27], 1.0 - smooth(7.0, 14.0, hot));
    let sunward = surface.gradient[1] / slope.max(0.2) * smooth(0.03, 0.25, slope);
    let relief_tone = (0.3 * grove_tone + 0.2 * fine_tone - 0.7 * sunward + 0.7 * valley
        - 0.4 * ridge
        + 0.5 * (-30.0 * tpi).clamp(-1.0, 1.0) * (1.0 - valley) * (1.0 - ridge))
        .clamp(-1.0, 1.0);
    let herb_tone = [0.19, 0.07, 0.0].map(|v| 1.0 - relief_tone * v);
    let herbs = smooth(0.2, 0.85, humid)
        * smooth(0.0, 7.0, hot)
        * (1.0 - smooth(ROCK_TAN * 0.8, ROCK_TAN * 1.4, grade));
    let sward = if fine.variance > 0.0 { fine } else { grove };
    let open = mix_color(
        open,
        tint(grass, herb_tone),
        sward.cover(herbs * (1.0 - outcrop), 0.12),
    );

    let dry_forest = 1.0 - smooth(1.3, 3.0, humid);
    let mut closed = mix_color([0.20, 0.28, 0.14], [0.16, 0.255, 0.13], tropical);
    closed = mix_color(closed, [0.15, 0.22, 0.16], boreal);
    closed = mix_color(closed, [0.27, 0.29, 0.17], dry_forest * 0.75);
    let highland = (1.0 - smooth(10.0, 17.0, hot)) * (1.0 - smooth(120.0, 1000.0, fp));
    let canopy_detail = (0.12 * highland * crag.value * crag.variance.sqrt()
        + 0.025 * fine.value * fine.variance.sqrt())
    .clamp(-0.18, 0.18);
    let closed =
        closed.map(|v| v * (1.0 - 0.18 * highland) * (1.0 + canopy_detail) * (1.0 - 0.06 * valley));
    let trees = smooth(0.65, 2.1, humid)
        * smooth(5.5, 13.5, hot + 0.8 * valley)
        * (1.0 - smooth(ROCK_TAN * 0.9, ROCK_TAN * 1.6, grade))
        * (1.0 - outcrop);
    let trees = trees * (1.0 - 0.22 * ridge)
        + 0.14 * valley * smooth(2.0, 10.0, hot) * smooth(0.4, 1.2, humid) * (1.0 - outcrop);
    let woods = grove.cover(trees.clamp(0.0, 1.0), 0.65);

    let flats = (1.0 - smooth(1.5, 6.0, surface.height))
        * (1.0 - smooth(0.05, 0.2, grade))
        * (1.0 - smooth(240.0, 960.0, fp))
        * 0.8;
    let supply = 40.0 + 80.0 * smooth(8.0, 22.0, temperature);
    let along = smooth(-0.8, 0.8, 0.65 * reach.tone() + 0.5 * grove_tone);
    let width =
        supply * (0.4 + 0.8 * along) * smooth(0.15, 0.4, openness) * (1.0 + 0.35 * fine_tone);
    let beach_limit = 20.0 * fp.max(30.0);
    let beach = ((width.min(beach_limit) - shore + fp) / fp).clamp(0.0, 1.0)
        * (1.0 - smooth(4.0, 12.0, surface.height))
        * (1.0 - smooth(0.2, 0.5, grade));
    let shingle = (1.0 - smooth(4.0, 14.0, hot)).max(smooth(0.04, 0.22, grade) * terrain);
    let sediment = mix_color(
        [0.80, 0.75, 0.61],
        [0.76, 0.63, 0.43],
        smooth(-0.2, 0.9, pv),
    );
    let sediment = mix_color(
        sediment,
        [0.86, 0.84, 0.76],
        tropical * smooth(0.0, -0.8, pv) * 0.7,
    );
    let sediment = mix_color(sediment, plain, shingle * 0.9);
    let sediment = mix_color(
        sediment,
        mix_color(soil, plain, 0.4),
        smooth(-0.9, -1.5, m2) * 0.85,
    );
    let sediment = mix_color(
        sediment,
        [0.27, 0.26, 0.25],
        smooth(1.25, 1.75, m1 + 0.35 * shingle) * 0.9,
    );
    Substrate {
        open,
        closed,
        woods,
        sediment,
        beach,
        flats,
        herb_tone,
        rise: geology.rise,
        streak_weight,
        facet_weight,
        strata_weight,
        rock_slope,
        rock_cavity,
    }
}

#[derive(Clone, Copy, Debug)]
struct Environment {
    temperature: f32,
    sand: f32,
    clay: f32,
    moisture: f32,
    bare: f32,
    slope: f32,
    mineral: f32,
    organic: f32,
    rock: f32,
    grass: f32,
    snow: f32,
    perennial: f32,
    thin_snow: f32,
    tone: f32,
    mottle: f32,
    wet: f32,
    units: Landforms,
    regional_forest: Point,
}

#[derive(Clone, Copy, Debug, Default)]
struct Landforms {
    sand: f32,
    gravel: f32,
    pavement: f32,
    pan: f32,
    rim: f32,
    wash: f32,
}

pub(super) fn pattern(world: Point, scale: f32, fp: f32, salt: u32) -> f32 {
    let keep = 1.0 - smooth(scale * 0.12, scale * 0.3, fp);
    if keep == 0.0 {
        return 0.0;
    }
    noise([world[0] / scale, world[1] / scale, 0.0], salt) * keep
}

pub(super) fn rotate([x, y]: Point, [c, s]: Point) -> Point {
    [c * x - s * y, s * x + c * y]
}

#[allow(clippy::too_many_arguments)]
fn environment(
    site: Site,
    temperature: f32,
    rainfall: f32,
    seed: u32,
    bank: f32,
    water: f32,
    season: Season,
    woody: f32,
    tended: f32,
    floor_only: bool,
) -> Environment {
    let Site {
        world,
        surface,
        tpi,
        footprint: fp,
        ..
    } = site;
    let [x, y] = world;
    let province_offset =
        [seed & 255, (seed >> 8) & 255, (seed >> 16) & 255].map(|v| v as f32 * 0.37);
    let province_noise = |scale: f32, salt| {
        noise(
            [
                x / scale + province_offset[0],
                y / scale + province_offset[1],
                province_offset[2],
            ],
            seed.wrapping_add(salt),
        ) * (1.0 - smooth(scale * 0.12, scale * 0.3, fp))
    };
    let province = 0.72 * province_noise(180_000.0, 601) + 0.28 * province_noise(690_000.0, 607);
    let mosaic = 0.72 * pattern(world, 2400.0, fp, seed.wrapping_add(613))
        + 0.28 * pattern(world, 670.0, fp, seed.wrapping_add(617));
    let slope = length(surface.gradient);
    let valley = smooth(0.0, -0.10, tpi);
    let ridge = smooth(0.0, 0.10, tpi);
    let exposure = (0.5 + 0.28 * surface.gradient[1] / 0.2_f32.max(slope) + 0.22 * ridge
        - 0.22 * valley)
        .clamp(0.0, 1.0);
    let snow_exposure = 0.65 * (exposure - 0.5);
    let annual = temperature - 0.0065 * surface.height;
    let amplitude = 6.0 + 0.5 * (10.0 - temperature).max(0.0);
    let warm = annual + amplitude;
    let cold = annual - amplitude - season.winter_cooling;
    let phase = 0.5 - 0.5 * (std::f32::consts::TAU * (season.date + 1.0 - 0.08).fract()).cos();
    let seasonal_temperature = mix(cold, warm, phase);
    let arid = 1.0
        - smooth(
            0.35,
            1.0,
            rainfall / (20.0 * temperature + 280.0).max(120.0),
        );
    let bank = if bank > 0.0 {
        0.9 * smooth(
            0.02,
            0.3,
            bank * (1.0 + 0.45 * pattern(world, 70.0, fp, seed.wrapping_add(791))).max(0.2),
        )
    } else {
        0.0
    };
    let threshold = (120.0_f32).max(20.0 * ((warm + cold) * 0.5) + 280.0);
    let summer_rain = rainfall * 0.5 * (1.0 + season.rain);
    let winter_rain = rainfall * 0.5 * (1.0 - season.rain);
    let supply = ((summer_rain + winter_rain) / threshold).clamp(0.0, 5.0);
    let potential = ((summer_rain + winter_rain) / threshold
        * (0.12 * mosaic).exp()
        * (1.0 + 0.45 * valley - 0.14 * ridge)
        + bank * 0.8)
        .clamp(0.0, 5.0);
    let mut sand = ((0.15 + 0.50 * arid) * (1.0 - 0.65 * smooth(0.16, 0.7, slope))
        + 0.13 * valley * (1.0 - smooth(0.5, 1.4, potential)))
    .clamp(0.0, 1.0);
    let clay = (0.18 + 0.25 * valley + 0.16 * (1.0 - sand) - 0.12 * slope).clamp(0.0, 1.0 - sand);
    let room = (1.0 - sand - clay).max(0.0);
    let mut rock = (smooth(0.20, 0.85, slope) * (0.65 + 0.35 * smooth(-0.5, 0.9, mosaic))
        + 0.12 * ridge * (1.0 - smooth(0.5, 1.5, potential)))
    .clamp(0.0, 1.0);
    let local_temperature = seasonal_temperature + snow_exposure + 0.35 * mosaic;
    let perennial = perennial_snow(warm + snow_exposure, supply, slope);
    let snow =
        snow_cover(seasonal_temperature + snow_exposure, supply, slope, valley).max(perennial);
    let mut grass =
        (smooth(0.12, 0.8, potential) * smooth(0.0, 9.0, warm) * (1.0 - rock) * (1.0 - snow))
            .clamp(0.0, 1.0);
    let snow_temperature = local_temperature + season.thaw;
    let zone_supply = (rainfall / threshold).clamp(0.0, 5.0);
    let snow = if season.thaw != 0.0 {
        snow_cover(snow_temperature, zone_supply, slope, valley).max(perennial_snow(
            warm + snow_exposure,
            zone_supply,
            slope,
        ))
    } else {
        snow
    };
    let (snow, thin_snow) = snow_distribution(
        site,
        snow,
        [warm, snow_temperature],
        zone_supply,
        exposure,
        rock,
        seed,
        season.snow_patches,
    );
    let mottle = pattern(world, 900.0, fp, seed.wrapping_add(701));
    let low = smooth(0.0, -0.05, tpi).max(smooth(35.0, 6.0, surface.height));
    let art = season.art();
    let wet = (art.forest[3] * season.wet).min(1.0)
        * (1.0 - smooth(0.012, 0.06, slope))
        * low
        * (0.35 + 0.65 * smooth(-0.6, 0.5, mottle))
        * (1.0 - snow);
    let trace_organic = room.min(
        (0.18 * smooth(0.6, 2.0, potential) * (1.0 - smooth(0.12, 0.7, slope)) + 0.13 * valley)
            .clamp(0.0, 0.6),
    );
    let rain = mix(winter_rain, summer_rain, phase) * 2.0 / threshold;
    let moisture = ((0.62 * potential + 0.38 * rain)
        * (1.0 - 0.18 * smooth(16.0, 34.0, local_temperature))
        + 0.18 * valley
        + bank * 0.6)
        .clamp(0.0, 4.0);
    let moisture = (moisture + 1.6 * wet).clamp(0.0, 4.0);
    let mineral = mix(
        0.5,
        (0.5 + 0.42 * province).clamp(0.0, 1.0),
        1.0 - smooth(600.0, 2400.0, fp),
    );
    let tone = mix(
        0.5,
        (0.5 + 0.13 * mosaic - 0.06 * valley).clamp(0.0, 1.0),
        1.0 - smooth(120.0, 500.0, fp),
    );
    let [rock_bias, sand_bias, organic_bias, grass_scale] = art.soil;
    let units = landforms(
        site,
        art.landforms,
        art.gravel[3],
        mottle,
        (tone - 0.5 + 0.06 * valley) / 0.13,
        (1.0 - smooth(0.15, 0.5, woody)) * (1.0 - wet) * (1.0 - water),
        tended,
        seed,
    );
    let mut bare = 0.7 * wet;
    if rock_bias != 0.0 || sand_bias != 0.0 || art.landforms != [0.0; 4] || art.wet[3] != 0.0 {
        sand =
            (sand + sand_bias * (1.0 - smooth(0.1, 0.5, slope)) * (1.0 - wet) + 0.5 * units.sand)
                .clamp(0.0, 1.0);
        let knob = smooth(0.0, 0.08, tpi) * smooth(-0.1, 0.5, mottle) * smooth(0.05, 0.2, slope);
        let exposed = (rock_bias * smooth(0.05, 0.35, slope).max(0.75 * knob) * (1.0 - wet)
            + 0.6 * units.pavement)
            .clamp(-rock, 1.0 - rock);
        bare = (exposed.max(0.0) + bare + units.sand + units.pan).clamp(0.0, 1.0);
        let treeline_shift = art.wet[3];
        if treeline_shift > 0.0 {
            let above = 1.0 - smooth(6.0 + treeline_shift, 8.0 + treeline_shift, warm);
            bare = bare.max(above);
            grass = grass.max(above * smooth(-1.0, 3.0, warm) * (1.0 - rock) * (1.0 - snow));
        }
        rock += exposed;
        grass *= (1.0 - exposed.max(0.0))
            * (1.0 - (units.sand + 0.7 * units.gravel + units.pavement + units.pan).min(1.0));
    }
    grass *= grass_scale;
    let organic =
        (trace_organic + organic_bias * (0.4 + 0.6 * wet)).clamp(0.0, (1.0 - sand - clay).max(0.0));
    let fringe = bank * (1.0 - smooth(0.12, 0.45, slope)) * (1.0 - snow) * (1.0 - rock);
    let grass = grass.max(0.9 * fringe) * (1.0 - water);
    let wet = wet.max(mix(0.4, 0.8, arid) * fringe);
    let regional_forest = if floor_only {
        let tropical = smooth(16.0, 23.0, cold) * smooth(1.5, 3.0, potential);
        let tree_climate = smooth(5.0, 9.0, warm + 0.7 * mosaic + 0.6 * valley);
        let stands = (1.0 + (0.20 - 0.15 * tropical) * mosaic
            - 0.17 * smooth(0.7, 1.4, mosaic) * (1.0 - tropical))
            .clamp(0.55, 1.15);
        let cover = (smooth(0.38, 1.65, potential)
            * (0.72 + 0.25 * tropical)
            * tree_climate
            * stands
            * (1.0 - rock)
            + 0.5 * bank * tree_climate)
            .clamp(0.0, 0.985);
        let needle = (1.0 - smooth(9.0, 19.0, warm) + 0.25 * smooth(0.2, 0.8, province) - tropical)
            .clamp(0.0, 1.0);
        [
            cover * art.forest[0],
            mix(needle, art.forest[1], art.forest[2]),
        ]
    } else {
        [0.0; 2]
    };
    Environment {
        temperature: local_temperature,
        sand,
        clay,
        moisture,
        bare,
        slope,
        mineral,
        organic,
        rock,
        grass,
        snow,
        perennial,
        thin_snow,
        tone,
        mottle,
        wet,
        units,
        regional_forest,
    }
}

#[allow(clippy::too_many_arguments)]
fn landforms(
    site: Site,
    [sand_share, gravel_share, pavement_share, pan_share]: [f32; 4],
    wash_strength: f32,
    mottle: f32,
    mosaic: f32,
    open: f32,
    tended: f32,
    seed: u32,
) -> Landforms {
    if open <= 0.003 || sand_share + gravel_share + pavement_share + pan_share == 0.0 {
        return Landforms::default();
    }
    let Site {
        world,
        surface,
        tpi,
        footprint: fp,
        ..
    } = site;
    let slope = length(surface.gradient);
    let edge = 0.42 * pattern(world, 210.0, fp, seed.wrapping_add(771))
        + 0.2 * pattern(world, 48.0, fp, seed.wrapping_add(772));
    let free = open * (1.0 - smooth(0.2, 0.8, tended + 0.3 * edge * tended * (1.0 - tended)));
    let rel = (tpi * 40.0).clamp(-1.0, 1.0);
    let width = (0.006 * fp).clamp(0.035, 0.6);
    let soft = width.max(0.3);
    let gentle = 1.0 - smooth(0.10, 0.28, slope);
    let quantile = |share: f32| {
        let p = share.clamp(0.001, 0.999);
        0.5 * ((1.0 - p) / p).ln()
    };
    let band = |share, feather, field| {
        if share <= 0.0 {
            0.0
        } else {
            let q = quantile(share);
            smooth(q - feather, q + feather, field)
        }
    };
    let basin = -0.6 * (mosaic + mottle) - 1.4 * rel + 0.5 * edge;
    let level = 1.0 - smooth(0.012, 0.04, slope);
    let pan = band(pan_share, width, basin) * level;
    let rim = if pan_share > 0.0 {
        let q = quantile(pan_share);
        smooth(q - 0.3 - width, q - 0.1, basin) * level * (1.0 - pan)
    } else {
        0.0
    };
    let sand = band(sand_share, soft, 0.95 * mosaic - 0.8 * rel + 0.3 * edge)
        * (1.0 - smooth(0.06, 0.18, slope))
        * (1.0 - pan);
    let pavement = band(pavement_share, width, 0.6 * mosaic + 1.4 * rel + edge)
        * gentle
        * (1.0 - pan)
        * (1.0 - sand);
    let gravel = band(gravel_share, soft, -0.95 * mosaic + 0.5 * rel + 0.3 * edge)
        * gentle
        * (1.0 - pan)
        * (1.0 - sand)
        * (1.0 - pavement);
    let wash = wash_strength
        * smooth(0.15, 0.6, -rel)
        * smooth(0.015, 0.06, slope)
        * (1.0 - smooth(0.2, 0.4, slope))
        * (1.0 - pan)
        * (1.0 - sand);
    Landforms {
        sand: sand * free,
        gravel: gravel * (1.0 - 0.7 * wash) * free,
        pavement: pavement * (1.0 - 0.85 * wash) * free,
        pan: pan * free,
        rim: rim * free,
        wash: wash * free,
    }
}

struct Micro {
    tone: Color,
    slope: Point,
    cavity: f32,
}

fn noise_band(world: Point, wavelength: f32, salt: u32) -> [f32; 3] {
    let p = rotate(world, [0.8, -0.6]).map(|v| v / wavelength);
    let [v, dx, dy] = plane_noise(p, salt);
    let [gx, gy] = rotate([dx, dy], [0.8, 0.6]);
    [v, gx / wavelength, gy / wavelength]
}

fn facets([x, y]: Point, salt: u32) -> [f32; 4] {
    let (ix, iy) = (x.floor(), y.floor());
    let f = [x - ix, y - iy];
    let (mut first, mut second, mut id) = (9.0_f32, 9.0_f32, 0);
    for j in -1..=1 {
        for i in -1..=1 {
            let h = forest_hash(
                (ix as i32).wrapping_add(i),
                (iy as i32).wrapping_add(j),
                0,
                salt,
            );
            let d = [
                i as f32 + 0.1 + 0.8 * (h & 255) as f32 / 255.0 - f[0],
                j as f32 + 0.1 + 0.8 * ((h >> 8) & 255) as f32 / 255.0 - f[1],
            ];
            let r = dot(d, d);
            if r < first {
                second = first;
                first = r;
                id = h;
            } else if r < second {
                second = r;
            }
        }
    }
    [
        ((id >> 16) & 255) as f32 / 255.0 - 0.5,
        second.sqrt() - first.sqrt(),
        ((id >> 24) & 15) as f32 / 15.0 - 0.5,
        (id >> 28) as f32 / 15.0 - 0.5,
    ]
}

// surfaceMicro's overview branches. At fp >= 3 m only the 40 m band,
// 30 m chutes, broad facets and bed ledges are within their footprint gates.
fn overview_micro(site: Site, env: Environment, base: &Substrate, seed: u32, water: f32) -> Micro {
    let Site {
        world,
        surface,
        footprint: fp,
        ..
    } = site;
    if fp >= 10.0 {
        return Micro {
            tone: [1.0; 3],
            slope: [0.0; 2],
            cavity: 0.0,
        };
    }
    let keep = 1.0 - smooth(5.0, 10.0, fp);
    let [band, dx, dy] = noise_band(world, 40.0, seed.wrapping_add(31));
    let dry = (1.0 - smooth(0.0, -0.5, surface.height)) * (1.0 - water);
    let mut micro_slope = [dx, dy].map(|v| 0.1 * 40.0 * keep * v);
    let mottle = 0.5 * keep * band;
    let soil = (1.0 - env.rock) * (1.0 - env.grass);
    let herb = (1.0 - env.rock) * env.grass;
    let ragged = 0.1 + 0.06 * fp;
    let community = keep * (smooth(-ragged, ragged, band) - 0.5);
    let mut tone =
        1.0 + mottle * (0.05 * soil + 0.02 * herb + 0.035 * env.rock) + herb * 0.034 * community;
    let hue = from_fn(|i| {
        1.0 + mottle * soil * [0.012, 0.0, -0.016][i]
            + herb * (0.03 * community + 0.02 * mottle) * [1.0, 0.13, -0.8][i]
    });
    let mut cavity = 0.0;
    if env.rock > 0.02 {
        let slope = env.slope;
        let relief = mix(1.0, 0.65, smooth(0.5, 1.2, slope)) * mix(1.0, 0.45, smooth(1.5, 5.0, fp));
        let streaks = smooth(0.12, 0.5, slope) * base.streak_weight;
        let amount = 1.0 - smooth(30.0 * 0.125, 30.0 * 0.25, fp);
        let mut detail = 0.0;
        if streaks > 0.01 && amount > 0.0 {
            let fall_length = length(surface.gradient);
            let fall = if fall_length > 0.0001 {
                surface.gradient.map(|v| v / fall_length)
            } else {
                [1.0, 0.0]
            };
            let [wear, gx, gy] = chute(world, fall, 30.0, 6.5 * 30.0, seed.wrapping_add(61));
            micro_slope = from_fn(|i| {
                micro_slope[i] * (1.0 - 0.7 * env.rock * streaks)
                    + env.rock * streaks * (0.16 * 30.0 * amount) * [gx, gy][i]
            });
            detail = streaks * 0.09 * amount * wear;
            cavity = env.rock * streaks * 0.5 * amount * (-wear).max(0.0) * dry;
        } else {
            micro_slope = micro_slope.map(|v| v * (1.0 - 0.7 * env.rock * streaks));
        }
        let blocky = base.facet_weight * smooth(0.1, 0.4, slope);
        if blocky > 0.01 {
            let (sin, cos) = ((((seed >> 10) & 1023) as f32) * 0.00613592).sin_cos();
            let jointed = [
                1.25 * dot(world, [cos, sin]),
                0.78 * dot(world, [-sin, cos]),
            ];
            let [value, edge, gx, gy] = facets(
                [
                    jointed[0] / 40.0 + 0.22 * band,
                    jointed[1] / 40.0 - 0.22 * band,
                ],
                seed.wrapping_add(71),
            );
            let pixel = 1.25 * fp / 40.0;
            let width = pixel.max(0.004);
            let joint = (1.0 - smooth(0.03 - width, 0.03 + width, edge))
                * (1.0 - smooth(0.03, 0.07, pixel))
                * smooth(-0.4, 0.5, 0.0);
            let amount = keep * (0.45 + 0.55 * smooth(-0.6, 0.6, band));
            detail += blocky * amount * (0.10 * value - 0.045 * joint);
            micro_slope =
                from_fn(|i| micro_slope[i] + env.rock * blocky * amount * 0.3 * [gx, gy][i]);
        }
        tone += env.rock * relief * detail * dry;
        let face = env.rock * smooth(0.35, 0.9, slope) * base.strata_weight;
        if face > 0.01 {
            let mut ledges = 0.0;
            for (i, (thickness, amplitude)) in [(18.0, 0.30), (4.5, 0.22), (1.1, 0.14)]
                .into_iter()
                .enumerate()
            {
                let z = base.rise / thickness;
                let z = z
                    + 0.25 * (2.1 * z).sin()
                    + 0.08 * (5.3 * z + 1.7).sin()
                    + if i == 0 { 0.3 * band } else { 0.0 };
                let keep = 1.0 - smooth(0.125, 0.25, fp * (slope + 0.3) / (0.55 * thickness));
                ledges += amplitude
                    * bed(z, seed.wrapping_add(41 + i as u32))
                    * keep
                    * (0.25 + 0.75 * smooth(-0.5, 0.5, if i == 2 { 0.0 } else { -band }));
            }
            tone += face * relief * ledges * dry;
        }
    }
    Micro {
        tone: hue.map(|v| v * tone.clamp(0.55, 1.45)),
        slope: micro_slope.map(|v| v * dry),
        cavity,
    }
}

pub(super) fn mineral_palette(mineral: f32) -> Color {
    let dark = mix_color(
        [0.19, 0.19, 0.175],
        [0.39, 0.335, 0.27],
        smooth(0.08, 0.35, mineral),
    );
    let pale = mix_color(
        [0.68, 0.655, 0.57],
        [0.49, 0.37, 0.285],
        smooth(0.68, 0.94, mineral),
    );
    mix_color(dark, pale, smooth(0.34, 0.66, mineral))
}

fn dunes(site: Site, amount: f32, seed: u32) -> (f32, Point) {
    let fp = site.footprint;
    let wavelength = 150.0 + 350.0 * ((seed >> 10) & 255) as f32 / 255.0;
    if amount <= 0.01 || fp >= 0.3 * wavelength {
        return (0.0, [0.0; 2]);
    }
    let (sin, cos) = (0.006_135_923 * (seed & 1023) as f32).sin_cos();
    let bend = noise_band(site.world, 3.6 * wavelength, seed.wrapping_add(781));
    let kink = noise_band(site.world, 1.3 * wavelength, seed.wrapping_add(782));
    let swell = (0.55 + 0.45 * smooth(-1.2, 0.8, bend[0] - 0.6 * kink[0])) * amount;
    let mut tone = 0.0;
    let mut slope = [0.0; 2];
    for (length, direction, bend_gain, kink_gain, rise, pigment) in [
        (wavelength, [cos, sin], 3.2, 1.5, 0.03, 0.032),
        (
            0.23 * wavelength,
            rotate([cos, sin], [0.906, 0.423]),
            5.0,
            3.5,
            0.022,
            0.025,
        ),
    ] {
        let wave = std::f32::consts::TAU / length;
        let phase = dot(site.world, direction) * wave + bend_gain * bend[0] + kink_gain * kink[0];
        let rate =
            from_fn(|i| direction[i] * wave + bend_gain * bend[i + 1] + kink_gain * kink[i + 1]);
        let gain = swell
            * (1.0
                - smooth(
                    0.125,
                    0.25,
                    fp * super::length(rate) / std::f32::consts::TAU,
                ));
        let skew = phase - 0.7 * phase.sin();
        let amplitude = rise * length * gain * skew.cos() * (1.0 - 0.7 * phase.cos());
        // The packed normal also feeds the compositor's macro hillshade. Keep the
        // dune relief shallow there so fine crests do not read as larger landforms.
        slope = from_fn(|i| slope[i] + 0.5 * amplitude * rate[i]);
        tone += pigment * gain * skew.sin();
    }
    (tone, slope)
}

fn pan_floor(site: Site, color: [f32; 4], tone: f32, seed: u32) -> Color {
    let Site {
        world,
        footprint: fp,
        ..
    } = site;
    let pigment = rgb(color);
    let basin = pattern(world, 85.0, fp, seed.wrapping_add(1701));
    let clay_tone = pattern(world, 19.0, fp, seed.wrapping_add(1702));
    let salt = color[3] * smooth(-1.05, 0.85, basin + 0.48 * clay_tone);
    let clay = tint(
        pigment,
        mix_color(
            [0.79, 0.68, 0.56],
            [1.02, 0.90, 0.76],
            smooth(-1.0, 1.2, clay_tone + 0.32 * basin),
        ),
    );
    let crust = mix_color(
        [0.78, 0.75, 0.67],
        [0.91, 0.90, 0.83],
        smooth(-1.0, 1.0, basin + 0.65 * clay_tone),
    );
    let mut floor = mix_color(clay, crust, salt).map(|v| v * (0.97 + 0.06 * tone));
    if fp < 3.0 {
        let warp = [clay_tone, pattern(world, 17.0, fp, seed.wrapping_add(1703))];
        let turned = rotate(world, [0.85, 0.53]);
        let q = from_fn(|i| turned[i] + 1.05 * warp[i]);
        let grain = pattern(world, 1.3, fp, seed.wrapping_add(1704));
        for (i, (size, p, shift, lip)) in [
            (8.0, [q[0], q[1] / 0.73], 0.65, 0.024),
            (1.35, rotate(q, [0.79, -0.62]), -0.45, 0.040),
        ]
        .into_iter()
        .enumerate()
        {
            let pixel = fp / size;
            if pixel > 0.3 {
                continue;
            }
            let [plate, edge, ..] = facets(
                [(p[0] + 0.12 * grain) / size, (p[1] - 0.09 * grain) / size],
                seed.wrapping_add(1705 + i as u32),
            );
            let broken = smooth(-0.9, 0.65, clay_tone + 0.5 * grain + shift);
            let width = lip * (0.65 + 0.7 * broken);
            let aa = pixel.max(0.006);
            let gap = 1.0 - smooth((width - aa).max(0.0), width + aa, edge);
            let lip = (1.0 - smooth(width, width * 2.5 + aa, edge)) * (1.0 - gap);
            let visible = broken * (1.0 - smooth(0.045, 0.26, pixel));
            floor = floor.map(|v| {
                v + visible
                    * (0.035 * plate + lip * (0.052 + 0.065 * salt) - gap * (0.20 - 0.16 * salt))
            });
        }
        let powder = 0.016 * grain + 0.022 * pattern(world, 0.48, fp, seed.wrapping_add(1710));
        floor = floor.map(|v| v + powder);
    }
    floor
}

fn rgb([r, g, b, _]: [f32; 4]) -> Color {
    [r, g, b]
}

fn paint_landforms(
    mut color: Color,
    site: Site,
    env: Environment,
    micro: Color,
    season: Season,
    seed: u32,
    [stripe, thread]: Point,
) -> Color {
    let Landforms {
        sand,
        gravel,
        pavement,
        pan,
        rim,
        wash,
    } = env.units;
    let art = season.art();
    let frost = art.pavement[3];
    let tone = 0.93 + 0.14 * env.tone;
    let fp = site.footprint;
    let mut block = 0.0;
    let mut joint = 0.0;
    let mut border = 0.0;
    if gravel + pavement > 0.01 && fp < 7.5 {
        for (i, (size, amplitude)) in [(14.0, 0.1), (3.2, 0.07)].into_iter().enumerate() {
            let keep = 1.0 - smooth(size * 0.1, size * 0.25, fp);
            if keep > 0.0 {
                let [facet, edge, ..] = facets(
                    site.world.map(|v| v / size),
                    seed.wrapping_add(791 + i as u32),
                );
                block += keep * amplitude * facet;
                if i == 1 {
                    joint = keep * (1.0 - smooth(0.02, 0.08 + fp / size, edge));
                    border = keep * (0.55 - smooth(0.03, 0.2, edge));
                }
            }
        }
    }
    let grit = micro.map(|v| 1.0 + 1.6 * (v - 1.0));
    let gravel_tone =
        tone * (1.0 + (0.35 + 0.25 * frost) * block + frost * (0.09 * stripe - 0.10 * border));
    let rock_tone = tone * (1.0 + 1.3 * block - 0.16 * joint + 0.07 * frost * stripe);
    let sand_color = tint(tint(rgb(art.bare), [1.07, 1.04, 0.97]), micro);
    color = mix_color(
        color,
        tint(rgb(art.gravel).map(|v| v * gravel_tone), grit),
        gravel,
    );
    color = mix_color(
        color,
        tint(rgb(art.pavement).map(|v| v * rock_tone), micro),
        pavement,
    );
    color = mix_color(color, sand_color.map(|v| v * tone), sand);
    color = mix_color(
        color,
        sand_color.map(|v| v * (1.0 + 0.10 * thread)),
        0.6 * wash,
    );
    color = mix_color(
        color,
        tint(rgb(art.pan).map(|v| v * 0.56), micro),
        0.75 * rim,
    );
    if pan > 0.001 {
        color = mix_color(color, pan_floor(site, art.pan, env.tone, seed), pan);
    }
    color
}

fn open_ground(
    site: Site,
    base_gradient: Point,
    env: Environment,
    base: &Substrate,
    micro: &Micro,
    seed: u32,
    season: Season,
) -> (Color, Point) {
    let Site {
        world,
        tpi,
        footprint: fp,
        ..
    } = site;
    let mineral = mineral_palette(env.mineral);
    let reference = mineral_palette(0.5);
    let ratio = from_fn(|i| (mineral[i] / reference[i].max(0.08)).clamp(0.6, 1.4));
    let mineral_weight = 0.35
        * (env.rock + (1.0 - env.rock) * (1.0 - env.grass) * (1.0 - env.organic) * 0.35)
        * (1.0 - env.snow);
    let mut open = tint(
        tint(base.open, mix_color([1.0; 3], ratio, mineral_weight)),
        micro.tone,
    );
    let cover = env.grass * (1.0 - env.rock);
    let art = season.art();
    let bare = rgb(art.bare).map(|v| v * (0.86 + 0.28 * env.tone));
    let grass = tint(rgb(art.sward), base.herb_tone);
    let zone = tint(mix_color(bare, grass, cover), micro.tone);
    open = mix_color(
        open,
        zone,
        mix(art.bare[3] * (1.0 - 0.8 * env.rock), art.sward[3], cover),
    );

    let rel = (tpi * 40.0).clamp(-1.0, 1.0);
    let stripes = art.pavement[3] * (env.units.gravel + env.units.pavement) > 0.2 && fp < 0.72;
    let across = if stripes { 2.4 } else { 30.0 };
    let keep = smooth(0.03, 0.10, env.slope)
        * (1.0 - smooth(0.5, 0.9, env.slope))
        * (1.0
            - smooth(
                if stripes { 0.288 } else { 3.6 },
                if stripes { 0.72 } else { 9.0 },
                fp,
            ));
    let (mut stripe, mut rill) = (0.0, 0.0);
    if keep > 0.0 {
        let steepness = length(base_gradient);
        let fall = if steepness > 0.0001 {
            base_gradient.map(|g| g / steepness)
        } else {
            [1.0, 0.0]
        };
        let mut streak = 0.0;
        for i in 0..4 {
            let distance = 0.75 * across * (i as f32 - 1.5);
            let point = [
                (world[0] + fall[0] * distance) / across,
                (world[1] + fall[1] * distance) / across,
                0.0,
            ];
            streak += noise(point, seed.wrapping_add(731));
        }
        streak *= 0.38 * keep;
        if stripes {
            stripe = streak;
        } else {
            rill = keep * ((-14.0 * streak * streak / (keep * keep)).exp2() - 0.22);
            let strength = 0.028 * streak - (0.03 + 0.05 * smooth(0.0, 0.5, -rel)) * cover * rill;
            open = tint(open, [1.0, 0.8, 0.9].map(|v| 1.0 + v * strength));
        }
    }
    let scrub = art.canopy[3] * cover;
    if scrub > 0.004 {
        let speck = 0.45 * pattern(world, 1600.0, fp, seed.wrapping_add(711))
            + 0.35 * pattern(world, 220.0, fp, seed.wrapping_add(713))
            + 0.2 * pattern(world, 60.0, fp, seed.wrapping_add(717));
        let crisp = 1.0 - smooth(4.0, 20.0, fp);
        let speck = smooth(mix(-0.4, -0.02, crisp), mix(0.6, 0.22, crisp), speck);
        open = mix_color(
            open,
            tint([0.27, 0.30, 0.20], rgb(art.canopy)),
            scrub * (0.3 + 0.5 * speck),
        );
    }
    let units = env.units;
    let mut form_slope = [0.0; 2];
    if units.sand + units.gravel + units.pavement + units.pan + units.rim + units.wash > 0.003 {
        open = paint_landforms(open, site, env, micro.tone, season, seed, [stripe, rill]);
        let (tone, slope) = dunes(site, units.sand, seed);
        form_slope = slope;
        open = open.map(|v| v * (1.0 + tone));
    }
    let wet = rgb(art.wet);
    let wet_color = if season.zone == Some(ClimateZone::Tropical) && env.wet > 0.003 {
        let [x, y] = rotate(world, [0.94, 0.34]);
        let hash = forest_hash(
            (x / 170.0).floor() as i32,
            (y / 75.0).floor() as i32,
            709,
            seed,
        );
        let tone = (hash & 255) as f32 / 255.0;
        let water = ((hash >> 8) & 255) as f32 / 255.0;
        let patch = if water > 0.7 {
            [0.49, 0.46, 0.32]
        } else if water < 0.1 {
            [0.20, 0.27, 0.28]
        } else {
            wet
        };
        let parcel = mix_color(wet.map(|v| v * (0.82 + 0.36 * tone)), patch, 0.55);
        mix_color(wet, parcel, 1.0 - smooth(60.0, 170.0, fp))
    } else if env.wet > 0.003 && fp < 45.0 {
        let broad = pattern(world, 150.0, fp, seed.wrapping_add(741));
        let fine = if fp < 10.0 {
            pattern(world, 34.0, fp, seed.wrapping_add(742))
        } else {
            0.0
        };
        let seen = 1.0 - smooth(18.0, 45.0, fp);
        let w = (0.02 * fp).clamp(0.05, 0.5);
        let low = env.mottle - 1.2 * rel;
        let sedge = smooth(-w, w, broad + 0.5 * fine + 0.25 * low) - 0.5;
        let mat = tint(
            wet,
            [0.20, 0.10, -0.04].map(|v| 1.0 + 0.05 * seen + seen * sedge * v),
        );
        let pond = smooth(-w, w, 0.45 * low + 0.75 * broad + 0.3 * fine - 1.2);
        let channel = broad - 0.3 * fine;
        let tight = 900.0_f32.min(15000.0 / (fp * fp).max(0.01));
        let line = (-tight * channel * channel).exp2() * (1.0 - smooth(8.0, 20.0, fp));
        mix_color(mat, [0.13, 0.17, 0.17], (0.9 * seen * pond).max(0.8 * line))
    } else {
        wet
    };
    open = mix_color(open, wet_color, 0.8 * env.wet);
    open = tint(
        open,
        mix_color([1.0; 3], season.herb, env.grass.max(0.3) * (1.0 - env.rock)),
    );

    let coastal = (1.0 - smooth(160.0, 400.0, site.shore)) * smooth(0.0, 0.15, site.openness);
    let sediment = 1.0 - env.grass * (1.0 - coastal);
    open = mix_color(open, base.sediment.map(|v| v * 0.9), base.flats * sediment);
    if env.snow > 0.0 {
        let drift = pattern(
            rotate(world, [0.80, 0.60]),
            11.0,
            fp,
            seed.wrapping_add(726),
        );
        let grain = pattern(world, 3.2, fp, seed.wrapping_add(727));
        let snow = [0.88, 0.91, 0.91]
            .map(|v| v * (1.0 + 0.035 * (drift * 1.7).clamp(-1.0, 1.0) + 0.018 * grain));
        open = mix_color(open, snow, env.snow * (1.0 - 0.35 * env.thin_snow));
    }
    (
        mix_color(open, base.sediment, base.beach * (1.0 - env.snow)),
        form_slope,
    )
}

/// Retained fields sampled in map world coordinates. Heights are relative to sea level.
pub struct LandInputs<'a> {
    pub height: &'a HeightPyramid,
    pub shore: Option<ShoreRing<'a>>,
    /// Optional prefiltered `forestBankRibbon` for fixture or preprocessed inputs.
    pub bank_ribbon: Option<ScalarGrid<'a>>,
    /// Coast distance in cell units, positive at sea, with a one-cell coverage ramp.
    pub coast_distance: Option<ScalarGrid<'a>>,
    pub inland_water: Option<ScalarGrid<'a>>,
    pub forest: Option<&'a ForestField>,
    pub seed: u32,
    pub temperature: f32,
    pub rainfall: f32,
    /// Fraction of a temperate year, with winter at 0 and summer at 0.5.
    pub season: f32,
}

impl LandInputs<'_> {
    #[cfg(test)]
    pub(super) fn tile(&self, tile: Tile) -> LandTile<'_> {
        self.tile_with_season(tile, Season::new(self.season))
    }

    pub(super) fn tile_with_season(&self, tile: Tile, season: Season) -> LandTile<'_> {
        let footprint = tile.metres_per_pixel;
        let lod = self.height.lod(footprint);
        LandTile {
            inputs: self,
            footprint,
            season,
            lower: lod as usize,
            blend: lod.fract(),
            forest: self
                .forest
                .map(|field| ForestTile::new(field, tile, self, season)),
            rivers: None,
            appearance: None,
            forest_appearance: ForestAppearance::default(),
        }
    }

    pub(super) fn water_at(&self, world: Point) -> f32 {
        let sea = self
            .coast_distance
            .as_ref()
            .map_or(0.0, |grid| (grid.sample(world) + 0.5).clamp(0.0, 1.0));
        let inland = self
            .inland_water
            .as_ref()
            .map_or(0.0, |grid| grid.sample(world));
        sea.max(inland.clamp(0.0, 1.0))
    }

    pub(super) fn root_is_dry(&self, world: Point) -> bool {
        self.height.contains(world)
            && self.water_at(world) < 0.05
            && (self.coast_distance.is_some() || self.height.level(world, 0).height > 0.0)
    }
}

pub(super) struct LandTile<'a> {
    inputs: &'a LandInputs<'a>,
    footprint: f32,
    season: Season,
    lower: usize,
    blend: f32,
    forest: Option<ForestTile<'a>>,
    rivers: Option<&'a RiverTile>,
    appearance: Option<&'a Appearance>,
    forest_appearance: ForestAppearance,
}

struct Pixel {
    site: LandSite,
    material: MaterialSample,
    land_class: LandClassCover,
    #[cfg(test)]
    reference: Option<ReferenceLight>,
}

#[cfg(test)]
struct ReferenceLight {
    macro_gradient: Point,
    sky: f32,
    horizon: f32,
    ao: f32,
}

impl<'a> LandTile<'a> {
    pub(super) fn with_appearance(
        mut self,
        appearance: Option<&'a Appearance>,
        forest: ForestAppearance,
    ) -> Self {
        self.appearance = appearance;
        self.forest_appearance = forest;
        if let Some(tile) = &mut self.forest {
            tile.brushes = appearance.is_some_and(Appearance::forest_brushes);
        }
        self
    }

    pub(super) fn with_rivers(mut self, rivers: Option<&'a RiverTile>) -> Self {
        self.rivers = rivers;
        if let Some(forest) = &mut self.forest {
            forest.rivers = rivers;
        }
        self
    }

    fn surface(&self, world: Point, base: Surface) -> Surface {
        let h = self.inputs.height;
        let low = if self.lower == 0 {
            base
        } else {
            h.level(world, self.lower)
        };
        h.blend_surface(world, self.lower, self.blend, low)
    }

    fn height(&self, world: Point) -> f32 {
        let h = self.inputs.height;
        let low = h.height_level(world, self.lower);
        if self.blend <= 0.001 || self.lower == h.mip_count() {
            low
        } else {
            mix(low, h.height_level(world, self.lower + 1), self.blend)
        }
    }

    pub(super) fn sample(
        &self,
        world: Point,
        cache: &mut CrownCache,
    ) -> (LandSite, MaterialSample, LandClassCover) {
        let pixel = self.pixel(world, cache);
        (pixel.site, pixel.material, pixel.land_class)
    }

    fn pixel(&self, world: Point, cache: &mut CrownCache) -> Pixel {
        let input = self.inputs;
        let h = input.height;
        let fp = self.footprint;
        if !h.contains(world) {
            return Pixel {
                site: LandSite {
                    world,
                    footprint: fp,
                    ..LandSite::default()
                },
                material: MaterialSample::default(),
                land_class: LandClassCover::default(),
                #[cfg(test)]
                reference: None,
            };
        }
        let base = h.level(world, 0);
        let surface = self.surface(world, base);
        let slope = length(surface.gradient);
        let land_height = surface.height
            + if input.coast_distance.is_some() {
                coast_offset(world, surface.height, slope, h.cell(), fp)
            } else {
                0.0
            };
        let water = input
            .water_at(world)
            .max(self.rivers.map_or(0.0, |river| river.coverage(world, fp)));
        let radius = 300.0_f32.max(h.cell() * 2.0);
        let mut mean = 0.0;
        for [dx, dy] in [[radius, 0.0], [-radius, 0.0], [0.0, radius], [0.0, -radius]] {
            let neighbour = [world[0] + dx, world[1] + dy];
            mean += self.height(neighbour);
        }
        mean *= 0.25;
        let ring = input
            .shore
            .as_ref()
            .map_or([1e9, 0.0, 0.0, 0.0], |ring| ring.sample(world));
        let [shore, openness] = if land_height < 12.0 && slope < 0.5 {
            [ring[0], ring[1]]
        } else {
            [1e9, 0.0]
        };
        let site = Site {
            world,
            surface: base,
            tpi: (base.height - mean) / (6.0 * radius),
            footprint: fp.max(1.0),
            shore: if land_height > 0.0 {
                shore.min(land_height / slope.max(0.0001))
            } else {
                shore
            },
            openness,
        };
        let bank = input.bank_ribbon.as_ref().map_or_else(
            || {
                self.forest
                    .as_ref()
                    .map_or(0.0, |forest| forest.bank_ribbon(world))
            },
            |grid| grid.sample(world),
        );
        let env_site = Site {
            surface: Surface {
                height: land_height.max(0.001),
                ..surface
            },
            tpi: (land_height.max(0.001) - mean) / (6.0 * radius),
            footprint: fp,
            ..site
        };
        let mut substrate = substrate(site, input.temperature, input.rainfall, input.seed);
        let retained_beach = self.forest.as_ref().and_then(|forest| forest.beach(world));
        if let Some(beach) = retained_beach {
            substrate.beach = beach;
        }
        let art = self.season.art();
        let has_landforms = art.landforms != [0.0; 4];
        let diagnostic = matches!(self.appearance, Some(Appearance::Diagnostic { .. }));
        let woodland_appearance = self.forest_appearance.floor
            && matches!(
                self.appearance,
                Some(Appearance::Neural | Appearance::Multiscale { brushes: true })
            );
        let satellite = self.appearance.is_none() && self.forest_appearance.floor;
        let physical_canopy = satellite
            || (self.forest_appearance.floor
                && matches!(self.appearance, Some(Appearance::PaperWash { .. }))
                && matches!(
                    self.season.zone,
                    Some(ClimateZone::Nordic | ClimateZone::Tropical)
                ));
        let floor_only = self.forest_appearance.floor && !self.forest_appearance.crowns;
        let [woody, leaf, needle] = if has_landforms || diagnostic || woodland_appearance {
            self.forest.as_ref().map_or(
                [
                    (substrate.woods * art.forest[0]).min(1.0),
                    self.season.broadleaf,
                    art.forest[1],
                ],
                |forest| forest.environment(world),
            )
        } else {
            [0.0; 3]
        };
        let tended = if has_landforms || floor_only {
            input
                .forest
                .and_then(|forest| forest.land_occupation())
                .map_or(0.0, |(classes, _)| {
                    if classes.contains(world) {
                        occupation::tended_share(classes.classes(world))
                    } else {
                        0.0
                    }
                })
        } else {
            0.0
        };
        let env = environment(
            env_site,
            input.temperature,
            input.rainfall,
            input.seed,
            bank,
            water,
            self.season,
            woody,
            tended,
            floor_only,
        );
        let env = Environment {
            grass: env.grass * (1.0 - retained_beach.unwrap_or(0.0)),
            rock: env.rock * (1.0 - retained_beach.unwrap_or(0.0)),
            ..env
        };
        let micro = overview_micro(site, env, &substrate, input.seed, water);
        let (open, form_slope) = open_ground(
            env_site,
            base.gradient,
            env,
            &substrate,
            &micro,
            input.seed,
            self.season,
        );
        let ground_gradient = from_fn(|i| surface.gradient[i] + form_slope[i]);
        let gain = mix(
            0.02 + 0.43 * env.rock + 0.07 * (1.0 - env.grass),
            0.008,
            env.snow,
        );
        let (detail, variance) = super::ground_detail::field(
            world,
            input.seed,
            fp,
            (1.0 - water) * smooth(-0.5, 0.0, land_height),
            env.rock,
        );
        let normal = unit([
            -ground_gradient[0] - (detail[1] + micro.slope[0] + substrate.rock_slope[0]) * gain,
            -ground_gradient[1] - (detail[2] + micro.slope[1] + substrate.rock_slope[1]) * gain,
            1.0,
        ]);
        let ao = (1.0
            - (0.10 * (-detail[0] * 12.0).max(0.0)
                + 0.09 * (substrate.rock_cavity + micro.cavity) * (1.0 - env.snow))
                * env.rock)
            .clamp(0.8, 1.0);
        let roughness = (mix(0.88, 0.54, env.rock).powi(4) + gain * gain * variance)
            .sqrt()
            .sqrt()
            .clamp(0.4, 0.98);
        let form = (detail[0] * 10.0).clamp(-1.0, 1.0);
        let sward = (detail[0] * 4.0).clamp(-1.0, 1.0)
            * 0.025
            * env.grass
            * (1.0 - env.snow)
            * super::ground_detail::visibility(0.32, fp);
        let floor = 1.0 + form * mix(mix(0.04, 0.06, env.rock), 0.006, env.snow) + sward;
        let mut material = MaterialSample {
            albedo: open.map(|v| v * floor),
            normal,
            height: land_height + detail[0] * gain,
            snow: if land_height > 0.0 { env.snow } else { 0.0 },
            roughness,
            ..MaterialSample::default()
        };
        let closed = tint(substrate.closed, rgb(art.canopy));
        let woods = (substrate.woods * art.forest[0]).min(1.0);
        let skip_occupation = self.appearance.is_some_and(|appearance| {
            let site = if matches!(appearance, Appearance::Multiscale { .. }) {
                site
            } else {
                env_site
            };
            appearance.apply_land(
                LandContext {
                    site,
                    seed: input.seed,
                    temperature: input.temperature,
                    rainfall: input.rainfall,
                    open: substrate.open,
                    closed,
                    woods: if self.forest_appearance.floor {
                        woods
                    } else {
                        0.0
                    },
                    flats: substrate.flats,
                    beach: substrate.beach,
                    sediment: substrate.sediment,
                    diagnostic: DiagnosticSample {
                        temperature: env.temperature,
                        sand: env.sand,
                        clay: env.clay,
                        organic: env.organic,
                        mineral: env.mineral,
                        rock: env.rock,
                        moisture: env.moisture,
                        grass: env.grass,
                        woody: woody * (1.0 - env.bare) * (1.0 - water),
                        leaf,
                        needle,
                        glacier: env.perennial,
                    },
                },
                &mut material,
            )
        });
        let neural = matches!(self.appearance, Some(Appearance::Neural));
        let variant_substrate =
            neural || matches!(self.appearance, Some(Appearance::Multiscale { .. }));
        let macro_sample = material;
        let (open, floor) = if variant_substrate {
            (material.albedo, 1.0)
        } else {
            (open, floor)
        };
        let occupation = if skip_occupation {
            None
        } else {
            input.forest.map(|forest| forest.occupation(world))
        };
        let occupation_site = occupation::Site {
            world,
            footprint: fp,
            seed: input.seed,
            date: self.season.date,
            humidity: input.rainfall / (20.0 * input.temperature + 280.0).max(120.0),
            wet: env.wet,
            snow: env.snow,
            floor,
            micro: micro.tone,
            gradient: ground_gradient,
        };
        let paint = occupation
            .filter(|_| !variant_substrate)
            .and_then(|sample| {
                let (classes, detail) = input.forest?.land_occupation()?;
                occupation::paint(
                    classes,
                    detail,
                    [sample.open, sample.woods],
                    &occupation_site,
                    open,
                )
            });
        if let Some(paint) = &paint {
            paint.apply(&occupation_site, &mut material);
        }
        if floor_only && !skip_occupation {
            let [cover, needle] = env.regional_forest;
            let available =
                (1.0 - tended) * (1.0 - water) * (1.0 - env.bare) * (1.0 - substrate.beach);
            super::forest::apply_regional_forest(
                &mut material,
                closed,
                cover * available,
                needle,
                env.temperature,
                self.season,
            );
        }
        let resolved_crown = self
            .forest
            .as_ref()
            .filter(|_| !skip_occupation && self.forest_appearance.crowns)
            .map_or(0.0, |forest| {
                forest.apply(
                    world,
                    ForestMaterial {
                        open,
                        occupied_open: paint.as_ref().map_or(open, |paint| paint.guide(open)),
                        paint: paint.as_ref(),
                        occupation: occupation.unwrap_or_default(),
                        closed,
                        woods,
                        flats: substrate.flats,
                        sediment: substrate.sediment,
                        floor,
                        beach: substrate.beach,
                        water,
                        bare: env.bare,
                        gradient: ground_gradient,
                        temperature: env.temperature,
                        physical_canopy,
                    },
                    &mut material,
                    cache,
                )
            });
        if neural {
            super::variants::blend_neural_forest(macro_sample, &mut material, fp);
        }
        if self.season.zone == Some(ClimateZone::Temperate)
            && self.appearance.is_none()
            && paint.is_none()
        {
            // Unresolved ground pores darken the diffuse substrate at map scale.
            let ground_ambient = mix(1.0, 0.978, smooth(1.5, 5.0, fp) * (1.0 - env.snow));
            material.albedo = material
                .albedo
                .map(|v| v * ground_ambient * mix(ao, 1.0, 0.5));
        }
        if self.season.zone == Some(ClimateZone::Steppe)
            && satellite
            && self.forest_appearance.crowns
            && paint.is_none()
        {
            // Sparse dry sward lets some of the darker mineral floor show through
            // at the footprint where the individual grass blades merge.
            let dry_floor = smooth(1.5, 5.0, fp) * (1.0 - env.snow) * (1.0 - substrate.beach);
            let exposure = dry_floor * (1.0 - 0.55 * env.grass);
            material.albedo = material.albedo.map(|v| v * (1.0 - 0.023 * exposure));
        }
        let paper_wash = if matches!(self.appearance, Some(Appearance::PaperWash { .. })) {
            self.forest
                .as_ref()
                .map_or_else(PaperContext::default, |forest| {
                    forest.paper_context(world, woods, paint.as_ref())
                })
        } else {
            PaperContext::default()
        };
        Pixel {
            site: LandSite {
                world,
                inside: true,
                footprint: fp,
                height: land_height,
                gradient: surface.gradient,
                temperature: env.temperature,
                sand: env.sand,
                moisture: env.moisture,
                mineral: env.mineral,
                sediment: substrate.sediment,
                beach: substrate.beach,
                water_coverage: water,
                resolved_crown: Some(resolved_crown),
                woodland_cover: if woodland_appearance { woody } else { 0.0 },
                paper_wash,
            },
            material,
            land_class: if woodland_appearance {
                LandClassCover::sample(occupation.unwrap_or_default(), fp)
            } else {
                LandClassCover::default()
            },
            #[cfg(test)]
            reference: (land_height > 0.0).then(|| ReferenceLight {
                macro_gradient: from_fn(|i| {
                    mix(
                        base.gradient[i],
                        surface.gradient[i],
                        smooth(1.5, 3.0, fp / h.cell()),
                    )
                }),
                sky: ring[2],
                horizon: ring[3],
                ao,
            }),
        }
    }

    #[cfg(test)]
    pub(super) fn reference_pixel(&self, world: Point, cache: &mut CrownCache) -> [u8; 4] {
        let Pixel {
            material,
            reference,
            ..
        } = self.pixel(world, cache);
        let Some(reference) = reference else {
            return [0; 4];
        };
        let [r, g, b] = reference.shade(material).map(super::planes::unorm);
        [r, g, b, 255]
    }
}

#[cfg(test)]
fn brdf(albedo: Color, normal: Color, light: Color, roughness: f32) -> Color {
    let half = unit([light[0], 1.0 + light[1], light[2]]);
    let nv = normal[1].max(0.001);
    let nl = dot3(normal, light).max(0.0);
    let nh = dot3(normal, half).max(0.0);
    let vh = half[1].max(0.0);
    let a = roughness * roughness;
    let a2 = a * a;
    let denominator = nh * nh * (a2 - 1.0) + 1.0;
    let distribution = a2 / (std::f32::consts::PI * denominator * denominator);
    let visibility = 0.5
        / (nl * (nv * nv * (1.0 - a2) + a2).sqrt() + nv * (nl * nl * (1.0 - a2) + a2).sqrt())
            .max(0.001);
    let fresnel = 0.04 + 0.96 * (1.0 - vh).powi(5);
    albedo.map(|v| {
        ((1.0 - fresnel) * v / std::f32::consts::PI + distribution * visibility * fresnel) * nl
    })
}

#[cfg(test)]
impl ReferenceLight {
    // Diagnostic WebGL2 fixture light, evaluated only in the parity test.
    fn shade(self, material: MaterialSample) -> Color {
        let albedo = material.albedo.map(|v| v.max(0.0).powf(2.2));
        let [x, y, z] = material.normal;
        let normal = [x, z, y];
        let roughness = material.roughness;
        let ReferenceLight {
            macro_gradient,
            sky: occlusion,
            horizon,
            ao,
        } = self;
        let sun = unit([-0.5, 0.7071, -0.5]);
        let horizontal = [sun[0], sun[2]];
        let reach = length(horizontal).max(0.001);
        let elevation = sun[1] / reach;
        let penumbra = elevation.clamp(0.001, 0.3);
        let lit = smooth(-0.3 * penumbra, 0.7 * penumbra, elevation - horizon);
        let sky = 1.0 - 0.6 * occlusion;
        let clear_sun = mix(0.14, 1.0, lit);
        let g = macro_gradient.map(|v| v * 2.0);
        let up = sun[1].min(0.643);
        let reach = (1.0 - up * up).sqrt() / reach;
        let d = (up - dot(g, horizontal) * reach) / (dot(g, g) + 1.0).sqrt() - up;
        let d = if d > 0.0 { d * lit } else { d * 0.8 };
        let form = (1.0 + 0.35 * d).clamp(0.72, 1.3) * (1.0 - 0.12 * occlusion);
        let ambient = tint(albedo, mix_color([0.90, 0.98, 1.14], [1.0; 3], clear_sun))
            .map(|v| v * (0.34 + 0.16 * normal[1].clamp(0.0, 1.0)) * ao * sky);
        let primary = brdf(albedo, normal, sun, roughness);
        let secondary = brdf(albedo, normal, unit([0.2, 0.63, -0.75]), roughness);
        let color: Color = from_fn(|i| {
            ((ambient[i]
                + primary[i] * 2.2 * clear_sun
                + secondary[i] * (0.58 * (0.5 + 0.5 * sky)))
                * form)
                .max(0.0)
                .powf(1.0 / 2.2)
        });
        let peak = color.into_iter().fold(0.0_f32, f32::max);
        if peak > 0.8 {
            let mapped = 0.8 + 0.2 * (1.0 - (-(peak - 0.8) / 0.2).exp());
            color.map(|v| v * mapped / peak)
        } else {
            color
        }
    }
}

/// The shoreline-refined, footprint-filtered terrain and the local environment.
#[derive(Clone, Copy, Debug, Default)]
pub struct LandSite {
    pub world: [f32; 2],
    pub inside: bool,
    pub footprint: f32,
    pub height: f32,
    pub gradient: [f32; 2],
    pub temperature: f32,
    pub sand: f32,
    pub moisture: f32,
    pub mineral: f32,
    pub sediment: [f32; 3],
    pub beach: f32,
    pub water_coverage: f32,
    /// Resolved crowns that can overhang the water. Mean canopy cover is a
    /// lighting input. A standalone water sample can supply its cover through
    /// the material sample instead.
    pub resolved_crown: Option<f32>,
    pub woodland_cover: f32,
    pub paper_wash: PaperContext,
}
